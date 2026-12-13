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

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        // ==================== Payload Conversion ====================
        private static TypedValue BuildTypedValueFromPayload(string rawVal, string explicitType)
        {
            ActionPayloadHelper.ClassifyPayload(
                rawVal,
                explicitType,
                out var kind,
                out bool bv,
                out int iv,
                out long lv,
                out double dv,
                out string sv);

            switch (kind)
            {
                case PayloadKind.Bool: return TypedValue.Create(bv);
                case PayloadKind.Int32: return TypedValue.Create(iv);
                case PayloadKind.Int64: return TypedValue.Create(lv);
                case PayloadKind.Double: return TypedValue.Create(dv);
                case PayloadKind.String: return TypedValue.Create(sv ?? "");
                default: return TypedValue.Null;
            }
        }

        private const uint ActionChildListPropId = 0x34453354; // '4E3T'
        private const uint ActionRowPropId = 0x526F7744;       // 'RowD'
        private const uint ActionTransitionPropId = 0x43547256; // 'CTrV'

        /// <summary>Submenu items of an FM27 action menu entry.</summary>
        private Il2CppSystem.Collections.Generic.List<TypedValue> ReadActionChildItems(DynamicReference item)
        {
            try { return ReadDynamicProp(item, "ChildList", ActionChildListPropId)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); }
            catch { return null; }
        }

        /// <summary>FM27 wraps submenu entries as { RowD: item }.</summary>
        private DynamicReference UnwrapActionRow(DynamicReference row)
        {
            if (row == null) return null;
            try
            {
                if (row.TryGetValue(ActionRowPropId, out var inner))
                {
                    var innerDyn = inner?.Get()?.TryCast<DynamicReference>();
                    if (innerDyn != null) return innerDyn;
                }
            }
            catch { }
            return row;
        }

        // ==================== /api/action (1-Click FMRTE + Canonical Actions!) ====================
        private void HandleAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string actionName = (dict.GetValueOrDefault("action") ?? "").Trim();
            string target = (dict.GetValueOrDefault("target") ?? "team").Trim();
            string refKey = dict.GetValueOrDefault("refKey");
            string payloadType = dict.GetValueOrDefault("payloadType") ?? dict.GetValueOrDefault("type");

            if (string.IsNullOrEmpty(actionName)
                || !Enum.TryParse<ActionID>(actionName, true, out var actionId)
                || !Enum.IsDefined(typeof(ActionID), actionId)
                || actionId == ActionID.None)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Unknown or invalid ActionID: " + actionName)}}}");
                return;
            }

            dict.TryGetValue("canonical", out string canonicalRaw);
            if (!MoveValidationHelper.TryParseOptionalBool(canonicalRaw, "canonical", out bool? explicitCanonical, out string canErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(canErr)}}}");
                return;
            }
            bool useCanonical = CanonicalActionHelper.ShouldUseCanonicalExecution(actionId, explicitCanonical);

            // inspect=true returns the action's menu items without executing anything.
            bool inspectOnly = string.Equals((dict.GetValueOrDefault("inspect") ?? "").Trim(), "true", StringComparison.OrdinalIgnoreCase);
            if (inspectOnly) useCanonical = true;

            int choiceIndex = 0;
            if (dict.TryGetValue("choiceIndex", out string ciRaw) && !string.IsNullOrWhiteSpace(ciRaw)
                && int.TryParse(ciRaw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedCi) && parsedCi >= 0)
            {
                choiceIndex = parsedCi;
            }

            bool isTeamContainerDefault = string.IsNullOrWhiteSpace(refKey)
                && (actionId.ToString().StartsWith("TeamContainer", StringComparison.OrdinalIgnoreCase)
                    || actionId.ToString().StartsWith("Club", StringComparison.OrdinalIgnoreCase))
                && (string.IsNullOrEmpty(target) || target.Equals("team", StringComparison.OrdinalIgnoreCase));

            if (isTeamContainerDefault)
                target = "club";
            else if (string.IsNullOrWhiteSpace(refKey)
                && (actionId == ActionID.HumanClubResign || actionId == ActionID.HumanNationResign)
                && (string.IsNullOrEmpty(target) || target.Equals("team", StringComparison.OrdinalIgnoreCase)))
                target = "manager";

            TypedValue payload = TypedValue.Null;
            if (dict.TryGetValue("value", out string valRaw))
                payload = BuildTypedValueFromPayload(valRaw, payloadType);

            Action<InteropReference> dispatchDirect = targetRef =>
            {
                try
                {
                    _interop.SendEvent((uint)actionId, targetRef, payload);
                    Plugin.WriteLog($"Action executed (direct): {actionName} ({MiniJson.Num((uint)actionId)}) on {SafePersistentId(targetRef)}");
                    onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":false}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            };

            Action<InteropReference> dispatchCanonical = targetRef =>
            {
                EnsureContextRefsThen(() =>
                {
                    var mgrRef = _cachedMgrRef;
                    InteropReference gameRef = null;
                    try { gameRef = GameReference.Instance; } catch { }

                    Action<string, string> failCanonical = (code, msg) =>
                    {
                        Plugin.WriteLog($"Action failed (canonical): {actionName} ({MiniJson.Num((uint)actionId)}) on {SafePersistentId(targetRef)} -> [{code}] {msg}");
                        onDone($"{{\"ok\":false,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":true,\"code\":{MiniJson.Esc(code)},\"errorCode\":{MiniJson.Esc(code)},\"error\":{MiniJson.Esc(msg)}}}");
                    };

                    Action<InteropReference> runWithGame = gRef =>
                    {
                        if (gRef == null || mgrRef == null)
                        {
                            failCanonical("action_context_missing", "FM27 game or manager context is not ready");
                            return;
                        }

                        var actionScope = new BindingScope();
                        try
                        {
                            var recordsList = new Il2CppSystem.Collections.Generic.List<TypedValue>();
                            recordsList.Add(TypedValue.Create(targetRef));
                            var recordsTv = TypedValue.Create(recordsList);

                            var extraCtx = new Dictionary<string, TypedValue>
                            {
                                ["Records"] = recordsTv,
                                ["ID"] = TypedValue.Create((uint)actionId)
                            };

                            BindObjPropsWithContextCore(
                                gRef,
                                new List<string> { "Action" },
                                450,
                                true,
                                mgrRef,
                                _cachedTeamRef,
                                _cachedClubRef,
                                extraCtx,
                                actionScope,
                                SettleDebounceMs,
                                (actVals, _, __) =>
                                {
                                    var actionRef = actVals.GetValueOrDefault("Action")?.Get()?.TryCast<InteropReference>();
                                    if (actionRef == null)
                                    {
                                        actionScope.Dispose(_bindings);
                                        failCanonical("action_unavailable", "FM27 hiện không cung cấp lệnh này cho đối tượng (thường vì không có gì cần xử lý lúc này).");
                                        return;
                                    }

                                    var itemCtx = new Dictionary<string, TypedValue>
                                    {
                                        ["Records"] = recordsTv
                                    };
                                    BindObjPropsWithContextCore(
                                        actionRef,
                                        new List<string> { "Items" },
                                        450,
                                        true,
                                        mgrRef,
                                        _cachedTeamRef,
                                        _cachedClubRef,
                                        itemCtx,
                                        actionScope,
                                        SettleDebounceMs,
                                        (itemVals, ___, ____) =>
                                        {
                                            try
                                            {
                                                var itemsList = itemVals.GetValueOrDefault("Items")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                if (itemsList == null || itemsList.Count == 0)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    failCanonical("action_unavailable", "FM27 hiện không cung cấp lệnh này cho đối tượng (thường vì không có gì cần xử lý lúc này).");
                                                    return;
                                                }

                                                if (inspectOnly)
                                                {
                                                    var tree = new StringBuilder();
                                                    for (int ii = 0; ii < itemsList.Count && ii < 40; ii++)
                                                    {
                                                        if (ii > 0) tree.Append(',');
                                                        tree.Append(DescribeDynamicTree(itemsList[ii], 0));
                                                    }
                                                    actionScope.Dispose(_bindings);
                                                    onDone($"{{\"ok\":true,\"inspect\":true,\"action\":{MiniJson.Esc(actionName)},\"items\":[{tree}]}}");
                                                    return;
                                                }

                                                // Pick first executable item (or submenu with ChildList), falling back to itemsList[0]
                                                // so disabled-item hints are still surfaced accurately.
                                                DynamicReference selectedRoot = null;
                                                for (int ii = 0; ii < itemsList.Count; ii++)
                                                {
                                                    var dyn = itemsList[ii]?.Get()?.TryCast<DynamicReference>();
                                                    if (dyn == null) continue;
                                                    if (selectedRoot == null) selectedRoot = dyn;
                                                    var candidateEv = TvToLong(ReadDynamicProp(dyn, "Event", 0x6576656Eu));
                                                    var candidateChildren = ReadActionChildItems(dyn);
                                                    bool candidateDisabled = TvToBool(ReadDynamicProp(dyn, "Disabled", 0x3732366Au));
                                                    if (!candidateDisabled && ((candidateEv.HasValue && candidateEv.Value > 0) || (candidateChildren != null && candidateChildren.Count > 0)))
                                                    {
                                                        selectedRoot = dyn;
                                                        break;
                                                    }
                                                }

                                                if (selectedRoot == null)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    failCanonical("action_unavailable", "FM27 returned no valid action item for this target");
                                                    return;
                                                }

                                                DynamicReference activeItem = selectedRoot;
                                                var childList = ReadActionChildItems(selectedRoot);
                                                if (childList != null && childList.Count > 0)
                                                {
                                                    int cIdx = Math.Min(Math.Max(0, choiceIndex), childList.Count - 1);
                                                    var childDyn = UnwrapActionRow(childList[cIdx]?.Get()?.TryCast<DynamicReference>());
                                                    if (childDyn != null) activeItem = childDyn;
                                                }

                                                var disabledTv = ReadDynamicProp(activeItem, "Disabled", 0x3732366Au);
                                                if (disabledTv != null && TvToBool(disabledTv))
                                                {
                                                    string hint = TvToStr(ReadDynamicProp(activeItem, "Hint", 0x68696E74u));
                                                    actionScope.Dispose(_bindings);
                                                    string msg = !string.IsNullOrEmpty(hint) ? hint : "FM27 đang khóa lệnh này lúc này (nút tương ứng trong game cũng đang mờ).";
                                                    failCanonical("action_disabled", msg);
                                                    return;
                                                }

                                                var evTv = ReadDynamicProp(activeItem, "Event", 0x6576656Eu);
                                                long? evLong = TvToLong(evTv);
                                                uint itemEvent = (evLong.HasValue && evLong.Value > 0) ? (uint)evLong.Value : 0u;
                                                if (itemEvent == 0u)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    // Items without an event but with a screen transition open an in-game conversation.
                                                    long? transition = TvToLong(ReadDynamicProp(activeItem, "CTrV", ActionTransitionPropId));
                                                    if (transition.HasValue && transition.Value > 0)
                                                    {
                                                        failCanonical("action_conversation", "Lệnh này mở màn hội thoại trong FM27 (cần chọn câu nói), nên Studio không tự chạy được. Hãy thực hiện trong game.");
                                                        return;
                                                    }
                                                    failCanonical("action_no_event", "FM27 không trả về lệnh thực thi được cho thao tác này.");
                                                    return;
                                                }

                                                var actDataTv = ReadDynamicProp(activeItem, "ActionData", 0x61636474u) ?? TypedValue.Null;
                                                _interop.SendEvent(itemEvent, actionRef, actDataTv);
                                                Plugin.WriteLog($"Action executed (canonical): {actionName} ({MiniJson.Num((uint)actionId)}) -> event {MiniJson.Num(itemEvent)} on {SafePersistentId(targetRef)}");

                                                RunDelayed(120, () =>
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":true,\"eventId\":{MiniJson.Num(itemEvent)}}}");
                                                });
                                            }
                                            catch (Exception ex)
                                            {
                                                actionScope.Dispose(_bindings);
                                                failCanonical("action_error", ex.Message);
                                            }
                                        });
                                });
                        }
                        catch (Exception ex)
                        {
                            actionScope.Dispose(_bindings);
                            failCanonical("action_error", ex.Message);
                        }
                    };

                    if (gameRef != null)
                    {
                        runWithGame(gameRef);
                    }
                    else
                    {
                        BindPathAsync("game", 350, false, (_, gtv) => runWithGame(gtv?.Get()?.TryCast<InteropReference>()));
                    }
                });
            };

            Action<InteropReference> dispatch = targetRef =>
            {
                if (useCanonical) dispatchCanonical(targetRef);
                else dispatchDirect(targetRef);
            };

            ResolveEntity(target, refKey, (targetRef, rErr) =>
            {
                if (targetRef != null)
                {
                    dispatch(targetRef);
                    return;
                }

                // Fallback for TeamContainer*/Club* actions when club is null (e.g. managing a national team)
                if (isTeamContainerDefault)
                {
                    ResolveEntity("team", null, (teamRef, tErr) =>
                    {
                        if (teamRef != null)
                        {
                            dispatch(teamRef);
                            return;
                        }
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(tErr ?? rErr ?? "No managed club or team available")}}}");
                    });
                    return;
                }

                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr)}}}");
            });
        }

        // ==================== /api/event (Generic InteropEventIDs Dispatch) ====================
        private void HandleEvent(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string eventName = (dict.GetValueOrDefault("event") ?? "").Trim();
            string target = (dict.GetValueOrDefault("target") ?? "game").Trim();
            string refKey = dict.GetValueOrDefault("refKey");
            string payloadType = dict.GetValueOrDefault("payloadType") ?? dict.GetValueOrDefault("type");

            if (string.IsNullOrEmpty(eventName)
                || !Enum.TryParse<InteropEventIDs>(eventName, true, out var evId)
                || !Enum.IsDefined(typeof(InteropEventIDs), evId)
                || (uint)evId == 0u)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Unknown or invalid InteropEventID: " + eventName)}}}");
                return;
            }

            TypedValue payload = TypedValue.Null;
            if (dict.TryGetValue("payload", out string pRaw))
                payload = BuildTypedValueFromPayload(pRaw, payloadType);
            else if (dict.TryGetValue("value", out string vRaw))
                payload = BuildTypedValueFromPayload(vRaw, payloadType);

            string normTarget = target.ToLowerInvariant();
            if (normTarget == "ref")
            {
                if (string.IsNullOrWhiteSpace(refKey))
                {
                    onDone("{\"ok\":false,\"error\":\"target='ref' requires 'refKey'\"}");
                    return;
                }
                target = "";
            }

            ResolveEntity(target, refKey, (targetRef, rErr) =>
            {
                if (targetRef == null && normTarget == "game")
                {
                    try { targetRef = GameReference.Instance; } catch { }
                }

                if (targetRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Could not resolve target '" + target + "'")}}}");
                    return;
                }

                try
                {
                    _interop.SendEvent((uint)evId, targetRef, payload);
                    Plugin.WriteLog($"Interop event sent: {evId} ({MiniJson.Num((uint)evId)}) on {SafePersistentId(targetRef)}");
                    onDone($"{{\"ok\":true,\"event\":{MiniJson.Esc(evId.ToString())},\"eventId\":{MiniJson.Num((uint)evId)},\"target\":{MiniJson.Esc(normTarget)}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== /api/move & /api/swap (Future Transfers, Full Loan Clauses, Manager Move, Swap) ====================
        private sealed class MoveClauseOptions
        {
            public string Mode = "permanent";
            public long? Fee;
            public int? SquadNumber;
            public (int y, int m, int d)? TransferDate;
            public (int y, int m, int d)? LoanEndDate;
            public long? LoanMonthlyFee;
            public sbyte? WagePercent;
            public long? FeeToBuy;
            public long? BuyBackPrice;
            public sbyte? SellOnPercent;
            public bool? CanBeRecalled;
            public bool? CanPlayCupMatches;
            public bool? CanPlayAgainstParentClub;
        }

        private static TypedValue CreateFeeTypedValue(long feeVal, TypedValue existingTv)
        {
            try
            {
                var ntv = existingTv?.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    switch (ntv.Value.Kind)
                    {
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return feeVal <= uint.MaxValue ? TypedValue.Create((uint)feeVal) : TypedValue.Create((ulong)feeVal);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            return TypedValue.Create((double)feeVal);
                        case DynamicNumber.NumberKind.SignedWhole:
                            return feeVal <= int.MaxValue ? TypedValue.Create((int)feeVal) : TypedValue.Create(feeVal);
                    }
                }
            }
            catch { }
            return feeVal <= int.MaxValue ? TypedValue.Create((int)feeVal) : TypedValue.Create(feeVal);
        }

        private void WriteMoveProp(
            Dictionary<string, Bindings.Key> mKeys,
            Dictionary<string, TypedValue> mVals,
            string propName,
            TypedValue newVal,
            uint pvId,
            Bindings.SetFlags writeFlags)
        {
            if (mKeys == null || !mKeys.TryGetValue(propName, out var propKey)) return;
            var k = propKey;
            DynamicReference dyn = null;
            try { dyn = mVals.GetValueOrDefault(propName)?.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dyn != null && pvId != 0)
            {
                var upd = new DynamicReference(dyn);
                upd[pvId] = newVal;
                _bindings.Set(ref k, TypedValue.Create(upd), writeFlags);
            }
            else
            {
                _bindings.Set(ref k, newVal, writeFlags);
            }
        }

        private void WriteMoveCashProp(
            Dictionary<string, Bindings.Key> mKeys,
            Dictionary<string, TypedValue> mVals,
            string propName,
            long amount,
            uint pvId,
            Bindings.SetFlags writeFlags)
        {
            if (mKeys == null || !mKeys.TryGetValue(propName, out var propKey)) return;
            var k = propKey;
            var curTv = mVals.GetValueOrDefault(propName);
            DynamicReference dyn = null;
            try { dyn = curTv?.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dyn != null && pvId != 0)
            {
                dyn.TryGetValue(pvId, out var existingInner);
                var upd = new DynamicReference(dyn);
                upd[pvId] = CreateFeeTypedValue(amount, existingInner);
                _bindings.Set(ref k, TypedValue.Create(upd), writeFlags);
            }
            else
            {
                _bindings.Set(ref k, CreateFeeTypedValue(amount, curTv), writeFlags);
            }
        }

        private void ExecuteMoveCore(
            InteropReference personRef,
            InteropReference destTeamRef,
            InteropReference destClubCtx,
            InteropReference mgrRef,
            MoveClauseOptions opts,
            Action<bool, string> onComplete)
        {
            if (personRef == null) { onComplete(false, "Missing person reference"); return; }
            if (destTeamRef == null) { onComplete(false, "Could not resolve destination MainTeam"); return; }
            if (mgrRef == null) { onComplete(false, "Could not resolve active manager context (game.GameCurrentManager)"); return; }

            bool isLoan = string.Equals(opts?.Mode, "loan", StringComparison.OrdinalIgnoreCase);
            var moveEventId = isLoan
                ? InteropEventIDs.EventFmxMoveToTeamOnLoan
                : InteropEventIDs.EventFmxMoveToTeam;

            var moveScope = new BindingScope();

            Action<InteropReference> dispatchMoveEvent = moveRef =>
            {
                try
                {
                    _interop.SendEvent((uint)moveEventId, moveRef, TypedValue.Null);
                }
                catch (Exception ex)
                {
                    moveScope.Dispose(_bindings);
                    onComplete(false, ex.Message);
                    return;
                }

                RunDelayed(180, () =>
                {
                    moveScope.Dispose(_bindings);
                    onComplete(true, null);
                });
            };

            Action<InteropReference> runMoveSession = moveRef =>
            {
                if (moveRef == null)
                {
                    moveScope.Dispose(_bindings);
                    onComplete(false, "IGEMovePerson session not available for this person");
                    return;
                }

                bool setSq = opts?.SquadNumber != null && MoveValidationHelper.IsValidSquadNumber(opts.SquadNumber.Value);
                bool setFee = opts?.Fee != null && opts.Fee.Value >= 0;
                bool setTransferDate = !isLoan && opts?.TransferDate != null;
                bool setLoanEndDate = isLoan && opts?.LoanEndDate != null;
                bool setLoanMonthlyFee = opts?.LoanMonthlyFee != null && opts.LoanMonthlyFee.Value > 0;
                bool setWagePct = opts?.WagePercent != null;
                bool setFeeToBuy = opts?.FeeToBuy != null && opts.FeeToBuy.Value > 0;
                bool setBuyBack = opts?.BuyBackPrice != null && opts.BuyBackPrice.Value > 0;
                bool setSellOn = opts?.SellOnPercent != null && opts.SellOnPercent.Value >= 1;
                bool setRecalled = opts?.CanBeRecalled != null;
                bool setCupMatches = opts?.CanPlayCupMatches != null;
                bool setAgainstParent = opts?.CanPlayAgainstParentClub != null;

                bool anyClause = setSq || setFee || setTransferDate || setLoanEndDate
                    || setLoanMonthlyFee || setWagePct || setFeeToBuy || setBuyBack
                    || setSellOn || setRecalled || setCupMatches || setAgainstParent;

                if (!anyClause)
                {
                    dispatchMoveEvent(moveRef);
                    return;
                }

                var moveProps = new List<string>(16);
                if (setSq) { moveProps.Add("SquadNumberEnabled"); moveProps.Add("SquadNumber"); }
                if (setFee) { moveProps.Add("TransferFee"); }
                if (setTransferDate) { moveProps.Add("EarliestIGETransferDate"); moveProps.Add("LatestIGETransferDate"); moveProps.Add("Date"); }
                if (setLoanEndDate) { moveProps.Add("EarliestIGETransferDate"); moveProps.Add("EndDate"); }
                if (setLoanMonthlyFee) { moveProps.Add("MonthlyFeeEnabled"); moveProps.Add("LoanPlayingMonthlyFee"); }
                if (setWagePct) { moveProps.Add("PercentageOfWagesPaidByLoaningClubEnabled"); moveProps.Add("PercentageOfWagesPaidByLoaningClub"); }
                if (setFeeToBuy) { moveProps.Add("FeeToBuyEnabled"); moveProps.Add("FeeToBuy"); }
                if (setBuyBack) { moveProps.Add("BuyBackPriceEnabled"); moveProps.Add("BuyBackPrice"); }
                if (setSellOn) { moveProps.Add("PercentageOfNextSaleEnabled"); moveProps.Add("PercentageOfNextSale"); }
                if (setRecalled) { moveProps.Add("CanBeRecalled"); }
                if (setCupMatches) { moveProps.Add("CanPlayCupMatches"); }
                if (setAgainstParent) { moveProps.Add("CanPlayAgainstParentClub"); }

                BindObjPropsWithContextCore(
                    moveRef,
                    moveProps,
                    450,
                    true,
                    mgrRef,
                    destTeamRef,
                    destClubCtx ?? _cachedClubRef,
                    null,
                    moveScope,
                    SettleDebounceMs,
                    (mVals, mKeys, _) =>
                    {
                        try
                        {
                            var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                            uint pvId = GetCachedPropertyId("PropertyValue");

                            (int y, int m, int d)? minDate = null;
                            (int y, int m, int d)? maxDate = null;
                            if (setTransferDate || setLoanEndDate)
                            {
                                string earliestStr = FormatDateOrStr(mVals.GetValueOrDefault("EarliestIGETransferDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(earliestStr, out string eIso)
                                    && DateWriteHelper.TryParseIsoDate(eIso, out int ey, out int em, out int ed, out string _))
                                    minDate = (ey, em, ed);
                            }
                            if (setTransferDate)
                            {
                                string latestStr = FormatDateOrStr(mVals.GetValueOrDefault("LatestIGETransferDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(latestStr, out string lIso)
                                    && DateWriteHelper.TryParseIsoDate(lIso, out int ly, out int lm, out int ld, out string _))
                                    maxDate = (ly, lm, ld);
                            }

                            // CRITICAL PROVEN RULE: ALWAYS set *Enabled = true BEFORE writing its paired property!
                            if (setSq)
                            {
                                WriteMoveProp(mKeys, mVals, "SquadNumberEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "SquadNumber", TypedValue.Create((sbyte)opts.SquadNumber.Value), pvId, writeFlags);
                            }
                            if (setFee)
                            {
                                WriteMoveCashProp(mKeys, mVals, "TransferFee", opts.Fee.Value, pvId, writeFlags);
                            }
                            if (setTransferDate)
                            {
                                var clamped = MoveValidationHelper.ClampDateToRange(opts.TransferDate.Value, minDate, maxDate);
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(clamped.y, clamped.m, clamped.d));
                                WriteMoveProp(mKeys, mVals, "Date", TypedValue.Create<FM.GamePlugin.GameDate>(gd), pvId, writeFlags);
                            }
                            if (setLoanEndDate)
                            {
                                // [MEDIUM-1] Clamp loanEndDate ONLY against minDate — NEVER truncate multi-season loans against LatestIGETransferDate!
                                var clamped = MoveValidationHelper.ClampDateToRange(opts.LoanEndDate.Value, minDate, null);
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(clamped.y, clamped.m, clamped.d));
                                WriteMoveProp(mKeys, mVals, "EndDate", TypedValue.Create<FM.GamePlugin.GameDate>(gd), pvId, writeFlags);
                            }
                            if (setLoanMonthlyFee)
                            {
                                WriteMoveProp(mKeys, mVals, "MonthlyFeeEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "LoanPlayingMonthlyFee", opts.LoanMonthlyFee.Value, pvId, writeFlags);
                            }
                            if (setWagePct)
                            {
                                WriteMoveProp(mKeys, mVals, "PercentageOfWagesPaidByLoaningClubEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "PercentageOfWagesPaidByLoaningClub", TypedValue.Create(opts.WagePercent.Value), pvId, writeFlags);
                            }
                            if (setFeeToBuy)
                            {
                                WriteMoveProp(mKeys, mVals, "FeeToBuyEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "FeeToBuy", opts.FeeToBuy.Value, pvId, writeFlags);
                            }
                            if (setBuyBack)
                            {
                                WriteMoveProp(mKeys, mVals, "BuyBackPriceEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "BuyBackPrice", opts.BuyBackPrice.Value, pvId, writeFlags);
                            }
                            if (setSellOn)
                            {
                                WriteMoveProp(mKeys, mVals, "PercentageOfNextSaleEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "PercentageOfNextSale", TypedValue.Create(opts.SellOnPercent.Value), pvId, writeFlags);
                            }
                            if (setRecalled)
                            {
                                WriteMoveProp(mKeys, mVals, "CanBeRecalled", TypedValue.Create(opts.CanBeRecalled.Value), pvId, writeFlags);
                            }
                            if (setCupMatches)
                            {
                                WriteMoveProp(mKeys, mVals, "CanPlayCupMatches", TypedValue.Create(opts.CanPlayCupMatches.Value), pvId, writeFlags);
                            }
                            if (setAgainstParent)
                            {
                                WriteMoveProp(mKeys, mVals, "CanPlayAgainstParentClub", TypedValue.Create(opts.CanPlayAgainstParentClub.Value), pvId, writeFlags);
                            }

                            RunDelayed(140, () => dispatchMoveEvent(moveRef));
                        }
                        catch (Exception ex)
                        {
                            moveScope.Dispose(_bindings);
                            onComplete(false, ex.Message);
                        }
                    });
            };

            try
            {
                string rootName = $"fm27s_move_{Interlocked.Increment(ref _tempCounter)}";
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                var rootKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                moveScope.AddRoot(rootKey);

                var teamSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                var teamNodeKey = _bindings.Set(ref rootKey, ref teamSpan, TypedValue.Create(destTeamRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(teamNodeKey);

                var humanSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                var humanNodeKey = _bindings.Set(ref rootKey, ref humanSpan, TypedValue.Create(mgrRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(humanNodeKey);

                var personSpan = Il2CppSystem.MemoryExtensions.AsSpan("person");
                var personNodeKey = _bindings.Set(ref rootKey, ref personSpan, TypedValue.Create(personRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(personNodeKey);

                int moveBoundDone = 0;
                InteropReference resolvedMoveRef = null;
                DelayedTask moveMaxTimer = null;
                DelayedTask moveSettleTimer = null;
                Bindings.Key igeMoveKey = default;

                Action finishMoveBind = () =>
                {
                    if (Interlocked.Exchange(ref moveBoundDone, 1) != 0) return;
                    if (moveMaxTimer != null) moveMaxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref moveSettleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    var finalRef = Volatile.Read(ref resolvedMoveRef);
                    if (finalRef == null)
                    {
                        try
                        {
                            var mk = igeMoveKey;
                            finalRef = _bindings.Get(ref mk)?.Get()?.TryCast<InteropReference>();
                        }
                        catch { }
                    }
                    runMoveSession(finalRef);
                };

                Bindings.ValueChangedCallback igeMoveCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref moveBoundDone) != 0) return;
                    InteropReference mr = null;
                    try { mr = v?.Get()?.TryCast<InteropReference>(); } catch { }
                    if (mr != null)
                    {
                        Volatile.Write(ref resolvedMoveRef, mr);
                        var next = RunDelayed(40, finishMoveBind);
                        var prev = Interlocked.Exchange(ref moveSettleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref moveBoundDone) != 0) next.Cancelled = true;
                    }
                });

                var moveRelSpan = Il2CppSystem.MemoryExtensions.AsSpan("IGEMovePerson");
                igeMoveKey = _bindings.Bind(ref personNodeKey, ref moveRelSpan, _ownerToken, igeMoveCb);
                moveScope.AddHandle(igeMoveKey, igeMoveCb);

                try
                {
                    var immMr = _bindings.Get(ref igeMoveKey)?.Get()?.TryCast<InteropReference>();
                    if (immMr != null)
                    {
                        Volatile.Write(ref resolvedMoveRef, immMr);
                        var next = RunDelayed(40, finishMoveBind);
                        var prev = Interlocked.Exchange(ref moveSettleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                    }
                }
                catch { }

                moveMaxTimer = RunDelayed(650, finishMoveBind);
                if (Volatile.Read(ref moveBoundDone) != 0) moveMaxTimer.Cancelled = true;
            }
            catch (Exception ex)
            {
                moveScope.Dispose(_bindings);
                onComplete(false, ex.Message);
            }
        }

        private void HandleMove(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string personRefKey = (dict.GetValueOrDefault("personRefKey") ?? "").Trim();
            string clubRefKey = (dict.GetValueOrDefault("clubRefKey") ?? "").Trim();
            string mode = (dict.GetValueOrDefault("mode") ?? "permanent").Trim().ToLowerInvariant();
            string targetKind = MoveValidationHelper.NormalizeTargetKind(dict.GetValueOrDefault("targetKind"));

            if (string.IsNullOrEmpty(personRefKey)) { onDone("{\"ok\":false,\"error\":\"Missing 'personRefKey'\"}"); return; }
            if (string.IsNullOrEmpty(clubRefKey)) { onDone("{\"ok\":false,\"error\":\"Missing 'clubRefKey'\"}"); return; }
            if (mode != "permanent" && mode != "loan")
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid 'mode' (expected 'permanent' or 'loan'): " + mode)}}}");
                return;
            }

            dict.TryGetValue("fee", out string feeStr);
            if (!MoveValidationHelper.TryParseOptionalFee(feeStr, out long? fee, out string vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("squadNumber", out string sqStr);
            if (!MoveValidationHelper.TryParseOptionalSquadNumber(sqStr, out int? squadNumber, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("transferDate", out string tdStr);
            if (!MoveValidationHelper.TryParseOptionalIsoDate(tdStr, "transferDate", out var transferDate, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("loanEndDate", out string ledStr);
            if (!MoveValidationHelper.TryParseOptionalIsoDate(ledStr, "loanEndDate", out var loanEndDate, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("loanMonthlyFee", out string lmfStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(lmfStr, "loanMonthlyFee", out long? loanMonthlyFee, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("wagePercent", out string wpStr);
            if (!MoveValidationHelper.TryParseOptionalPercentage(wpStr, "wagePercent", 0, 100, out sbyte? wagePercent, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("feeToBuy", out string ftbStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(ftbStr, "feeToBuy", out long? feeToBuy, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("buyBackPrice", out string bbpStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(bbpStr, "buyBackPrice", out long? buyBackPrice, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("sellOnPercent", out string sopStr);
            if (!MoveValidationHelper.TryParseOptionalPercentage(sopStr, "sellOnPercent", MoveValidationHelper.MinSellOnPercent, MoveValidationHelper.MaxSellOnPercent, out sbyte? sellOnPercent, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canBeRecalled", out string cbrStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cbrStr, "canBeRecalled", out bool? canBeRecalled, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canPlayCupMatches", out string cpcmStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cpcmStr, "canPlayCupMatches", out bool? canPlayCupMatches, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canPlayAgainstParentClub", out string cpapcStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cpapcStr, "canPlayAgainstParentClub", out bool? canPlayAgainstParentClub, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }

            var opts = new MoveClauseOptions
            {
                Mode = mode,
                Fee = fee,
                SquadNumber = squadNumber,
                TransferDate = transferDate,
                LoanEndDate = loanEndDate,
                LoanMonthlyFee = loanMonthlyFee,
                WagePercent = wagePercent,
                FeeToBuy = feeToBuy,
                BuyBackPrice = buyBackPrice,
                SellOnPercent = sellOnPercent,
                CanBeRecalled = canBeRecalled,
                CanPlayCupMatches = canPlayCupMatches,
                CanPlayAgainstParentClub = canPlayAgainstParentClub
            };

            EnsureContextRefsThen(() =>
            {
                var mgrRef = _cachedMgrRef;
                if (mgrRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Could not resolve active manager context (game.GameCurrentManager)\"}");
                    return;
                }

                string personTarget = personRefKey.Equals("manager", StringComparison.OrdinalIgnoreCase) ? "manager" : "";
                string personKeyArg = personRefKey.Equals("manager", StringComparison.OrdinalIgnoreCase) ? null : personRefKey;

                ResolveEntity(personTarget, personKeyArg, (personRef, pErr) =>
                {
                    if (personRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(pErr ?? "Could not resolve personRefKey")}}}");
                        return;
                    }

                    string clubTarget = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? "club" : "";
                    string clubKeyArg = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? null : clubRefKey;

                    ResolveEntity(clubTarget, clubKeyArg, (destRef, cErr) =>
                    {
                        if (destRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(cErr ?? "Could not resolve clubRefKey")}}}");
                            return;
                        }

                        string resolvedKind = !string.IsNullOrEmpty(targetKind)
                            ? targetKind
                            : (DetectEntityCategory(destRef) == EntityCategory.NationalTeam ? "national_team" : "club");

                        Action<InteropReference> executeWithDestTeam = destTeamRef =>
                        {
                            InteropReference moveClubCtx = IsTeamReference(destRef) ? _cachedClubRef : destRef;
                            ExecuteMoveCore(personRef, destTeamRef, moveClubCtx, mgrRef, opts, (ok, mErr) =>
                            {
                                if (ok)
                                {
                                    Plugin.WriteLog($"Move dispatched ({mode}, targetKind={resolvedKind}): {personRefKey} -> {clubRefKey}");
                                    onDone($"{{\"ok\":true,\"personRefKey\":{MiniJson.Esc(personRefKey)},\"clubRefKey\":{MiniJson.Esc(clubRefKey)},\"mode\":{MiniJson.Esc(mode)},\"targetKind\":{MiniJson.Esc(resolvedKind)}}}");
                                }
                                else
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(mErr ?? "Move failed")}}}");
                                }
                            });
                        };

                        if (IsTeamReference(destRef))
                        {
                            executeWithDestTeam(destRef);
                        }
                        else
                        {
                            // Both ClubReference AND NationalTeamContainerReference expose MainTeam / Teams!
                            BindObjProps(destRef, new List<string> { "MainTeam", "Teams" }, 450, false, (cVals, _) =>
                            {
                                var mainTeam = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (mainTeam == null)
                                {
                                    var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (teams != null && teams.Count > 0)
                                        mainTeam = teams[0]?.Get()?.TryCast<InteropReference>();
                                }
                                executeWithDestTeam(mainTeam);
                            });
                        }
                    });
                });
            });
        }

        // ==================== /api/swap (Swap Two Players Between Clubs) ====================
        private void HandleSwap(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string keyA = (dict.GetValueOrDefault("personARefKey") ?? "").Trim();
            string keyB = (dict.GetValueOrDefault("personBRefKey") ?? "").Trim();

            if (string.IsNullOrEmpty(keyA)) { onDone("{\"ok\":false,\"error\":\"Missing 'personARefKey'\"}"); return; }
            if (string.IsNullOrEmpty(keyB)) { onDone("{\"ok\":false,\"error\":\"Missing 'personBRefKey'\"}"); return; }
            if (string.Equals(keyA, keyB, StringComparison.OrdinalIgnoreCase))
            {
                onDone("{\"ok\":false,\"error\":\"Cannot swap a player with themselves\"}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                var mgrRef = _cachedMgrRef;
                if (mgrRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Could not resolve active manager context (game.GameCurrentManager)\"}");
                    return;
                }

                ResolveEntity("", keyA, (personA, errA) =>
                {
                    if (personA == null) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errA ?? "Could not resolve personARefKey")}}}"); return; }

                    ResolveEntity("", keyB, (personB, errB) =>
                    {
                        if (personB == null) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errB ?? "Could not resolve personBRefKey")}}}"); return; }

                        var pProps = new List<string> { "UniqueId", "Name", "NameSortOrder", "ContractClub", "Club" };
                        Dictionary<string, TypedValue> valsA = null, valsB = null;
                        int remP = 2;

                        Action afterBothPersons = () =>
                        {
                            long uidA = TvToLong(valsA?.GetValueOrDefault("UniqueId")) ?? 0;
                            long uidB = TvToLong(valsB?.GetValueOrDefault("UniqueId")) ?? 0;
                            string nameA = TvToStr(valsA?.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(nameA)) nameA = TvToStr(valsA?.GetValueOrDefault("NameSortOrder"));
                            string nameB = TvToStr(valsB?.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(nameB)) nameB = TvToStr(valsB?.GetValueOrDefault("NameSortOrder"));

                            if (uidA > 0 && uidA == uidB)
                            {
                                onDone("{\"ok\":false,\"error\":\"Cannot swap the same player with themselves\"}");
                                return;
                            }

                            var clubA = valsA?.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>()
                                ?? valsA?.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();
                            var clubB = valsB?.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>()
                                ?? valsB?.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();

                            if (clubA == null)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: '{nameA}' is currently unemployed (no club)")}}}");
                                return;
                            }
                            if (clubB == null)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: '{nameB}' is currently unemployed (no club)")}}}");
                                return;
                            }

                            var cProps = new List<string> { "UniqueId", "Name", "MainTeam", "Teams" };
                            Dictionary<string, TypedValue> cValsA = null, cValsB = null;
                            int remC = 2;

                            Action afterBothClubs = () =>
                            {
                                long cUidA = TvToLong(cValsA?.GetValueOrDefault("UniqueId")) ?? 0;
                                long cUidB = TvToLong(cValsB?.GetValueOrDefault("UniqueId")) ?? 0;
                                string clubNameA = TvToStr(cValsA?.GetValueOrDefault("Name"));
                                string clubNameB = TvToStr(cValsB?.GetValueOrDefault("Name"));

                                if (cUidA > 0 && cUidA == cUidB)
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: both players already belong to '{clubNameA}'")}}}");
                                    return;
                                }

                                var teamA = cValsA?.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (teamA == null)
                                {
                                    var tList = cValsA?.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (tList != null && tList.Count > 0) teamA = tList[0]?.Get()?.TryCast<InteropReference>();
                                }
                                var teamB = cValsB?.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (teamB == null)
                                {
                                    var tList = cValsB?.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (tList != null && tList.Count > 0) teamB = tList[0]?.Get()?.TryCast<InteropReference>();
                                }

                                if (teamA == null || teamB == null)
                                {
                                    onDone("{\"ok\":false,\"error\":\"Could not resolve MainTeam for one or both clubs\"}");
                                    return;
                                }

                                var permOpts = new MoveClauseOptions { Mode = "permanent" };
                                ExecuteMoveCore(personA, teamB, clubB, mgrRef, permOpts, (ok1, err1) =>
                                {
                                    if (!ok1)
                                    {
                                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Swap step 1 ({nameA} -> {clubNameB}) failed: {err1}")}}}");
                                        return;
                                    }

                                    RunDelayed(220, () =>
                                    {
                                        ExecuteMoveCore(personB, teamA, clubA, mgrRef, permOpts, (ok2, err2) =>
                                        {
                                            if (!ok2)
                                            {
                                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Swap step 2 ({nameB} -> {clubNameA}) failed: {err2}")}}}");
                                                return;
                                            }
                                            Plugin.WriteLog($"Swap completed: {nameA} ({clubNameA}) <-> {nameB} ({clubNameB})");
                                            onDone($"{{\"ok\":true,\"personAName\":{MiniJson.Esc(nameA)},\"personBName\":{MiniJson.Esc(nameB)},\"clubAName\":{MiniJson.Esc(clubNameA)},\"clubBName\":{MiniJson.Esc(clubNameB)}}}");
                                        });
                                    });
                                });
                            };

                            BindObjProps(clubA, cProps, 450, false, (cv, _) => { cValsA = cv; if (Interlocked.Decrement(ref remC) == 0) afterBothClubs(); });
                            BindObjProps(clubB, cProps, 450, false, (cv, _) => { cValsB = cv; if (Interlocked.Decrement(ref remC) == 0) afterBothClubs(); });
                        };

                        BindObjProps(personA, pProps, 450, false, (pv, _) => { valsA = pv; if (Interlocked.Decrement(ref remP) == 0) afterBothPersons(); });
                        BindObjProps(personB, pProps, 450, false, (pv, _) => { valsB = pv; if (Interlocked.Decrement(ref remP) == 0) afterBothPersons(); });
                    });
                });
            });
        }
    }
}
