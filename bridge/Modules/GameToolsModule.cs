using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class GameToolsHelper
    {
        public static bool HasStaffAbilities(long nca, long npa)
        {
            return nca > 0 || npa > 0;
        }

        public static bool ShouldLoadStaffSections(bool isPlayer, long nca, long npa)
        {
            if (!isPlayer) return true;
            return HasStaffAbilities(nca, npa);
        }

        public static bool TryValidateForcedScore(string raw, out int score, out string err)
        {
            score = 0;
            err = null;
            if (string.IsNullOrWhiteSpace(raw))
            {
                err = "Missing score value";
                return false;
            }
            if (!int.TryParse(raw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed))
            {
                err = "Score must be an integer";
                return false;
            }
            if (parsed < 0 || parsed > 25)
            {
                err = "Score must be between 0 and 25";
                return false;
            }
            score = parsed;
            return true;
        }

        public static bool TryValidateForcedResultOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "add":
                case "edit":
                case "remove":
                case "move_up":
                case "move_down":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateStoreOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "unlock_item":
                case "apply_item":
                case "reset_unlocks":
                case "unlock_all_achievements":
                case "clear_achievements":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateTacticsEditOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "quick_pick_best_xi":
                case "quick_pick_rotated":
                case "quick_pick_rotated_more":
                case "quick_pick_rotated_full":
                case "quick_pick_youngsters":
                case "quick_pick_roles_ip":
                case "quick_pick_roles_oop":
                case "set_slot":
                case "set_primary_training_slot":
                case "set_preset":
                case "set_team_instruction":
                case "maximise_familiarity":
                case "improve_cohesion":
                case "set_piece_auto_takers":
                case "set_piece_auto_category":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateDynamicsEditOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "add_mentoring_group":
                case "edit_mentoring_group":
                case "rename_mentoring_group":
                case "delete_mentoring_group":
                case "auto_mentoring":
                case "resolve_group_unhappiness":
                case "resolve_concerns":
                case "remove_all_unhappiness":
                case "max_morale":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateFinancesEditOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "adjust_budget":
                case "set_club_finances":
                case "remove_board_objective":
                case "remove_supporter_objective":
                case "add_vision_objective":
                case "remove_vision_objective":
                case "regenerate_vision":
                case "cancel_affiliate":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateTrainingActionOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "recommended_intensity":
                case "copy_week":
                case "paste_week":
                case "reset_week":
                case "set_all_available":
                case "set_all_unavailable":
                case "auto_training_focus":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateShortlistOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "create":
                case "rename":
                case "delete":
                case "clear":
                case "set_active":
                case "add_player":
                case "remove_player":
                case "add_dof_target":
                case "remove_dof_target":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateLeagueOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "add_league":
                case "confirm_leagues":
                case "undo_leagues":
                case "edit_manager_appearance":
                case "add_manager":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static int ClampYouthPa(int raw)
        {
            if (raw <= 0) return 182;
            if (raw < 120) return 120;
            if (raw > 200) return 200;
            return raw;
        }

        public static int ClampSliderPct(double raw)
        {
            if (double.IsNaN(raw) || double.IsInfinity(raw)) return 50;
            int v = (int)Math.Round(raw);
            if (v < 0) return 0;
            if (v > 100) return 100;
            return v;
        }
    }

    internal sealed partial class BridgeController
    {
        private static readonly string[] ForcedResultsContainerProps = new[]
        {
            "ForcedResults", "ForcedResultsMaxIndex", "Items", "List", "Entries"
        };

        private static readonly string[] ForcedResultEntryProps = new[]
        {
            "UniqueId", "Index", "HomeTeam", "AwayTeam", "HomeTeamName", "AwayTeamName",
            "HomeScore", "AwayScore", "HomeGoals", "AwayGoals",
            "Date", "FixtureDate", "MatchDate", "Competition", "CompetitionName", "Fixture"
        };

        private static readonly string[] StoreItemProbeProps = new[]
        {
            "StoreItemId", "UniqueId", "Id", "Name", "Title", "Description",
            "UnlockableItemStatus", "IsUnlocked", "IsApplied", "StoreItemApplyFlag", "UnlockDate"
        };

        private static readonly string[] ClubExtrasProps = new[]
        {
            "Name", "UniqueId",
            "ClubBudgetAdjustment",
            "AffiliatedClubsList", "AffiliatedClubsDetailsList",
            "ClubVisionObjectives", "BoardObjectives", "ClubVisionMeetingActionableObjectives",
            "ClubVisionMeetingEditSession",
            "SquadNumbersEditSession"
        };

        private static readonly string[] BudgetAdjustmentProps = new[]
        {
            "BudgetAdjustmentCanEditBudgets",
            "BudgetAdjustmentCanEditBudgetUp",
            "BudgetAdjustmentCanEditBudgetDown",
            "BudgetAdjustmentSliderValue",
            "BudgetAdjustmentEditedTransferValue",
            "BudgetAdjustmentEditedOtherValue",
            "BudgetAdjustmentCurrentSpendString",
            "BudgetAdjustmentOtherBudgetString",
            "BudgetAdjustmentScoutingBudgetString",
            "BudgetAdjustmentFFpString",
            "BudgetAdjustmentBoardString"
        };

        private static readonly string[] AffiliateEntryProps = new[]
        {
            "UniqueId", "Name", "ClubName", "AffiliateClub", "Type", "LinkType",
            "AffiliateClubLinkStrings", "AnnualFee", "Fee", "CanCancelAffiliateLink"
        };

        // ==================== GET /api/forced-results ====================
        private void HandleGetForcedResults(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"available\":false,\"error\":{MiniJson.Esc(err)},\"items\":[]}}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null)
                {
                    onDone("{\"ok\":true,\"available\":false,\"maxIndex\":0,\"items\":[]}");
                    return;
                }

                BindObjPropsWithContext(gameRef, new List<string> { "ForcedResults", "ForcedResultsMaxIndex" }, 450, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (gVals, _) =>
                {
                    try
                    {
                        var frTv = gVals.GetValueOrDefault("ForcedResults");
                        long maxIdx = TvToLong(gVals.GetValueOrDefault("ForcedResultsMaxIndex")) ?? 0;
                        var frRef = frTv?.Get()?.TryCast<InteropReference>();
                        var directList = TryGetTypedList(frTv);

                        if (directList != null)
                        {
                            EmitForcedResultsList(directList, maxIdx, true, onDone);
                            return;
                        }

                        if (frRef == null)
                        {
                            onDone($"{{\"ok\":true,\"available\":false,\"maxIndex\":{MiniJson.Num(maxIdx)},\"items\":[]}}");
                            return;
                        }

                        BindObjPropsWithContext(frRef, new List<string>(ForcedResultsContainerProps), 450, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cVals, __) =>
                        {
                            try
                            {
                                long innerMax = TvToLong(cVals.GetValueOrDefault("ForcedResultsMaxIndex")) ?? maxIdx;
                                Il2CppSystem.Collections.Generic.List<TypedValue> list =
                                    TryGetTypedList(cVals.GetValueOrDefault("ForcedResults"))
                                    ?? TryGetTypedList(cVals.GetValueOrDefault("Items"))
                                    ?? TryGetTypedList(cVals.GetValueOrDefault("List"))
                                    ?? TryGetTypedList(cVals.GetValueOrDefault("Entries"));
                                EmitForcedResultsList(list, innerMax, true, onDone);
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"available\":false,\"error\":{MiniJson.Esc(ex.Message)},\"items\":[]}}");
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"available\":false,\"error\":{MiniJson.Esc(ex.Message)},\"items\":[]}}");
                    }
                });
            });
        }

        private void EmitForcedResultsList(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            long maxIndex,
            bool available,
            Action<string> onDone)
        {
            if (list == null || list.Count == 0)
            {
                onDone($"{{\"ok\":true,\"available\":{(available ? "true" : "false")},\"maxIndex\":{MiniJson.Num(maxIndex)},\"items\":[]}}");
                return;
            }

            int count = Math.Min(list.Count, 30);
            var itemJsons = new string[count];
            int rem = count;

            Action finishOne = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    var sb = new StringBuilder(1024);
                    sb.Append($"{{\"ok\":true,\"available\":{(available ? "true" : "false")},\"maxIndex\":{MiniJson.Num(maxIndex)},\"items\":[");
                    bool first = true;
                    for (int i = 0; i < count; i++)
                    {
                        if (string.IsNullOrEmpty(itemJsons[i])) continue;
                        if (!first) sb.Append(',');
                        sb.Append(itemJsons[i]);
                        first = false;
                    }
                    sb.Append("]}");
                    onDone(sb.ToString());
                }
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                var tv = list[i];
                var iref = tv?.Get()?.TryCast<InteropReference>();
                if (iref != null)
                {
                    BindObjPropsWithContext(iref, new List<string>(ForcedResultEntryProps), 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (ev, _) =>
                    {
                        try
                        {
                            string home = FirstNonEmpty(TvToStrOrDyn(ev.GetValueOrDefault("HomeTeamName")), TvToStrOrDyn(ev.GetValueOrDefault("HomeTeam")));
                            string away = FirstNonEmpty(TvToStrOrDyn(ev.GetValueOrDefault("AwayTeamName")), TvToStrOrDyn(ev.GetValueOrDefault("AwayTeam")));
                            long hs = TvToLongOrDyn(ev.GetValueOrDefault("HomeScore")) ?? TvToLongOrDyn(ev.GetValueOrDefault("HomeGoals")) ?? 0;
                            long ascore = TvToLongOrDyn(ev.GetValueOrDefault("AwayScore")) ?? TvToLongOrDyn(ev.GetValueOrDefault("AwayGoals")) ?? 0;
                            string date = FirstNonEmpty(FormatDateOrStr(ev.GetValueOrDefault("Date")), FormatDateOrStr(ev.GetValueOrDefault("FixtureDate")), FormatDateOrStr(ev.GetValueOrDefault("MatchDate")));
                            string comp = FirstNonEmpty(TvToStrOrDyn(ev.GetValueOrDefault("CompetitionName")), TvToStrOrDyn(ev.GetValueOrDefault("Competition")));
                            long uid = TvToLong(ev.GetValueOrDefault("UniqueId")) ?? 0;
                            string rk = $"fr_{MiniJson.Num(idx)}_{MiniJson.Num(uid)}";
                            CacheEntity(rk, iref);

                            itemJsons[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"refKey\":{MiniJson.Esc(rk)},\"homeTeam\":{MiniJson.Esc(home)},\"awayTeam\":{MiniJson.Esc(away)},\"homeScore\":{MiniJson.Num(hs)},\"awayScore\":{MiniJson.Num(ascore)},\"date\":{MiniJson.Esc(date)},\"competition\":{MiniJson.Esc(comp)}}}";
                        }
                        catch { }
                        finally { finishOne(); }
                    });
                }
                else
                {
                    var dyn = tv?.Get()?.TryCast<DynamicReference>();
                    if (dyn != null)
                    {
                        string home = FirstNonEmpty(TvToStrOrDyn(ReadDynamicProp(dyn, "HomeTeamName")), TvToStrOrDyn(ReadDynamicProp(dyn, "HomeTeam")));
                        string away = FirstNonEmpty(TvToStrOrDyn(ReadDynamicProp(dyn, "AwayTeamName")), TvToStrOrDyn(ReadDynamicProp(dyn, "AwayTeam")));
                        long hs = TvToLongOrDyn(ReadDynamicProp(dyn, "HomeScore")) ?? TvToLongOrDyn(ReadDynamicProp(dyn, "HomeGoals")) ?? 0;
                        long ascore = TvToLongOrDyn(ReadDynamicProp(dyn, "AwayScore")) ?? TvToLongOrDyn(ReadDynamicProp(dyn, "AwayGoals")) ?? 0;
                        string date = FormatDateOrStr(ReadDynamicProp(dyn, "Date"));
                        string comp = TvToStrOrDyn(ReadDynamicProp(dyn, "CompetitionName"));
                        itemJsons[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"refKey\":\"\",\"homeTeam\":{MiniJson.Esc(home)},\"awayTeam\":{MiniJson.Esc(away)},\"homeScore\":{MiniJson.Num(hs)},\"awayScore\":{MiniJson.Num(ascore)},\"date\":{MiniJson.Esc(date)},\"competition\":{MiniJson.Esc(comp)}}}";
                    }
                    finishOne();
                }
            }
        }

        // ==================== POST /api/forced-results/mutate ====================
        private void HandleMutateForcedResult(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateForcedResultOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid 'op' (expected add|edit|remove|move_up|move_down)\"}");
                return;
            }

            int homeScore = 0;
            int awayScore = 0;
            if (op == "add" || op == "edit")
            {
                if (!GameToolsHelper.TryValidateForcedScore(dict.GetValueOrDefault("homeScore"), out homeScore, out string hsErr))
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("homeScore: " + hsErr)}}}");
                    return;
                }
                if (!GameToolsHelper.TryValidateForcedScore(dict.GetValueOrDefault("awayScore"), out awayScore, out string asErr))
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("awayScore: " + asErr)}}}");
                    return;
                }
            }

            int index = 0;
            if (dict.TryGetValue("index", out string idxStr) && int.TryParse((idxStr ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedIdx) && parsedIdx >= 0)
                index = parsedIdx;

            string fixtureRefKey = (dict.GetValueOrDefault("refKey") ?? dict.GetValueOrDefault("fixtureRefKey") ?? "").Trim();
            string opponentRefKey = (dict.GetValueOrDefault("opponentRefKey") ?? "").Trim();
            string matchDateIso = (dict.GetValueOrDefault("date") ?? "").Trim();
            bool isHome = !string.Equals((dict.GetValueOrDefault("isHome") ?? "true").Trim(), "false", StringComparison.OrdinalIgnoreCase);

            EnsureContextRefsThen(() =>
            {
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"GameReference not available\"}");
                    return;
                }

                BindObjPropsWithContext(gameRef, new List<string> { "ForcedResults" }, 400, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (gVals, _) =>
                {
                    try
                    {
                        var frTarget = gVals.GetValueOrDefault("ForcedResults")?.Get()?.TryCast<InteropReference>() ?? gameRef;
                        if (!string.IsNullOrEmpty(fixtureRefKey) && _entityCache.TryGetValue(fixtureRefKey, out var cachedFr) && cachedFr != null)
                        {
                            if (op == "remove" || op == "edit" || op == "move_up" || op == "move_down")
                                frTarget = cachedFr;
                        }

                        InteropEventIDs evId;
                        switch (op)
                        {
                            case "add": evId = InteropEventIDs.EventFmxAddForcedResult; break;
                            case "edit": evId = InteropEventIDs.EventFmxEditForcedResult; break;
                            case "remove": evId = InteropEventIDs.EventFmxRemoveForcedResult; break;
                            case "move_up": evId = InteropEventIDs.EventFmxMoveUpForcedResult; break;
                            default: evId = InteropEventIDs.EventFmxMoveDownForcedResult; break;
                        }

                        TypedValue payload = TypedValue.Null;
                        if (op == "add" || op == "edit")
                        {
                            var dyn = new DynamicReference();
                            SetDynPropIfValid(dyn, "Index", TypedValue.Create(index));
                            SetDynPropIfValid(dyn, "HomeScore", TypedValue.Create(homeScore));
                            SetDynPropIfValid(dyn, "AwayScore", TypedValue.Create(awayScore));
                            SetDynPropIfValid(dyn, "HomeGoals", TypedValue.Create(homeScore));
                            SetDynPropIfValid(dyn, "AwayGoals", TypedValue.Create(awayScore));
                            if (_cachedTeamRef != null)
                            {
                                SetDynPropIfValid(dyn, isHome ? "HomeTeam" : "AwayTeam", TypedValue.Create(_cachedTeamRef));
                            }
                            if (!string.IsNullOrEmpty(opponentRefKey) && _entityCache.TryGetValue(opponentRefKey, out var oppRef) && oppRef != null)
                            {
                                SetDynPropIfValid(dyn, isHome ? "AwayTeam" : "HomeTeam", TypedValue.Create(oppRef));
                            }
                            if (DateWriteHelper.TryParseIsoDate(matchDateIso, out int dy, out int dm, out int dd, out string _dateErr))
                            {
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(dy, dm, dd));
                                SetDynPropIfValid(dyn, "Date", TypedValue.Create<FM.GamePlugin.GameDate>(gd));
                            }
                            payload = TypedValue.Create(dyn);
                        }
                        else
                        {
                            payload = TypedValue.Create(index);
                        }

                        _interop.SendEvent((uint)evId, frTarget, payload);
                        Plugin.WriteLog($"ForcedResult {op} dispatched ({evId}) idx={index} score={homeScore}-{awayScore}");
                        onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())},\"homeScore\":{MiniJson.Num(homeScore)},\"awayScore\":{MiniJson.Num(awayScore)},\"index\":{MiniJson.Num(index)}}}");
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            });
        }

        // ==================== POST /api/game/run-to-date ====================
        private void HandleRunToDate(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string targetDate = (dict.GetValueOrDefault("targetDate") ?? dict.GetValueOrDefault("date") ?? "").Trim();
            if (!DateWriteHelper.TryParseIsoDate(targetDate, out _, out _, out _, out string dErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(dErr ?? "Invalid targetDate (YYYY-MM-DD)")}}}");
                return;
            }

            // EventFmxDebugRunToDate is stripped in retail game_plugin.dll; execute real GoOnHoliday to targetDate instead!
            ExecuteGoOnHolidayCore(4, targetDate, 1, true, true, false, -1, false, 0, (ok, used, hErr) =>
            {
                if (ok)
                {
                    Plugin.WriteLog($"RunToDate (real GoOnHoliday) dispatched -> {targetDate} via {used}");
                    onDone($"{{\"ok\":true,\"targetDate\":{MiniJson.Esc(targetDate)},\"event\":{MiniJson.Esc(used)}}}");
                }
                else
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(hErr ?? "Could not start holiday to target date")}}}");
                }
            });
        }

        private void DispatchCanonicalAction(ActionID actionId, string target, string refKey, Action<string> onDone)
        {
            string body = $"{{\"action\":{MiniJson.Esc(actionId.ToString())},\"target\":{MiniJson.Esc(target ?? "")},\"refKey\":{MiniJson.Esc(refKey ?? "")},\"canonical\":true}}";
            HandleAction(body, onDone);
        }

        // ==================== GET /api/store & POST /api/store/unlock ====================
        private void HandleGetStoreItems(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"items\":[]}}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                InteropReference storeRef = null;
                try { storeRef = StoreReference.Instance; } catch { }
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                InteropReference primaryRef = storeRef ?? gameRef;
                if (primaryRef == null)
                {
                    onDone("{\"ok\":true,\"items\":[]}");
                    return;
                }

                Action<Il2CppSystem.Collections.Generic.List<TypedValue>> emitList = list =>
                {
                    if (list == null || list.Count == 0)
                    {
                        onDone("{\"ok\":true,\"items\":[]}");
                        return;
                    }

                    int count = Math.Min(list.Count, 40);
                    var itemJsons = new string[count];
                    int rem = count;

                    Action finishOne = () =>
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                        {
                            var sb = new StringBuilder(1024);
                            sb.Append("{\"ok\":true,\"items\":[");
                            bool first = true;
                            for (int i = 0; i < count; i++)
                            {
                                if (string.IsNullOrEmpty(itemJsons[i])) continue;
                                if (!first) sb.Append(',');
                                sb.Append(itemJsons[i]);
                                first = false;
                            }
                            sb.Append("]}");
                            onDone(sb.ToString());
                        }
                    };

                    for (int i = 0; i < count; i++)
                    {
                        int idx = i;
                        var iref = list[i]?.Get()?.TryCast<InteropReference>();
                        if (iref == null) { finishOne(); continue; }

                        BindObjPropsWithContext(iref, new List<string>(StoreItemProbeProps), 300, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (sv, __) =>
                        {
                            try
                            {
                                long itemId = TvToLong(sv.GetValueOrDefault("StoreItemId")) ?? TvToLong(sv.GetValueOrDefault("UniqueId")) ?? TvToLong(sv.GetValueOrDefault("Id")) ?? idx;
                                string name = FirstNonEmpty(TvToStrOrDyn(sv.GetValueOrDefault("Name")), TvToStrOrDyn(sv.GetValueOrDefault("Title")), $"Store Item #{itemId}");
                                string desc = TvToStrOrDyn(sv.GetValueOrDefault("Description"));
                                string status = TvToStrOrDyn(sv.GetValueOrDefault("UnlockableItemStatus"));
                                bool unlocked = TvToBool(sv.GetValueOrDefault("IsUnlocked")) || status.IndexOf("unlock", StringComparison.OrdinalIgnoreCase) >= 0;
                                bool applied = TvToBool(sv.GetValueOrDefault("IsApplied")) || TvToBool(sv.GetValueOrDefault("StoreItemApplyFlag"));
                                string rk = $"store_{MiniJson.Num(itemId)}_{MiniJson.Num(idx)}";
                                CacheEntity(rk, iref);

                                itemJsons[idx] = $"{{\"id\":{MiniJson.Num(itemId)},\"refKey\":{MiniJson.Esc(rk)},\"name\":{MiniJson.Esc(name)},\"description\":{MiniJson.Esc(desc)},\"status\":{MiniJson.Esc(status)},\"unlocked\":{(unlocked ? "true" : "false")},\"applied\":{(applied ? "true" : "false")}}}";
                            }
                            catch { }
                            finally { finishOne(); }
                        });
                    }
                };

                var storeProps = new List<string> { "UnlockablesItems", "StoreItems", "Items", "Unlockables" };
                BindObjPropsWithContext(primaryRef, storeProps, 400, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (gVals, _) =>
                {
                    try
                    {
                        var list = TryGetTypedList(gVals.GetValueOrDefault("UnlockablesItems"))
                            ?? TryGetTypedList(gVals.GetValueOrDefault("StoreItems"))
                            ?? TryGetTypedList(gVals.GetValueOrDefault("Items"))
                            ?? TryGetTypedList(gVals.GetValueOrDefault("Unlockables"));

                        if ((list == null || list.Count == 0) && storeRef != null && gameRef != null && !ReferenceEquals(primaryRef, gameRef))
                        {
                            BindObjPropsWithContext(gameRef, storeProps, 350, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (gVals2, __) =>
                            {
                                try
                                {
                                    var fallbackList = TryGetTypedList(gVals2.GetValueOrDefault("UnlockablesItems"))
                                        ?? TryGetTypedList(gVals2.GetValueOrDefault("StoreItems"))
                                        ?? TryGetTypedList(gVals2.GetValueOrDefault("Unlockables"));
                                    emitList(fallbackList);
                                }
                                catch (Exception ex2)
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex2.Message)},\"items\":[]}}");
                                }
                            });
                            return;
                        }

                        emitList(list);
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"items\":[]}}");
                    }
                });
            });
        }

        private void HandleStoreUnlock(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateStoreOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid 'op' (expected unlock_item|apply_item|reset_unlocks|unlock_all_achievements|clear_achievements)\"}");
                return;
            }

            string refKey = (dict.GetValueOrDefault("refKey") ?? "").Trim();
            string itemIdStr = (dict.GetValueOrDefault("itemId") ?? dict.GetValueOrDefault("id") ?? "").Trim();

            EnsureContextRefsThen(() =>
            {
                InteropReference targetRef = null;
                if (!string.IsNullOrEmpty(refKey) && _entityCache.TryGetValue(refKey, out var cached) && cached != null)
                    targetRef = cached;
                if (targetRef == null && (op == "unlock_item" || op == "apply_item" || op == "reset_unlocks"))
                {
                    try { targetRef = StoreReference.Instance; } catch { }
                }
                if (targetRef == null)
                {
                    try { targetRef = GameReference.Instance; } catch { }
                }
                if (targetRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"StoreReference / GameReference not available\"}");
                    return;
                }

                try
                {
                    InteropEventIDs evId;
                    TypedValue payload = TypedValue.Null;
                    switch (op)
                    {
                        case "unlock_item":
                            evId = InteropEventIDs.EventFmxDebugUnlockStoreItem;
                            if (int.TryParse(itemIdStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int uidInt))
                                payload = TypedValue.Create(uidInt);
                            else if (!string.IsNullOrEmpty(itemIdStr))
                                payload = TypedValue.Create(itemIdStr);
                            break;
                        case "apply_item":
                            evId = InteropEventIDs.EventFmxApplyStoreItem;
                            if (int.TryParse(itemIdStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int aidInt))
                                payload = TypedValue.Create(aidInt);
                            break;
                        case "reset_unlocks":
                            evId = InteropEventIDs.EventFmxDebugResetStoreUnlocks;
                            break;
                        case "unlock_all_achievements":
                            evId = InteropEventIDs.EventFmxDebugUnlockAllAchievements;
                            break;
                        default:
                            evId = InteropEventIDs.EventFmxDebugClearAllAchievements;
                            break;
                    }

                    _interop.SendEvent((uint)evId, targetRef, payload);
                    Plugin.WriteLog($"Store/Achievement action executed: {op} ({evId})");
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== POST /api/shortlists/manage ====================
        private void HandleManageShortlist(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateShortlistOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid shortlist 'op'\"}");
                return;
            }

            string name = (dict.GetValueOrDefault("name") ?? "").Trim();
            string personRefKey = (dict.GetValueOrDefault("personRefKey") ?? dict.GetValueOrDefault("refKey") ?? "").Trim();
            int index = 0;
            if (dict.TryGetValue("index", out string idxStr) && int.TryParse((idxStr ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int pi) && pi >= 0)
                index = pi;

            EnsureContextRefsThen(() =>
            {
                if (op == "add_player" || op == "remove_player" || op == "add_dof_target" || op == "remove_dof_target")
                {
                    if (string.IsNullOrEmpty(personRefKey))
                    {
                        onDone("{\"ok\":false,\"error\":\"Missing 'personRefKey'\"}");
                        return;
                    }
                    ActionID actId = op == "add_player"
                        ? ActionID.PersonAddPlayersToShortlist
                        : op == "remove_player"
                            ? ActionID.PersonRemovePlayersFromShortlist
                            : op == "add_dof_target"
                                ? ActionID.PersonAddPlayersAsTransferTargets
                                : ActionID.PersonRemovePlayersAsTransferTargets;

                    DispatchCanonicalAction(actId, "", personRefKey, onDone);
                    return;
                }

                InteropReference mgrTarget = _cachedMgrRef;
                if (mgrTarget == null)
                {
                    try { mgrTarget = GameReference.Instance; } catch { }
                }
                if (mgrTarget == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Manager context not ready\"}");
                    return;
                }

                try
                {
                    InteropEventIDs evId;
                    TypedValue payload = TypedValue.Null;
                    switch (op)
                    {
                        case "create":
                            evId = InteropEventIDs.EventFmxCreateShortlist;
                            payload = !string.IsNullOrEmpty(name) ? TypedValue.Create(name) : TypedValue.Create("FM27 Studio Shortlist");
                            break;
                        case "rename":
                            evId = InteropEventIDs.EventFmxRenameShortlist;
                            payload = TypedValue.Create(name);
                            break;
                        case "delete":
                            evId = InteropEventIDs.EventFmxDeleteShortlistConfirmed;
                            payload = TypedValue.Create(index);
                            break;
                        case "clear":
                            evId = InteropEventIDs.EventFmxClearShortlistConfirmed;
                            payload = TypedValue.Create(index);
                            break;
                        default:
                            evId = InteropEventIDs.EventFmxSetActiveShortlist;
                            payload = TypedValue.Create(index);
                            break;
                    }
                    _interop.SendEvent((uint)evId, mgrTarget, payload);
                    Plugin.WriteLog($"Shortlist manage executed: {op} ({evId})");
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== POST /api/leagues/manage ====================
        private void HandleManageLeagues(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateLeagueOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid 'op' (expected add_league|confirm_leagues|undo_leagues|edit_manager_appearance|add_manager)\"}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                InteropReference mgrRef = _cachedMgrRef;

                try
                {
                    if (op == "edit_manager_appearance")
                    {
                        var target = mgrRef ?? gameRef;
                        if (target == null) { onDone("{\"ok\":false,\"error\":\"Manager context not ready\"}"); return; }
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxEditManagerAppearance, target, TypedValue.Null);
                        onDone("{\"ok\":true,\"op\":\"edit_manager_appearance\",\"event\":\"EventFmxEditManagerAppearance\"}");
                        return;
                    }
                    if (op == "add_manager")
                    {
                        if (gameRef == null) { onDone("{\"ok\":false,\"error\":\"GameReference not ready\"}"); return; }
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxAddManager, gameRef, TypedValue.Null);
                        onDone("{\"ok\":true,\"op\":\"add_manager\",\"event\":\"EventFmxAddManager\"}");
                        return;
                    }

                    if (gameRef == null) { onDone("{\"ok\":false,\"error\":\"GameReference not ready\"}"); return; }
                    InteropEventIDs evId = op == "add_league"
                        ? InteropEventIDs.EventFmxAddLeague
                        : op == "confirm_leagues"
                            ? InteropEventIDs.EventFmxConfirmAddRemoveLeagues
                            : InteropEventIDs.EventFmxUndoAddRemoveLeagues;

                    string nationRefKey = (dict.GetValueOrDefault("nationRefKey") ?? "").Trim();
                    TypedValue payload = TypedValue.Null;
                    if (!string.IsNullOrEmpty(nationRefKey) && _entityCache.TryGetValue(nationRefKey, out var nRef) && nRef != null)
                        payload = TypedValue.Create(nRef);

                    _interop.SendEvent((uint)evId, gameRef, payload);
                    Plugin.WriteLog($"Leagues/Manager op executed: {op} ({evId})");
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== POST /api/tactics/edit ====================
        private void HandleTacticsEdit(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateTacticsEditOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid tactics edit 'op'\"}");
                return;
            }

            int slotIndex = 0;
            if (dict.TryGetValue("slot", out string slotStr) && int.TryParse((slotStr ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int sIdx) && sIdx >= 0)
                slotIndex = sIdx;

            string rawValue = (dict.GetValueOrDefault("value") ?? "").Trim();
            string teamScope = (dict.GetValueOrDefault("scope") ?? "club").Trim().ToLowerInvariant();
            int teamIndex = int.TryParse((dict.GetValueOrDefault("teamIndex") ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int tIdx) ? tIdx : 0;
            bool customTeam = teamScope == "nation" || teamIndex > 0;

            EnsureContextRefsThen(() =>
            ResolveTacticsTeam(teamScope, teamIndex, (teamRef, _, teamErr) =>
            {
                if (teamRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(teamErr ?? "No active managed team found")}}}");
                    return;
                }

                try
                {
                    // Canonical team actions resolve their target by refKey; register the chosen team under a synthetic key.
                    string teamKey = "";
                    if (customTeam)
                    {
                        teamKey = $"tactics_team_{teamScope}_{teamIndex}";
                        CacheEntity(teamKey, teamRef);
                    }
                    if (op == "maximise_familiarity")
                    {
                        DispatchCanonicalAction(ActionID.TeamMaximiseTacticalUnderstanding, "team", teamKey, onDone);
                        return;
                    }
                    if (op == "improve_cohesion")
                    {
                        DispatchCanonicalAction(ActionID.TeamImproveTeamCohesion, "team", teamKey, onDone);
                        return;
                    }

                    InteropEventIDs evId;
                    TypedValue payload = TypedValue.Null;
                    switch (op)
                    {
                        case "quick_pick_best_xi": evId = InteropEventIDs.EventFmxQuickPickBestXI; break;
                        case "quick_pick_rotated": evId = InteropEventIDs.EventFmxQuickPickRotatedSlight; break;
                        case "quick_pick_rotated_more": evId = InteropEventIDs.EventFmxQuickPickRotatedMore; break;
                        case "quick_pick_rotated_full": evId = InteropEventIDs.EventFmxQuickPickRotatedFull; break;
                        case "quick_pick_youngsters": evId = InteropEventIDs.EventFmxQuickPickYoungsters; break;
                        case "quick_pick_roles_ip": evId = InteropEventIDs.EventFmxQuickPickRolesIP; break;
                        case "quick_pick_roles_oop": evId = InteropEventIDs.EventFmxQuickPickRolesOOP; break;
                        case "set_slot":
                            evId = InteropEventIDs.EventFmxSetTacticSlot;
                            payload = TypedValue.Create(slotIndex);
                            break;
                        case "set_primary_training_slot":
                            evId = InteropEventIDs.EventFmxSetPrimaryTrainingTacticSlot;
                            payload = TypedValue.Create(slotIndex);
                            break;
                        case "set_preset":
                            evId = InteropEventIDs.EventFmxSetPresetTactic;
                            if (int.TryParse(rawValue, NumberStyles.Integer, CultureInfo.InvariantCulture, out int pInt))
                                payload = TypedValue.Create(pInt);
                            else if (!string.IsNullOrEmpty(rawValue))
                                payload = TypedValue.Create(rawValue);
                            break;
                        case "set_team_instruction":
                            evId = InteropEventIDs.EventFmxSetTacticTeamInstruction;
                            if (int.TryParse(rawValue, NumberStyles.Integer, CultureInfo.InvariantCulture, out int tiInt))
                                payload = TypedValue.Create(tiInt);
                            else if (!string.IsNullOrEmpty(rawValue))
                                payload = TypedValue.Create(rawValue);
                            break;
                        case "set_piece_auto_takers":
                            evId = InteropEventIDs.EventFmxSetPieceAskToAssignTakers;
                            break;
                        default:
                            evId = InteropEventIDs.EventFmxSetPieceAskToAssignCategory;
                            break;
                    }

                    _interop.SendEvent((uint)evId, teamRef, payload);
                    Plugin.WriteLog($"Tactics edit dispatched: {op} ({evId}) team={teamScope}:{teamIndex}");
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            }));
        }

        // ==================== POST /api/dynamics/edit ====================
        private void HandleDynamicsEdit(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateDynamicsEditOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid dynamics edit 'op'\"}");
                return;
            }

            int groupIndex = 0;
            if (dict.TryGetValue("groupIndex", out string giStr) && int.TryParse((giStr ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int gi) && gi >= 0)
                groupIndex = gi;
            string groupName = (dict.GetValueOrDefault("name") ?? "").Trim();

            EnsureContextRefsThen(() =>
            {
                var teamRef = _cachedTeamRef;
                if (teamRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"No active managed team found\"}");
                    return;
                }

                try
                {
                    switch (op)
                    {
                        case "auto_mentoring":
                            DispatchCanonicalAction(ActionID.TeamSetRecommendedMentoringGroups, "team", "", onDone);
                            return;
                        case "resolve_group_unhappiness":
                            DispatchCanonicalAction(ActionID.TeamResolveGroupUnhappiness, "team", "", onDone);
                            return;
                        case "resolve_concerns":
                            DispatchCanonicalAction(ActionID.TeamResolvePlayerConcerns, "team", "", onDone);
                            return;
                        case "remove_all_unhappiness":
                            DispatchCanonicalAction(ActionID.TeamRemoveAllUnhappiness, "team", "", onDone);
                            return;
                        case "max_morale":
                            DispatchCanonicalAction(ActionID.TeamChangeAllMorale, "team", "", onDone);
                            return;
                        case "add_mentoring_group":
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxAddMentoringGroup, teamRef, !string.IsNullOrEmpty(groupName) ? TypedValue.Create(groupName) : TypedValue.Null);
                            onDone("{\"ok\":true,\"op\":\"add_mentoring_group\",\"event\":\"EventFmxAddMentoringGroup\"}");
                            return;
                        case "rename_mentoring_group":
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxEditMentoringGroupName, teamRef, TypedValue.Create(groupName));
                            onDone("{\"ok\":true,\"op\":\"rename_mentoring_group\",\"event\":\"EventFmxEditMentoringGroupName\"}");
                            return;
                        case "delete_mentoring_group":
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxDeleteMentoringGroup, teamRef, TypedValue.Create(groupIndex));
                            onDone("{\"ok\":true,\"op\":\"delete_mentoring_group\",\"event\":\"EventFmxDeleteMentoringGroup\"}");
                            return;
                        default:
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxEditMentoringGroup, teamRef, TypedValue.Create(groupIndex));
                            onDone("{\"ok\":true,\"op\":\"edit_mentoring_group\",\"event\":\"EventFmxEditMentoringGroup\"}");
                            return;
                    }
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== GET /api/club/extras (Budget Adjustment, Vision Objectives, Affiliates) ====================
        private void HandleGetClubExtras(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"budgetAdjustment\":null,\"boardObjectives\":[],\"affiliates\":[]}}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")},\"budgetAdjustment\":null,\"boardObjectives\":[],\"affiliates\":[]}}");
                        return;
                    }

                    BindObjPropsWithContext(clubRef, new List<string>(ClubExtrasProps), 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                    {
                        try
                        {
                            string clubName = TvToStrOrDyn(cVals.GetValueOrDefault("Name"));
                            var budgetRef = cVals.GetValueOrDefault("ClubBudgetAdjustment")?.Get()?.TryCast<InteropReference>();
                            var affList = TryGetTypedList(cVals.GetValueOrDefault("AffiliatedClubsDetailsList"))
                                ?? TryGetTypedList(cVals.GetValueOrDefault("AffiliatedClubsList"));
                            var objList = TryGetTypedList(cVals.GetValueOrDefault("ClubVisionObjectives"))
                                ?? TryGetTypedList(cVals.GetValueOrDefault("BoardObjectives"))
                                ?? TryGetTypedList(cVals.GetValueOrDefault("ClubVisionMeetingActionableObjectives"));

                            string budgetJson = "null";
                            var affiliateJsons = new List<string>();
                            var objectiveJsons = new List<string>();

                            int pending = 3;
                            Action branchDone = () =>
                            {
                                if (Interlocked.Decrement(ref pending) != 0) return;
                                var sb = new StringBuilder(1024);
                                sb.Append("{\"ok\":true,");
                                sb.Append($"\"clubName\":{MiniJson.Esc(clubName)},");
                                sb.Append($"\"budgetAdjustment\":{budgetJson},");
                                sb.Append($"\"boardObjectives\":[{string.Join(",", objectiveJsons)}],");
                                sb.Append($"\"affiliates\":[{string.Join(",", affiliateJsons)}]");
                                sb.Append("}");
                                onDone(sb.ToString());
                            };

                            // Branch 1: Budget adjustment slider
                            if (budgetRef != null)
                            {
                                BindObjPropsWithContext(budgetRef, new List<string>(BudgetAdjustmentProps), 350, false, _cachedMgrRef, _cachedTeamRef, clubRef, (bv, __) =>
                                {
                                    try
                                    {
                                        bool canEdit = TvToBool(bv.GetValueOrDefault("BudgetAdjustmentCanEditBudgets"));
                                        bool canUp = TvToBool(bv.GetValueOrDefault("BudgetAdjustmentCanEditBudgetUp"));
                                        bool canDown = TvToBool(bv.GetValueOrDefault("BudgetAdjustmentCanEditBudgetDown"));
                                        double sliderVal = TvToDouble(bv.GetValueOrDefault("BudgetAdjustmentSliderValue")) ?? 50.0;
                                        long editedTransfer = TvToMoneyLong(bv.GetValueOrDefault("BudgetAdjustmentEditedTransferValue"));
                                        long editedWage = TvToMoneyLong(bv.GetValueOrDefault("BudgetAdjustmentEditedOtherValue"));
                                        string spendStr = TvToStrOrDyn(bv.GetValueOrDefault("BudgetAdjustmentCurrentSpendString"));
                                        string ffpStr = TvToStrOrDyn(bv.GetValueOrDefault("BudgetAdjustmentFFpString"));
                                        string boardStr = TvToStrOrDyn(bv.GetValueOrDefault("BudgetAdjustmentBoardString"));

                                        budgetJson = $"{{\"canEdit\":{(canEdit ? "true" : "false")},\"canUp\":{(canUp ? "true" : "false")},\"canDown\":{(canDown ? "true" : "false")},\"sliderValue\":{MiniJson.Num(sliderVal)},\"editedTransfer\":{MiniJson.Num(editedTransfer)},\"editedWage\":{MiniJson.Num(editedWage)},\"spendText\":{MiniJson.Esc(spendStr)},\"ffpText\":{MiniJson.Esc(ffpStr)},\"boardText\":{MiniJson.Esc(boardStr)}}}";
                                    }
                                    catch { }
                                    finally { branchDone(); }
                                });
                            }
                            else
                            {
                                branchDone();
                            }

                            // Branch 2: Affiliates
                            if (affList != null && affList.Count > 0)
                            {
                                int ac = Math.Min(affList.Count, 20);
                                var arr = new string[ac];
                                int aRem = ac;
                                Action aDone = () =>
                                {
                                    if (Interlocked.Decrement(ref aRem) == 0)
                                    {
                                        for (int i = 0; i < ac; i++)
                                            if (!string.IsNullOrEmpty(arr[i])) affiliateJsons.Add(arr[i]);
                                        branchDone();
                                    }
                                };

                                for (int i = 0; i < ac; i++)
                                {
                                    int idx = i;
                                    var aRef = affList[i]?.Get()?.TryCast<InteropReference>();
                                    if (aRef == null) { aDone(); continue; }
                                    BindObjPropsWithContext(aRef, new List<string>(AffiliateEntryProps), 300, false, _cachedMgrRef, _cachedTeamRef, clubRef, (av, __) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(av.GetValueOrDefault("UniqueId")) ?? 0;
                                            string nm = FirstNonEmpty(TvToStrOrDyn(av.GetValueOrDefault("Name")), TvToStrOrDyn(av.GetValueOrDefault("ClubName")), TvToStrOrDyn(av.GetValueOrDefault("AffiliateClub")));
                                            string linkType = FirstNonEmpty(TvToStrOrDyn(av.GetValueOrDefault("AffiliateClubLinkStrings")), TvToStrOrDyn(av.GetValueOrDefault("LinkType")), TvToStrOrDyn(av.GetValueOrDefault("Type")));
                                            long fee = TvToMoneyLong(av.GetValueOrDefault("AnnualFee"));
                                            if (fee <= 0) fee = TvToMoneyLong(av.GetValueOrDefault("Fee"));
                                            bool canCancel = TvToBool(av.GetValueOrDefault("CanCancelAffiliateLink"));
                                            string rk = $"aff_{MiniJson.Num(idx)}_{MiniJson.Num(uid)}";
                                            CacheEntity(rk, aRef);

                                            if (!string.IsNullOrWhiteSpace(nm))
                                                arr[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"refKey\":{MiniJson.Esc(rk)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(nm)},\"linkType\":{MiniJson.Esc(linkType)},\"annualFee\":{MiniJson.Num(fee)},\"canCancel\":{(canCancel ? "true" : "false")}}}";
                                        }
                                        catch { }
                                        finally { aDone(); }
                                    });
                                }
                            }
                            else
                            {
                                branchDone();
                            }

                            // Branch 3: Board / Club Vision Objectives
                            if (objList != null && objList.Count > 0)
                            {
                                int oc = Math.Min(objList.Count, 20);
                                var arr = new string[oc];
                                int oRem = oc;
                                Action oDone = () =>
                                {
                                    if (Interlocked.Decrement(ref oRem) == 0)
                                    {
                                        for (int i = 0; i < oc; i++)
                                            if (!string.IsNullOrEmpty(arr[i])) objectiveJsons.Add(arr[i]);
                                        branchDone();
                                    }
                                };

                                for (int i = 0; i < oc; i++)
                                {
                                    int idx = i;
                                    var oRef = objList[i]?.Get()?.TryCast<InteropReference>();
                                    if (oRef == null) { oDone(); continue; }
                                    BindObjPropsWithContext(oRef, new List<string>(DynamicsHelper.BoardObjectiveProps), 300, false, _cachedMgrRef, _cachedTeamRef, clubRef, (ov, __) =>
                                    {
                                        try
                                        {
                                            string title = FirstNonEmpty(TvToStrOrDyn(ov.GetValueOrDefault("Title")), TvToStrOrDyn(ov.GetValueOrDefault("Description")), TvToStrOrDyn(ov.GetValueOrDefault("Name")));
                                            string imp = FirstNonEmpty(TvToStrOrDyn(ov.GetValueOrDefault("Importance")), TvToStrOrDyn(ov.GetValueOrDefault("Priority")));
                                            string st = FirstNonEmpty(TvToStrOrDyn(ov.GetValueOrDefault("Status")), TvToStrOrDyn(ov.GetValueOrDefault("Progress")));
                                            string rk = $"vis_{MiniJson.Num(idx)}";
                                            CacheEntity(rk, oRef);
                                            if (!string.IsNullOrWhiteSpace(title))
                                                arr[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"refKey\":{MiniJson.Esc(rk)},\"title\":{MiniJson.Esc(title)},\"importance\":{MiniJson.Esc(imp)},\"status\":{MiniJson.Esc(st)}}}";
                                        }
                                        catch { }
                                        finally { oDone(); }
                                    });
                                }
                            }
                            else
                            {
                                branchDone();
                            }
                        }
                        catch (Exception ex)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"budgetAdjustment\":null,\"boardObjectives\":[],\"affiliates\":[]}}");
                        }
                    });
                });
            });
        }

        // ==================== POST /api/finances/edit ====================
        private void HandleFinancesEdit(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateFinancesEditOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid finances edit 'op'\"}");
                return;
            }

            string clubRefKey = (dict.GetValueOrDefault("clubRefKey") ?? "").Trim();
            string itemRefKey = (dict.GetValueOrDefault("refKey") ?? "").Trim();
            int itemIndex = 0;
            if (dict.TryGetValue("index", out string idxStr) && int.TryParse((idxStr ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int pi) && pi >= 0)
                itemIndex = pi;

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }

                    try
                    {
                        if (op == "remove_board_objective")
                        {
                            DispatchCanonicalAction(ActionID.ClubRemoveBoardObjective, "club", clubRefKey, onDone);
                            return;
                        }
                        if (op == "remove_supporter_objective")
                        {
                            DispatchCanonicalAction(ActionID.ClubRemoveSupporterObjective, "club", clubRefKey, onDone);
                            return;
                        }
                        if (op == "regenerate_vision")
                        {
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxDebugCompRegenerateClubVision, clubRef, TypedValue.Null);
                            onDone("{\"ok\":true,\"op\":\"regenerate_vision\",\"event\":\"EventFmxDebugCompRegenerateClubVision\"}");
                            return;
                        }
                        if (op == "remove_vision_objective" || op == "add_vision_objective")
                        {
                            InteropReference target = clubRef;
                            if (!string.IsNullOrEmpty(itemRefKey) && _entityCache.TryGetValue(itemRefKey, out var objRef) && objRef != null)
                                target = objRef;
                            var ev = op == "add_vision_objective"
                                ? InteropEventIDs.EventFmxAddClubVisionObjective
                                : InteropEventIDs.EventFmxRemoveClubVisionObjective;
                            _interop.SendEvent((uint)ev, target, TypedValue.Create(itemIndex));
                            onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(ev.ToString())}}}");
                            return;
                        }
                        if (op == "cancel_affiliate")
                        {
                            InteropReference target = clubRef;
                            if (!string.IsNullOrEmpty(itemRefKey) && _entityCache.TryGetValue(itemRefKey, out var affRef) && affRef != null)
                                target = affRef;
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxAffiliateCancelLink, target, TypedValue.Create(itemIndex));
                            RunDelayed(120, () =>
                            {
                                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxAffiliateCancelLinkConfirm, target, TypedValue.Null); } catch { }
                                onDone("{\"ok\":true,\"op\":\"cancel_affiliate\",\"event\":\"EventFmxAffiliateCancelLinkConfirm\"}");
                            });
                            return;
                        }
                        if (op == "adjust_budget")
                        {
                            double rawSlider = 50.0;
                            if (dict.TryGetValue("sliderValue", out string sRaw))
                                double.TryParse((sRaw ?? "").Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out rawSlider);
                            int clampedPct = GameToolsHelper.ClampSliderPct(rawSlider);

                            var scope = new BindingScope();
                            BindObjPropsWithContextCore(
                                clubRef,
                                new List<string> { "ClubBudgetAdjustment" },
                                400,
                                true,
                                _cachedMgrRef,
                                _cachedTeamRef,
                                clubRef,
                                null,
                                scope,
                                SettleDebounceMs,
                                (cVals, _, __) =>
                                {
                                    var adjRef = cVals.GetValueOrDefault("ClubBudgetAdjustment")?.Get()?.TryCast<InteropReference>();
                                    if (adjRef == null)
                                    {
                                        scope.Dispose(_bindings);
                                        onDone("{\"ok\":false,\"error\":\"ClubBudgetAdjustment not available for this club\"}");
                                        return;
                                    }

                                    BindObjPropsWithContextCore(
                                        adjRef,
                                        new List<string> { "BudgetAdjustmentSliderValue", "BudgetAdjustmentCanEditBudgets" },
                                        350,
                                        true,
                                        _cachedMgrRef,
                                        _cachedTeamRef,
                                        clubRef,
                                        null,
                                        scope,
                                        SettleDebounceMs,
                                        (bVals, bKeys, ___) =>
                                        {
                                            try
                                            {
                                                if (bKeys != null && bKeys.TryGetValue("BudgetAdjustmentSliderValue", out var sk))
                                                {
                                                    var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                                                    var k = sk;
                                                    _bindings.Set(ref k, TypedValue.Create((double)clampedPct), writeFlags);
                                                }
                                                _interop.SendEvent((uint)InteropEventIDs.EventFmxBudgetAdjustmentAdjust, adjRef, TypedValue.Create(clampedPct));
                                                RunDelayed(120, () =>
                                                {
                                                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxBudgetAdjustmentConfirm, adjRef, TypedValue.Null); } catch { }
                                                    RunDelayed(120, () =>
                                                    {
                                                        scope.Dispose(_bindings);
                                                        onDone($"{{\"ok\":true,\"op\":\"adjust_budget\",\"sliderValue\":{MiniJson.Num(clampedPct)}}}");
                                                    });
                                                });
                                            }
                                            catch (Exception ex)
                                            {
                                                scope.Dispose(_bindings);
                                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                            }
                                        });
                                });
                            return;
                        }

                        // set_club_finances: write Balance / TransferBudget / WageBudget via live Club IGE Editor fields
                        bool hasBal = dict.TryGetValue("balance", out string balStr) && !string.IsNullOrWhiteSpace(balStr);
                        bool hasTb = dict.TryGetValue("transferBudget", out string tbStr) && !string.IsNullOrWhiteSpace(tbStr);
                        bool hasWb = dict.TryGetValue("wageBudget", out string wbStr) && !string.IsNullOrWhiteSpace(wbStr);
                        if (!hasBal && !hasTb && !hasWb)
                        {
                            onDone("{\"ok\":false,\"error\":\"Provide at least one of balance, transferBudget, wageBudget\"}");
                            return;
                        }

                        HandleLoadEntity("club", clubRefKey, "all", () => false, loadJson =>
                        {
                            try
                            {
                                if (string.IsNullOrEmpty(loadJson) || loadJson.IndexOf("\"error\":", StringComparison.OrdinalIgnoreCase) >= 0)
                                {
                                    onDone(string.IsNullOrEmpty(loadJson) ? "{\"ok\":false,\"error\":\"Failed to load Club Editor session\"}" : loadJson);
                                    return;
                                }

                                EntitySession clubSess = null;
                                lock (_sessionLock)
                                {
                                    for (var node = _sessionLru.First; node != null; node = node.Next)
                                    {
                                        if (node.Value != null && !node.Value.IsDisposed && node.Value.Category == EntityCategory.Club)
                                        {
                                            clubSess = node.Value;
                                            break;
                                        }
                                    }
                                }

                                if (clubSess == null || clubSess.SnapshotFields == null)
                                {
                                    onDone("{\"ok\":false,\"error\":\"Could not open Club Editor session for finance write\"}");
                                    return;
                                }

                                var edits = new List<(string id, string val)>();
                                foreach (var f in clubSess.SnapshotFields)
                                {
                                    if (f == null || f.IsReadOnly || f.IsTableCell) continue;
                                    string nm = (f.Name ?? "").Trim().ToLowerInvariant();
                                    string pt = (f.PathLabel ?? "").Trim().ToLowerInvariant();
                                    if (hasBal && (nm == "số dư" || nm == "số dư tổng" || nm == "overall balance" || nm == "balance")
                                        && !nm.Contains("remaining") && !nm.Contains("còn lại") && !pt.Contains("lương"))
                                    {
                                        edits.Add((f.Id, balStr.Trim()));
                                        hasBal = false;
                                    }
                                    else if (hasTb && (nm == "ngân sách chuyển nhượng" || nm == "transfer budget")
                                        && !nm.Contains("còn lại") && !nm.Contains("remaining") && !nm.Contains("%"))
                                    {
                                        edits.Add((f.Id, tbStr.Trim()));
                                        hasTb = false;
                                    }
                                    else if (hasWb && (nm == "ngân sách lương" || nm == "quỹ lương" || nm == "wage budget")
                                        && !nm.Contains("còn lại") && !nm.Contains("remaining"))
                                    {
                                        edits.Add((f.Id, wbStr.Trim()));
                                        hasWb = false;
                                    }
                                }

                                if (edits.Count == 0)
                                {
                                    onDone("{\"ok\":false,\"error\":\"Could not match writable Club Finance fields in Editor\"}");
                                    return;
                                }

                                var sbBatch = new StringBuilder(256);
                                sbBatch.Append("{\"edits\":[");
                                for (int i = 0; i < edits.Count; i++)
                                {
                                    if (i > 0) sbBatch.Append(',');
                                    sbBatch.Append($"{{\"id\":{MiniJson.Esc(edits[i].id)},\"value\":{MiniJson.Esc(edits[i].val)}}}");
                                }
                                sbBatch.Append("]}");
                                HandleBatchFields(sbBatch.ToString(), onDone);
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            });
        }

        // ==================== POST /api/training/action ====================
        private void HandleTrainingAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            if (!GameToolsHelper.TryValidateTrainingActionOp(dict.GetValueOrDefault("op"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid training 'op'\"}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                var teamRef = _cachedTeamRef;
                if (teamRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"No active managed team found\"}");
                    return;
                }

                try
                {
                    if (op == "recommended_intensity")
                    {
                        DispatchCanonicalAction(ActionID.TeamSetRecommendedTrainingIntensity, "team", "", onDone);
                        return;
                    }

                    InteropEventIDs evId;
                    switch (op)
                    {
                        case "copy_week": evId = InteropEventIDs.EventFmxCopyTrainingWeek; break;
                        case "paste_week": evId = InteropEventIDs.EventFmxPasteTrainingWeek; break;
                        case "reset_week": evId = InteropEventIDs.EventFmxResetTrainingWeek; break;
                        case "set_all_available": evId = InteropEventIDs.EventFmxSetAllAvailable; break;
                        case "set_all_unavailable": evId = InteropEventIDs.EventFmxSetAllUnavailable; break;
                        default: evId = InteropEventIDs.EventFmxAutoSelectTrainingFocus; break;
                    }

                    _interop.SendEvent((uint)evId, teamRef, TypedValue.Null);
                    Plugin.WriteLog($"Training action dispatched: {op} ({evId})");
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(evId.ToString())}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== POST /api/squad/number ====================
        private void HandleSetSquadNumber(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string personRefKey = (dict.GetValueOrDefault("personRefKey") ?? dict.GetValueOrDefault("refKey") ?? "").Trim();
            string numStr = (dict.GetValueOrDefault("squadNumber") ?? dict.GetValueOrDefault("number") ?? "").Trim();
            if (string.IsNullOrEmpty(personRefKey))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'personRefKey'\"}");
                return;
            }
            if (!int.TryParse(numStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int squadNum) || squadNum < 1 || squadNum > 99)
            {
                onDone("{\"ok\":false,\"error\":\"squadNumber must be an integer between 1 and 99\"}");
                return;
            }

            HandleLoadEntity("", personRefKey, "details", () => false, loadJson =>
            {
                try
                {
                    if (string.IsNullOrEmpty(loadJson) || loadJson.IndexOf("\"error\":", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        onDone(string.IsNullOrEmpty(loadJson) ? "{\"ok\":false,\"error\":\"Failed to load Player Editor session\"}" : loadJson);
                        return;
                    }

                    long? loadedUid = null;
                    int uidPos = loadJson.IndexOf("\"uid\":", StringComparison.Ordinal);
                    if (uidPos >= 0)
                    {
                        int start = uidPos + 6;
                        int end = start;
                        while (end < loadJson.Length && (char.IsDigit(loadJson[end]) || loadJson[end] == '-')) end++;
                        if (end > start && long.TryParse(loadJson.Substring(start, end - start), NumberStyles.Integer, CultureInfo.InvariantCulture, out long u))
                            loadedUid = u;
                    }

                    EntitySession pSess = null;
                    lock (_sessionLock)
                    {
                        for (var node = _sessionLru.First; node != null; node = node.Next)
                        {
                            if (node.Value != null && !node.Value.IsDisposed && node.Value.Category == EntityCategory.Person)
                            {
                                if (!loadedUid.HasValue || loadedUid.Value <= 0 || node.Value.Uid == loadedUid.Value)
                                {
                                    pSess = node.Value;
                                    break;
                                }
                            }
                        }
                    }

                    FieldRecord numField = null;
                    if (pSess?.SnapshotFields != null)
                    {
                        foreach (var f in pSess.SnapshotFields)
                        {
                            if (f == null || f.IsReadOnly || f.IsTableCell) continue;
                            string nm = (f.Name ?? "").Trim().ToLowerInvariant();
                            if (nm == "số áo" || nm == "số áo đội hình" || nm == "squad number" || nm == "shirt number" || nm == "preferred squad number")
                            {
                                numField = f;
                                break;
                            }
                        }
                    }

                    if (numField == null)
                    {
                        onDone("{\"ok\":false,\"error\":\"Squad Number field not writable for this player right now (enable 'Đổi số áo mọi lúc' in Thao tác nhanh first)\"}");
                        return;
                    }

                    string req = $"{{\"id\":{MiniJson.Esc(numField.Id)},\"value\":{MiniJson.Esc(MiniJson.Num(squadNum))}}}";
                    HandleSetField(req, onDone);
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== POST /api/youth/boost (Golden Generation 1-Click RAM Booster) ====================
        private void HandleYouthBoost(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!string.IsNullOrWhiteSpace(body))
                MiniJson.TryParseFlatObject(body, out dict, out _);

            string clubRefKey = (dict.GetValueOrDefault("clubRefKey") ?? "").Trim();
            int targetPa = GameToolsHelper.ClampYouthPa(
                int.TryParse(dict.GetValueOrDefault("targetPa"), NumberStyles.Integer, CultureInfo.InvariantCulture, out int pa) ? pa : 185);
            int minDet = int.TryParse(dict.GetValueOrDefault("minDetermination"), NumberStyles.Integer, CultureInfo.InvariantCulture, out int md) ? Math.Clamp(md, 1, 20) : 17;
            int minProf = int.TryParse(dict.GetValueOrDefault("minProfessionalism"), NumberStyles.Integer, CultureInfo.InvariantCulture, out int mp) ? Math.Clamp(mp, 1, 20) : 17;
            int minCons = int.TryParse(dict.GetValueOrDefault("minConsistency"), NumberStyles.Integer, CultureInfo.InvariantCulture, out int mc) ? Math.Clamp(mc, 1, 20) : 15;
            int maxAge = int.TryParse(dict.GetValueOrDefault("maxAge"), NumberStyles.Integer, CultureInfo.InvariantCulture, out int ma) ? Math.Clamp(ma, 15, 23) : 19;

            EnsureRamEngineReady();
            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }

                    BindObjPropsWithContext(clubRef, new List<string> { "Teams", "MainTeam" }, 450, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                    {
                        var teamRefs = new List<InteropReference>();
                        var teamsTv = TryGetTypedList(cVals.GetValueOrDefault("Teams"));
                        if (teamsTv != null)
                        {
                            for (int i = 0; i < teamsTv.Count; i++)
                            {
                                var tr = teamsTv[i]?.Get()?.TryCast<InteropReference>();
                                if (tr != null) teamRefs.Add(tr);
                            }
                        }
                        if (teamRefs.Count == 0)
                        {
                            var mt = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>() ?? _cachedTeamRef;
                            if (mt != null) teamRefs.Add(mt);
                        }
                        if (teamRefs.Count == 0)
                        {
                            onDone("{\"ok\":false,\"error\":\"No teams found for club\"}");
                            return;
                        }

                        // Collect players from youth/reserve teams (or all teams filtered by maxAge)
                        var allPlayerRefs = new List<InteropReference>();
                        var seenPids = new HashSet<string>(StringComparer.Ordinal);
                        int tRem = teamRefs.Count;
                        object listLock = new object();

                        Action finishTeams = () =>
                        {
                            if (Interlocked.Decrement(ref tRem) != 0) return;
                            if (allPlayerRefs.Count == 0)
                            {
                                onDone("{\"ok\":false,\"error\":\"No youth players found to boost\",\"boostedPlayers\":0}");
                                return;
                            }

                            int pCount = Math.Min(allPlayerRefs.Count, 80);
                            var candidates = new List<(long uid, int dbIdx, string name, int age)>();
                            int pRem = pCount;

                            Action finishInspect = () =>
                            {
                                if (Interlocked.Decrement(ref pRem) != 0) return;
                                if (candidates.Count == 0)
                                {
                                    onDone($"{{\"ok\":true,\"boostedPlayers\":0,\"applied\":0,\"message\":{MiniJson.Esc($"Không có cầu thủ ≤ {maxAge} tuổi nào trong đội")}}}");
                                    return;
                                }

                                var batchItems = new List<RamDirectBatchRequestItem>(candidates.Count * 6);
                                for (int ci = 0; ci < candidates.Count; ci++)
                                {
                                    var c = candidates[ci];
                                    string baseKey = $"yb_{c.uid}";
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_pa", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "PlayerAttributeSections", Path = "attributes", Name = "player_pa", Mode = "enforce_min", Value = MiniJson.Num(targetPa) });
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_det", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "PlayerAttributeSections", Path = "attributes", Name = "determination", Mode = "enforce_min", Value = MiniJson.Num(minDet) });
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_prof", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "Sections", Path = "details", Name = "professionalism", Mode = "enforce_min", Value = MiniJson.Num(minProf) });
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_amb", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "Sections", Path = "details", Name = "ambition", Mode = "enforce_min", Value = MiniJson.Num(16) });
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_cons", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "PlayerAttributeSections", Path = "attributes", Name = "consistency", Mode = "enforce_min", Value = MiniJson.Num(minCons) });
                                    batchItems.Add(new RamDirectBatchRequestItem { Key = baseKey + "_imp", Uid = c.uid, DbIndex = c.dbIdx, SectionGroup = "PlayerAttributeSections", Path = "attributes", Name = "important matches", Mode = "enforce_min", Value = MiniJson.Num(minCons) });
                                }

                                EnqueueSerializedWrite(releaseWrite =>
                                {
                                    try
                                    {
                                        var summary = _ramEngine.ExecuteDirectBatch(batchItems);
                                        int boostedCount = summary.WrittenUids?.Count ?? 0;
                                        Plugin.WriteLog($"YouthBoost (Golden Generation): candidates={candidates.Count}, boostedPlayers={boostedCount}, appliedFields={summary.Applied}");
                                        onDone($"{{\"ok\":{(summary.Ok ? "true" : "false")},\"candidates\":{MiniJson.Num(candidates.Count)},\"boostedPlayers\":{MiniJson.Num(boostedCount)},\"applied\":{MiniJson.Num(summary.Applied)},\"targetPa\":{MiniJson.Num(targetPa)},\"maxAge\":{MiniJson.Num(maxAge)}}}");
                                    }
                                    catch (Exception ex)
                                    {
                                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                    }
                                    finally
                                    {
                                        releaseWrite();
                                    }
                                });
                            };

                            for (int pi = 0; pi < pCount; pi++)
                            {
                                var pRef = allPlayerRefs[pi];
                                BindObjPropsWithContext(pRef, new List<string> { "UniqueId", "Name", "Age", "IsPlayer" }, 350, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pv, __) =>
                                {
                                    try
                                    {
                                        long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                        long age = TvToLong(pv.GetValueOrDefault("Age")) ?? 99;
                                        string name = TvToStrOrDyn(pv.GetValueOrDefault("Name"));
                                        int dbIdx = ExtractCategoryDbIndex(pRef, EntityCategory.Person);
                                        if (uid > 0 && age > 0 && age <= maxAge)
                                        {
                                            lock (listLock)
                                            {
                                                candidates.Add((uid, dbIdx, name, (int)age));
                                            }
                                        }
                                    }
                                    catch { }
                                    finally { finishInspect(); }
                                });
                            }
                        };

                        for (int ti = 0; ti < teamRefs.Count; ti++)
                        {
                            var tr = teamRefs[ti];
                            BindObjPropsWithContext(tr, new List<string> { "Players" }, 400, false, _cachedMgrRef, tr, clubRef, (tv, __) =>
                            {
                                try
                                {
                                    var pl = TryGetTypedList(tv.GetValueOrDefault("Players"));
                                    if (pl != null)
                                    {
                                        lock (listLock)
                                        {
                                            for (int j = 0; j < pl.Count; j++)
                                            {
                                                var pr = pl[j]?.Get()?.TryCast<InteropReference>();
                                                if (pr == null) continue;
                                                string pid = SafePersistentId(pr);
                                                if (string.IsNullOrEmpty(pid) || seenPids.Add(pid))
                                                    allPlayerRefs.Add(pr);
                                            }
                                        }
                                    }
                                }
                                catch { }
                                finally { finishTeams(); }
                            });
                        }
                    });
                });
            });
        }

        private void SetDynPropIfValid(DynamicReference dyn, string propName, TypedValue val)
        {
            if (dyn == null || string.IsNullOrEmpty(propName)) return;
            try
            {
                uint pid = GetCachedPropertyId(propName);
                if (pid != 0) dyn[pid] = val;
            }
            catch { }
        }
    }
}
