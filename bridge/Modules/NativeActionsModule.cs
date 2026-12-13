using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class NativeActionsHelper
    {
        public static bool TryValidateTransferOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                // Canonical ActionIDs on Player
                case "immediate_transfer":
                case "auto_extend_contract":
                case "set_playing_time":
                case "set_transfer_status":
                case "remove_transfer_list":
                case "remove_loan_list":
                case "set_for_release":
                case "release_on_free":
                case "terminate_contract":
                case "set_dof_renewal":
                case "move_club_squad":
                case "move_to_affiliate":
                case "move_to_child_affiliate":
                case "available_reserves":
                case "offer_trial":
                case "loan_one_match":
                case "make_buyback_offer":
                case "allow_leave":
                case "recall_holiday":
                case "discipline_player":
                case "persuade_agent":
                case "ask_agent_renewal":
                case "ask_agent_offer_clubs":
                case "ask_intermediary":
                case "ask_agent_interest":
                // Active transfer/contract session InteropEvents
                case "event_immediate_transfer":
                case "withdraw_transfer_offer":
                case "remove_loan_to_buy_fees":
                case "remove_exchange_players":
                case "withdraw_contract_neg":
                case "dof_negotiate_contract":
                case "event_set_for_release":
                case "delay_one_week":
                case "delay_end_current_season":
                case "delay_end_new_season":
                case "discard_all_agent_offers":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateInteractionOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                // Player Praise / Warn / Talks (single or bulk squad)
                case "praise_performance":
                case "praise_training":
                case "praise_loan":
                case "praise_conduct":
                case "praise_international":
                case "warn_performance":
                case "warn_training":
                case "warn_loan":
                case "warn_conduct":
                case "warn_remove_captaincy":
                case "talk_unhappy_teammate":
                case "rest_player":
                case "talk_injury":
                // Team / Club / Board Canonical Actions
                case "team_meeting":
                case "select_captain":
                case "select_vice_captain":
                case "board_request":
                case "request_increase_budgets":
                case "request_affiliate":
                case "request_senior_affiliate":
                case "request_manager_contract":
                // Leadership / Press / Bonuses / Code of Conduct / Responsibilities / Coaching Auto-Assign Events
                case "quick_pick_captain":
                case "quick_pick_penalty":
                case "press_send_assistant":
                case "press_no_comment":
                case "press_storm_out":
                case "press_early_exit":
                case "propose_affiliate":
                case "cancel_affiliate_proposal":
                case "bonus_league_high":
                case "bonus_league_normal":
                case "bonus_league_low":
                case "bonus_cup_high":
                case "bonus_cup_normal":
                case "bonus_cup_low":
                case "bonus_continental_high":
                case "bonus_continental_normal":
                case "bonus_continental_low":
                case "code_of_conduct_inc":
                case "code_of_conduct_dec":
                case "resp_take_control":
                case "resp_delegate_recommended":
                case "auto_assign_coaches":
                case "auto_assign_individual_training":
                case "take_control_general_training":
                case "take_control_player_training":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateScoutingOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                // Instant Debug Scout (single or batch)
                case "debug_scout_player":
                // Canonical Scouting / Recruitment / Planner / National Team Actions
                case "create_recruitment_focus":
                case "edit_scouting_range":
                case "quick_scout_club":
                case "quick_scout_nation":
                case "squad_planner_add_club":
                case "squad_planner_add_nation":
                case "call_up_national":
                case "add_nation_shortlist":
                case "remove_nation_shortlist":
                case "offer_staff_national_job":
                case "set_intl_instructions":
                case "national_training_intensity":
                case "commit_to_nation":
                case "move_other_national_team":
                // Scouting / DoF / Planner / Training Schedule Events
                case "prioritise_scout_player":
                case "cancel_scout_player":
                case "prioritise_scout_team":
                case "cancel_scout_team":
                case "scouting_acknowledge":
                case "scouting_discard":
                case "create_recommended_focus":
                case "dof_create_group":
                case "dof_delete_group":
                case "dof_rename_group":
                case "dof_add_target":
                case "dof_remove_target":
                case "squad_planner_ask_assistant":
                case "squad_planner_copy":
                case "squad_planner_import":
                case "training_set_intensity":
                case "training_clear_schedule":
                case "training_confirm_schedule":
                case "training_create_custom":
                case "training_save_custom":
                case "training_delete_custom":
                case "training_bulk_intensity":
                case "training_bulk_focus":
                case "training_bulk_position":
                case "training_bulk_oop":
                case "training_set_availability":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static bool TryValidateWorldOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                // Canonical World Actions
                case "go_on_holiday":
                case "propose_friendly":
                case "keep_retired_data":
                case "export_team":
                // World / Save / Inbox / Advice Events
                case "mark_all_messages_read":
                case "mark_all_messages_unread":
                case "continue_game":
                case "force_continue_all":
                case "break_processing":
                case "confirm_arrange_friendly":
                case "cancel_friendly":
                case "confirm_detail_levels":
                case "set_match_rules":
                case "reset_iae_consumables":
                case "trigger_pivotal_moment":
                case "change_language":
                case "import_shortlist":
                case "confirm_save_game":
                case "apply_all_advice":
                case "acknowledge_all_advice":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static List<string> ParseStringListRaw(string raw)
        {
            var result = new List<string>();
            if (string.IsNullOrWhiteSpace(raw)) return result;
            string s = raw.Trim();
            if (s.StartsWith("[") && s.EndsWith("]"))
                s = s.Substring(1, s.Length - 2);
            string[] parts = s.Split(new[] { ',', ';', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                string item = parts[i].Trim().Trim('"').Trim('\'');
                if (!string.IsNullOrEmpty(item) && !result.Contains(item))
                    result.Add(item);
            }
            return result;
        }
    }

    internal sealed partial class BridgeController
    {
        private void DispatchCanonicalActionBatch(ActionID actionId, List<string> refKeys, Action<string> onDone)
        {
            if (refKeys == null || refKeys.Count == 0)
            {
                onDone($"{{\"ok\":false,\"error\":\"No target players provided for {actionId}\",\"dispatched\":0,\"total\":0}}");
                return;
            }

            int total = Math.Min(refKeys.Count, 60);
            int idx = 0;
            int dispatched = 0;
            int failed = 0;
            string firstError = null;
            string firstCode = null;

            Action step = null;
            step = () =>
            {
                if (idx >= total)
                {
                    string errPart = firstError == null ? "" : $",\"code\":{MiniJson.Esc(firstCode ?? "")},\"error\":{MiniJson.Esc(firstError)}";
                    onDone($"{{\"ok\":{(dispatched > 0 ? "true" : "false")},\"action\":{MiniJson.Esc(actionId.ToString())},\"dispatched\":{MiniJson.Num(dispatched)},\"failed\":{MiniJson.Num(failed)},\"total\":{MiniJson.Num(total)}{errPart}}}");
                    return;
                }

                string rk = refKeys[idx++];
                DispatchCanonicalAction(actionId, "person", rk, respJson =>
                {
                    if (!string.IsNullOrEmpty(respJson) && respJson.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0)
                        dispatched++;
                    else
                    {
                        failed++;
                        if (firstError == null)
                        {
                            var parsed = MiniJson.ParseFlatObject(respJson ?? "");
                            firstError = parsed.GetValueOrDefault("error") ?? "";
                            firstCode = parsed.GetValueOrDefault("code") ?? "";
                            // A conversation action can't run for anyone; stop early.
                            if (firstCode == "action_conversation") idx = total;
                        }
                    }
                    RunDelayed(20, step);
                });
            };
            step();
        }

        private void ResolveSquadRefKeysThen(string teamRefKey, Action<List<string>, string> onDone)
        {
            EnsureContextRefsThen(() =>
            {
                ResolveEntity("team", teamRefKey ?? "", (teamRef, rErr) =>
                {
                    var targetTeam = teamRef ?? _cachedTeamRef;
                    if (targetTeam == null)
                    {
                        onDone(new List<string>(), rErr ?? "No active team found");
                        return;
                    }

                    BindObjPropsWithContext(targetTeam, new List<string> { "Players" }, 450, false, _cachedMgrRef, targetTeam, _cachedClubRef, (vals, _) =>
                    {
                        var keys = new List<string>();
                        var seen = new HashSet<string>(StringComparer.Ordinal);
                        var pl = TryGetTypedList(vals.GetValueOrDefault("Players"));
                        if (pl != null)
                        {
                            for (int i = 0; i < pl.Count; i++)
                            {
                                var pr = pl[i]?.Get()?.TryCast<InteropReference>();
                                if (pr == null) continue;
                                int dbIdx = ExtractCategoryDbIndex(pr, EntityCategory.Person);
                                string rk = RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, dbIdx, $"sq_{i}");
                                CacheEntity(rk, pr);
                                if (!string.IsNullOrEmpty(rk) && seen.Add(rk))
                                    keys.Add(rk);
                            }
                        }
                        onDone(keys, keys.Count == 0 ? "No squad players found" : null);
                    });
                });
            });
        }

        private void SendTypedInteropEvent(InteropEventIDs evId, InteropReference target, TypedValue payload, string opName, Action<string> onDone)
        {
            try
            {
                if (target == null)
                {
                    onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(opName)},\"error\":\"Target reference unavailable for {evId}\"}}");
                    return;
                }
                _interop.SendEvent((uint)evId, target, payload);
                Plugin.WriteLog($"NativeAction [{opName}] -> InteropEvent {evId} on {SafePersistentId(target)}");
                onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(opName)},\"event\":{MiniJson.Esc(evId.ToString())},\"target\":{MiniJson.Esc(SafePersistentId(target))}}}");
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(opName)},\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        private void ResolveSubRefAndSendEvent(
            InteropReference baseRef,
            string[] subPropCandidates,
            InteropEventIDs evId,
            TypedValue payload,
            string opName,
            Action<string> onDone,
            bool alsoProbeGameRef = false)
        {
            if (subPropCandidates == null || subPropCandidates.Length == 0 || baseRef == null)
            {
                SendTypedInteropEvent(evId, baseRef, payload, opName, onDone);
                return;
            }

            var propList = new List<string>(subPropCandidates);
            BindObjPropsWithContext(baseRef, propList, 350, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
            {
                InteropReference found = null;
                if (vals != null)
                {
                    for (int i = 0; i < subPropCandidates.Length; i++)
                    {
                        var r = vals.GetValueOrDefault(subPropCandidates[i])?.Get()?.TryCast<InteropReference>();
                        if (r != null) { found = r; break; }
                    }
                }

                if (found != null)
                {
                    SendTypedInteropEvent(evId, found, payload, opName, onDone);
                    return;
                }

                if (alsoProbeGameRef)
                {
                    InteropReference gameRef = null;
                    try { gameRef = GameReference.Instance; } catch { }
                    if (gameRef != null && !ReferenceEquals(gameRef, baseRef))
                    {
                        BindObjPropsWithContext(gameRef, propList, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (gVals, __) =>
                        {
                            InteropReference gFound = null;
                            if (gVals != null)
                            {
                                for (int i = 0; i < subPropCandidates.Length; i++)
                                {
                                    var r = gVals.GetValueOrDefault(subPropCandidates[i])?.Get()?.TryCast<InteropReference>();
                                    if (r != null) { gFound = r; break; }
                                }
                            }
                            SendTypedInteropEvent(evId, gFound ?? baseRef, payload, opName, onDone);
                        });
                        return;
                    }
                }

                SendTypedInteropEvent(evId, baseRef, payload, opName, onDone);
            });
        }

        // ==================== A.2: POST /api/transfers/action ====================
        private void HandleTransferAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = MiniJson.ParseFlatObject(body);
            if (!NativeActionsHelper.TryValidateTransferOp(GetDictVal(dict, "op", "action"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Unknown transfer action op\"}");
                return;
            }

            string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
            string clubRefKey = GetDictVal(dict, "clubRefKey").Trim();

            // Canonical ActionIDs on Player
            ActionID? canonicalAct = null;
            switch (op)
            {
                case "immediate_transfer": canonicalAct = ActionID.PersonImmediateTransfer; break;
                case "auto_extend_contract": canonicalAct = ActionID.PersonTriggerAutoExtendContractClause; break;
                case "set_playing_time": canonicalAct = ActionID.PersonSetPlayersPlayingTime; break;
                case "set_transfer_status": canonicalAct = ActionID.PersonSetPlayersTransferStatus; break;
                case "remove_transfer_list": canonicalAct = ActionID.PersonRemovePlayersFromTransferList; break;
                case "remove_loan_list": canonicalAct = ActionID.PersonRemovePlayersFromLoanList; break;
                case "set_for_release": canonicalAct = ActionID.SetForReleasePlayer; break;
                case "release_on_free":
                case "terminate_contract": canonicalAct = ActionID.PersonTerminateContract; break;
                case "set_dof_renewal": canonicalAct = ActionID.SetForDofContractRenewalPlayer; break;
                case "move_club_squad": canonicalAct = ActionID.PersonChangePlayersClubSquad; break;
                case "move_to_affiliate": canonicalAct = ActionID.PersonMovePlayersToAffiliates; break;
                case "move_to_child_affiliate": canonicalAct = ActionID.PersonMoveToChildTeamAffiliate; break;
                case "available_reserves": canonicalAct = ActionID.PersonMakePlayersAvailableForReserves; break;
                case "offer_trial": canonicalAct = ActionID.PersonOfferTrialToPlayer; break;
                case "loan_one_match": canonicalAct = ActionID.PersonLoanForOneMatch; break;
                case "make_buyback_offer": canonicalAct = ActionID.MakeBuyBackOffer; break;
                case "allow_leave": canonicalAct = ActionID.PersonAllowAbsenceOfLeave; break;
                case "recall_holiday": canonicalAct = ActionID.PersonRecallPlayerFromHoliday; break;
                case "discipline_player": canonicalAct = ActionID.PersonDisciplinePlayer; break;
                case "persuade_agent": canonicalAct = ActionID.PersuadePlayerAgentToDisregardFailedContractNegotiations; break;
                case "ask_agent_renewal": canonicalAct = ActionID.PersonAskAgentAboutClientContractRenewal; break;
                case "ask_agent_offer_clubs": canonicalAct = ActionID.PersonAskAgentToOfferClientToClubs; break;
                case "ask_intermediary": canonicalAct = ActionID.PersonAskIntermediariesToOfferPlayerToClubs; break;
                case "ask_agent_interest": canonicalAct = ActionID.AskPlayerAgentAboutGenerateMarketInterest; break;
            }

            if (canonicalAct.HasValue)
            {
                var refKeys = NativeActionsHelper.ParseStringListRaw(GetDictVal(dict, "refKeys"));
                if (refKeys.Count > 1)
                {
                    DispatchCanonicalActionBatch(canonicalAct.Value, refKeys, onDone);
                    return;
                }
                string singleRk = !string.IsNullOrEmpty(refKey) ? refKey : (refKeys.Count == 1 ? refKeys[0] : "");
                if (string.IsNullOrEmpty(singleRk))
                {
                    onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":\"Missing player refKey\"}}");
                    return;
                }
                DispatchCanonicalAction(canonicalAct.Value, "person", singleRk, onDone);
                return;
            }

            // InteropEvents for active transfer / contract sessions (resolved against exact UI handler sub-references!)
            InteropEventIDs evId;
            string[] subProps = null;
            bool probeGame = false;
            switch (op)
            {
                case "event_immediate_transfer": evId = InteropEventIDs.EventFmxRequestImmediateTransfer; probeGame = true; break;
                case "withdraw_transfer_offer": evId = InteropEventIDs.EventFmxTransferOfferWithdraw; subProps = new[] { "TransferRoom" }; probeGame = true; break;
                case "remove_loan_to_buy_fees": evId = InteropEventIDs.EventFmxTransferOfferRemoveAllLoanToBuyFees; subProps = new[] { "TransferRoom" }; probeGame = true; break;
                case "remove_exchange_players": evId = InteropEventIDs.EventFmxTransferOfferRemoveAllExchangePlayers; subProps = new[] { "TransferRoom" }; probeGame = true; break;
                case "withdraw_contract_neg": evId = InteropEventIDs.EventFmxWithdrawContractNegotiationProcess; subProps = new[] { "ContractEditSession" }; probeGame = true; break;
                case "dof_negotiate_contract": evId = InteropEventIDs.EventFmxSetDofToNegotiateContract; subProps = new[] { "ContractExpiresSoon" }; probeGame = true; break;
                case "event_set_for_release": evId = InteropEventIDs.EventFmxSetForRelease; subProps = new[] { "ContractExpiresSoon" }; probeGame = true; break;
                case "delay_one_week": evId = InteropEventIDs.EventFmxDelayForOneWeek; subProps = new[] { "ContractEditSession" }; probeGame = true; break;
                case "delay_end_current_season": evId = InteropEventIDs.EventFmxDelayEndOfCurrentClubSeason; subProps = new[] { "ContractEditSession" }; probeGame = true; break;
                case "delay_end_new_season": evId = InteropEventIDs.EventFmxDelayEndOfNewClubSeason; subProps = new[] { "ContractEditSession" }; probeGame = true; break;
                case "discard_all_agent_offers": evId = InteropEventIDs.EventFmxDiscardAllPlayersFromAgentsOfferedList; subProps = new[] { "TransferRoom" }; probeGame = true; break;
                default:
                    onDone("{\"ok\":false,\"error\":\"Unsupported transfer event op\"}");
                    return;
            }

            EnsureContextRefsThen(() =>
            {
                if (!string.IsNullOrEmpty(refKey))
                {
                    ResolveEntity("person", refKey, (pRef, _) =>
                    {
                        var target = pRef ?? _cachedClubRef ?? _cachedTeamRef ?? _cachedMgrRef ?? GameReference.Instance;
                        ResolveSubRefAndSendEvent(target, subProps, evId, TypedValue.Null, op, onDone, probeGame);
                    });
                }
                else if (!string.IsNullOrEmpty(clubRefKey))
                {
                    ResolveEntity("club", clubRefKey, (cRef, _) =>
                    {
                        var target = cRef ?? _cachedClubRef ?? _cachedTeamRef ?? GameReference.Instance;
                        ResolveSubRefAndSendEvent(target, subProps, evId, TypedValue.Null, op, onDone, probeGame);
                    });
                }
                else
                {
                    var target = _cachedClubRef ?? _cachedTeamRef ?? _cachedMgrRef ?? GameReference.Instance;
                    ResolveSubRefAndSendEvent(target, subProps, evId, TypedValue.Null, op, onDone, probeGame);
                }
            });
        }

        // ==================== A.3: POST /api/interactions/action ====================
        private void HandleInteractionAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = MiniJson.ParseFlatObject(body);
            if (!NativeActionsHelper.TryValidateInteractionOp(GetDictVal(dict, "op", "action"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Unknown interaction action op\"}");
                return;
            }

            string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
            string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();
            string clubRefKey = GetDictVal(dict, "clubRefKey").Trim();
            string scope = GetDictVal(dict, "scope").Trim().ToLowerInvariant();
            string valStr = GetDictVal(dict, "value", "groupIndex").Trim();

            // 1. Player-targeted Praise / Warn / Talks (single OR bulk refKeys OR scope=="squad"!)
            ActionID? playerAct = null;
            switch (op)
            {
                case "praise_performance": playerAct = ActionID.PraisePlayerPerformance; break;
                case "praise_training": playerAct = ActionID.PraisePlayerTrainingDevelopment; break;
                case "praise_loan": playerAct = ActionID.PraisePlayerLoanSpell; break;
                case "praise_conduct": playerAct = ActionID.PraisePlayerConduct; break;
                case "praise_international": playerAct = ActionID.PraisePlayerInternational; break;
                case "warn_performance": playerAct = ActionID.WarnPlayerPerformance; break;
                case "warn_training": playerAct = ActionID.WarnPlayerTrainingDevelopment; break;
                case "warn_loan": playerAct = ActionID.WarnPlayerLoanSpell; break;
                case "warn_conduct": playerAct = ActionID.WarnPlayerConduct; break;
                case "warn_remove_captaincy": playerAct = ActionID.WarnPlayerRemoveCaptaincy; break;
                case "talk_unhappy_teammate": playerAct = ActionID.TalkToUnhappyTeammate; break;
                case "rest_player": playerAct = ActionID.RestPlayerConversation; break;
                case "talk_injury": playerAct = ActionID.TalkToPlayerAboutInjury; break;
            }

            if (playerAct.HasValue)
            {
                var refKeys = NativeActionsHelper.ParseStringListRaw(GetDictVal(dict, "refKeys"));
                if (scope == "squad" && refKeys.Count == 0 && string.IsNullOrEmpty(refKey))
                {
                    ResolveSquadRefKeysThen(teamRefKey, (squadKeys, sErr) =>
                    {
                        if (squadKeys.Count == 0)
                        {
                            onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":{MiniJson.Esc(sErr ?? "No squad players found")}}}");
                            return;
                        }
                        DispatchCanonicalActionBatch(playerAct.Value, squadKeys, onDone);
                    });
                    return;
                }
                if (refKeys.Count > 1)
                {
                    DispatchCanonicalActionBatch(playerAct.Value, refKeys, onDone);
                    return;
                }
                string singleRk = !string.IsNullOrEmpty(refKey) ? refKey : (refKeys.Count == 1 ? refKeys[0] : "");
                if (string.IsNullOrEmpty(singleRk))
                {
                    onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":\"Missing player refKey (or set scope='squad')\"}}");
                    return;
                }
                DispatchCanonicalAction(playerAct.Value, "person", singleRk, onDone);
                return;
            }

            // 2. Team / Club / Board Canonical Actions
            switch (op)
            {
                case "team_meeting":
                    DispatchCanonicalAction(ActionID.TeamHoldTeamMeeting, "team", teamRefKey, onDone);
                    return;
                case "select_captain":
                    DispatchCanonicalAction(ActionID.TeamSelectCaptain, "team", !string.IsNullOrEmpty(refKey) ? refKey : teamRefKey, onDone);
                    return;
                case "select_vice_captain":
                    DispatchCanonicalAction(ActionID.TeamSelectViceCaptain, "team", !string.IsNullOrEmpty(refKey) ? refKey : teamRefKey, onDone);
                    return;
                case "board_request":
                    DispatchCanonicalAction(ActionID.MakeBoardRequest, "club", clubRefKey, onDone);
                    return;
                case "request_increase_budgets":
                    DispatchCanonicalAction(ActionID.ClubRequestIncreaseBudgets, "club", clubRefKey, onDone);
                    return;
                case "request_affiliate":
                    DispatchCanonicalAction(ActionID.ClubRequestAffiliateLink, "club", clubRefKey, onDone);
                    return;
                case "request_senior_affiliate":
                    DispatchCanonicalAction(ActionID.ClubRequestSeniorAffiliateLink, "club", clubRefKey, onDone);
                    return;
                case "request_manager_contract":
                    DispatchCanonicalAction(ActionID.ClubRequestManagerNewContract, "club", clubRefKey, onDone);
                    return;
            }

            // 3. InteropEvents (resolved against exact FM27 UI handler sub-references!)
            InteropEventIDs evId;
            string targetKind = "team";
            string[] subProps = null;
            bool probeGame = false;
            switch (op)
            {
                case "quick_pick_captain": evId = InteropEventIDs.EventFmxCaptainQuickPick; targetKind = "team"; subProps = new[] { "SetPieces", "SetPiece" }; break;
                case "quick_pick_penalty": evId = InteropEventIDs.EventFmxPenaltyTakerQuickPick; targetKind = "team"; subProps = new[] { "SetPieces", "SetPiece" }; break;
                case "press_send_assistant": evId = InteropEventIDs.EventFmxPressConferenceSendAssistant; targetKind = "manager"; subProps = new[] { "PressConferenceEditSession" }; probeGame = true; break;
                case "press_no_comment": evId = InteropEventIDs.EventFmxPressConferenceNoComment; targetKind = "manager"; subProps = new[] { "PressConferenceEditSession" }; probeGame = true; break;
                case "press_storm_out": evId = InteropEventIDs.EventFmxPressConferenceStormOut; targetKind = "manager"; subProps = new[] { "PressConferenceEditSession" }; probeGame = true; break;
                case "press_early_exit": evId = InteropEventIDs.EventFmxPressConferenceEarlyExit; targetKind = "manager"; subProps = new[] { "PressConferenceEditSession" }; probeGame = true; break;
                case "propose_affiliate": evId = InteropEventIDs.EventFmxProposeAffiliateLink; targetKind = "club"; subProps = new[] { "AffiliateEditSession" }; probeGame = true; break;
                case "cancel_affiliate_proposal": evId = InteropEventIDs.EventFmxCancelAffiliateProposal; targetKind = "club"; subProps = new[] { "AffiliateEditSession" }; probeGame = true; break;
                case "bonus_league_high": evId = InteropEventIDs.EventFmxCollectiveLeagueBonusHigh; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_league_normal": evId = InteropEventIDs.EventFmxCollectiveLeagueBonusNormal; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_league_low": evId = InteropEventIDs.EventFmxCollectiveLeagueBonusLow; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_cup_high": evId = InteropEventIDs.EventFmxCollectiveCupBonusHigh; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_cup_normal": evId = InteropEventIDs.EventFmxCollectiveCupBonusNormal; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_cup_low": evId = InteropEventIDs.EventFmxCollectiveCupBonusLow; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_continental_high": evId = InteropEventIDs.EventFmxCollectiveContinentalBonusHigh; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_continental_normal": evId = InteropEventIDs.EventFmxCollectiveContinentalBonusNormal; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "bonus_continental_low": evId = InteropEventIDs.EventFmxCollectiveContinentalBonusLow; targetKind = "club"; subProps = new[] { "ClubCollectiveWinBonus" }; break;
                case "code_of_conduct_inc": evId = InteropEventIDs.EventFmxCodeOfConductIncrementFine; targetKind = "team"; subProps = new[] { "CodeOfConduct" }; break;
                case "code_of_conduct_dec": evId = InteropEventIDs.EventFmxCodeOfConductDecrementFine; targetKind = "team"; subProps = new[] { "CodeOfConduct" }; break;
                case "resp_take_control": evId = InteropEventIDs.EventFmxResponsibilityGroupTakeControl; targetKind = "club"; subProps = new[] { "TeamSettingsEditSession", "Responsibilities" }; probeGame = true; break;
                case "resp_delegate_recommended": evId = InteropEventIDs.EventFmxResponsibilityGroupDelegateRecommended; targetKind = "club"; subProps = new[] { "TeamSettingsEditSession", "Responsibilities" }; probeGame = true; break;
                case "auto_assign_coaches": evId = InteropEventIDs.EventFmxAssistantAssignCoaches; targetKind = "team"; subProps = new[] { "TeamTraining", "Training" }; break;
                case "auto_assign_individual_training": evId = InteropEventIDs.EventFmxAssistantAssignIndividualTraining; targetKind = "team"; subProps = new[] { "TeamTraining", "Training" }; break;
                case "take_control_general_training": evId = InteropEventIDs.EventFmxTakeControlAllGeneralTraining; targetKind = "team"; subProps = new[] { "Calendar", "TeamTraining" }; break;
                case "take_control_player_training": evId = InteropEventIDs.EventFmxTakeControlAllPlayerTraining; targetKind = "team"; subProps = new[] { "PlayerTraining", "TeamTraining" }; break;
                default:
                    onDone("{\"ok\":false,\"error\":\"Unsupported interaction event op\"}");
                    return;
            }

            TypedValue payload = TypedValue.Null;
            if (!string.IsNullOrEmpty(valStr) && int.TryParse(valStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int intParam))
                payload = TypedValue.Create(intParam);

            EnsureContextRefsThen(() =>
            {
                InteropReference target = null;
                if (targetKind == "club") target = _cachedClubRef ?? _cachedTeamRef ?? GameReference.Instance;
                else if (targetKind == "manager") target = _cachedMgrRef ?? _cachedTeamRef ?? GameReference.Instance;
                else target = _cachedTeamRef ?? _cachedClubRef ?? GameReference.Instance;

                if (!string.IsNullOrEmpty(clubRefKey) && targetKind == "club")
                {
                    ResolveEntity("club", clubRefKey, (cRef, _) => ResolveSubRefAndSendEvent(cRef ?? target, subProps, evId, payload, op, onDone, probeGame));
                }
                else if (!string.IsNullOrEmpty(teamRefKey) && targetKind == "team")
                {
                    ResolveEntity("team", teamRefKey, (tRef, _) => ResolveSubRefAndSendEvent(tRef ?? target, subProps, evId, payload, op, onDone, probeGame));
                }
                else
                {
                    ResolveSubRefAndSendEvent(target, subProps, evId, payload, op, onDone, probeGame);
                }
            });
        }

        // ==================== A.4: POST /api/scouting/action ====================
        private void HandleScoutingAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = MiniJson.ParseFlatObject(body);
            if (!NativeActionsHelper.TryValidateScoutingOp(GetDictVal(dict, "op", "action"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Unknown scouting/training/national action op\"}");
                return;
            }

            string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
            string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();
            string clubRefKey = GetDictVal(dict, "clubRefKey").Trim();
            string nameArg = GetDictVal(dict, "name", "groupName").Trim();
            string valStr = GetDictVal(dict, "value", "intensity", "index").Trim();

            // 1. Instant Debug Scout (EventFmxDebugScoutPlayer) — supports single OR batch refKeys!
            if (op == "debug_scout_player")
            {
                var refKeys = NativeActionsHelper.ParseStringListRaw(GetDictVal(dict, "refKeys"));
                if (refKeys.Count == 0 && !string.IsNullOrEmpty(refKey)) refKeys.Add(refKey);
                if (refKeys.Count == 0)
                {
                    onDone("{\"ok\":false,\"op\":\"debug_scout_player\",\"error\":\"Provide refKey or refKeys[] to instant-scout\"}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    int total = Math.Min(refKeys.Count, 100);
                    int idx = 0;
                    int scouted = 0;
                    int failed = 0;

                    Action step = null;
                    step = () =>
                    {
                        if (idx >= total)
                        {
                            Plugin.WriteLog($"InstantScout (EventFmxDebugScoutPlayer): scouted={scouted}/{total}");
                            onDone($"{{\"ok\":{(scouted > 0 ? "true" : "false")},\"op\":\"debug_scout_player\",\"scouted\":{MiniJson.Num(scouted)},\"failed\":{MiniJson.Num(failed)},\"total\":{MiniJson.Num(total)}}}");
                            return;
                        }
                        string rk = refKeys[idx++];
                        ResolveEntity("person", rk, (pRef, _) =>
                        {
                            if (pRef != null)
                            {
                                try
                                {
                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxDebugScoutPlayer, pRef, TypedValue.Null);
                                    scouted++;
                                }
                                catch { failed++; }
                            }
                            else failed++;
                            RunDelayed(15, step);
                        });
                    };
                    step();
                });
                return;
            }

            // 2. Canonical Scouting / Squad Planner / National Team Actions
            switch (op)
            {
                case "create_recruitment_focus":
                    DispatchCanonicalAction(ActionID.CreateNewRecruitmentFocus, "club", clubRefKey, onDone);
                    return;
                case "edit_scouting_range":
                    DispatchCanonicalAction(ActionID.TeamEditScoutingRange, "team", teamRefKey, onDone);
                    return;
                case "quick_scout_club":
                    DispatchCanonicalAction(ActionID.PlayerQuickScoutClub, "person", refKey, onDone);
                    return;
                case "quick_scout_nation":
                    DispatchCanonicalAction(ActionID.PlayerQuickScoutNation, "person", refKey, onDone);
                    return;
                case "squad_planner_add_club":
                case "squad_planner_add_nation":
                case "call_up_national":
                case "add_nation_shortlist":
                case "remove_nation_shortlist":
                case "offer_staff_national_job":
                case "set_intl_instructions":
                case "national_training_intensity":
                case "commit_to_nation":
                case "move_other_national_team":
                {
                    ActionID actId = op == "squad_planner_add_club" ? ActionID.PersonAddPlayersToClubSquadPlanner
                        : op == "squad_planner_add_nation" ? ActionID.PersonAddPlayersToNationSquadPlanner
                        : op == "call_up_national" ? ActionID.PersonCallUpToNationalSquad
                        : op == "add_nation_shortlist" ? ActionID.PersonAddPlayersToNationShortlist
                        : op == "remove_nation_shortlist" ? ActionID.PersonRemovePlayersToNationShortlist
                        : op == "offer_staff_national_job" ? ActionID.PersonOfferStaffNationalJob
                        : op == "set_intl_instructions" ? ActionID.PlayerSetInternationalInstructions
                        : op == "national_training_intensity" ? ActionID.PlayerNationalTeamTrainingIntensity
                        : op == "commit_to_nation" ? ActionID.CommitToNation
                        : ActionID.PersonMoveToOtherNationalTeam;

                    var rks = NativeActionsHelper.ParseStringListRaw(GetDictVal(dict, "refKeys"));
                    if (rks.Count > 1)
                    {
                        DispatchCanonicalActionBatch(actId, rks, onDone);
                        return;
                    }
                    string singleRk = !string.IsNullOrEmpty(refKey) ? refKey : (rks.Count == 1 ? rks[0] : "");
                    if (string.IsNullOrEmpty(singleRk))
                    {
                        onDone($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":\"Missing person refKey\"}}");
                        return;
                    }
                    DispatchCanonicalAction(actId, "person", singleRk, onDone);
                    return;
                }
            }

            // 3. InteropEvents for Scouting / DoF Groups / Squad Planner / Training Schedules (exact sub-reference resolution!)
            InteropEventIDs evId;
            string targetKind = "team";
            string[] subProps = null;
            bool probeGame = false;
            switch (op)
            {
                case "prioritise_scout_player": evId = InteropEventIDs.EventFmxPrioritiseScoutingPlayer; targetKind = "person"; subProps = new[] { "ScoutPlayerPriorities" }; break;
                case "cancel_scout_player": evId = InteropEventIDs.EventFmxCancelScoutingPlayer; targetKind = "person"; subProps = new[] { "ScoutPlayerPriorities" }; break;
                case "prioritise_scout_team": evId = InteropEventIDs.EventFmxPrioritiseScoutingTeam; targetKind = "team"; subProps = new[] { "ScoutTeamPriorities" }; break;
                case "cancel_scout_team": evId = InteropEventIDs.EventFmxCancelScoutingTeam; targetKind = "team"; subProps = new[] { "ScoutTeamPriorities" }; break;
                case "scouting_acknowledge": evId = InteropEventIDs.EventFmxScoutingCentreAcknowledge; targetKind = "club"; subProps = new[] { "ScoutingCentreActions" }; break;
                case "scouting_discard": evId = InteropEventIDs.EventFmxScoutingCentreDiscard; targetKind = "club"; subProps = new[] { "ScoutingCentreActions" }; break;
                case "create_recommended_focus": evId = InteropEventIDs.EventFmxRecruitmentFocusCreateRecommendedFocus; targetKind = "club"; subProps = new[] { "ScoutingInfo" }; break;
                case "dof_create_group": evId = InteropEventIDs.EventFmxCreateDofTargetGroup; targetKind = "club"; subProps = new[] { "DofTransferTargets" }; break;
                case "dof_delete_group": evId = InteropEventIDs.EventFmxDeleteDofTargetGroup; targetKind = "club"; subProps = new[] { "DofTransferTargets" }; break;
                case "dof_rename_group": evId = InteropEventIDs.EventFmxRenameDofTargetGroup; targetKind = "club"; subProps = new[] { "DofTransferTargets" }; break;
                case "dof_add_target": evId = InteropEventIDs.EventFmxAddDofTarget; targetKind = "person"; subProps = new[] { "DofTransferTargets" }; break;
                case "dof_remove_target": evId = InteropEventIDs.EventFmxRemoveDofTransferTarget; targetKind = "person"; subProps = new[] { "DofTransferTargets" }; break;
                case "squad_planner_ask_assistant": evId = InteropEventIDs.EventFmxSquadPlannerAskAssistant; targetKind = "team"; subProps = new[] { "SquadPlanner", "RecruitmentSquadPlanner" }; break;
                case "squad_planner_copy": evId = InteropEventIDs.EventFmxSquadPlannerCopy; targetKind = "team"; subProps = new[] { "SquadPlanner", "RecruitmentSquadPlanner" }; break;
                case "squad_planner_import": evId = InteropEventIDs.EventFmxImportFromSquadPlanner; targetKind = "team"; subProps = new[] { "SquadPlanner", "RecruitmentSquadPlanner" }; probeGame = true; break;
                case "training_set_intensity": evId = InteropEventIDs.EventFmxSetTrainingIntensity; targetKind = "team"; subProps = new[] { "TeamTraining", "Training" }; break;
                case "training_clear_schedule": evId = InteropEventIDs.EventFmxClearTrainingSchedule; targetKind = "team"; subProps = new[] { "CustomTrainingSchedule", "Calendar" }; break;
                case "training_confirm_schedule": evId = InteropEventIDs.EventFmxConfirmTrainingSchedule; targetKind = "team"; subProps = new[] { "Calendar", "TeamTraining" }; break;
                case "training_create_custom": evId = InteropEventIDs.EventFmxCreateCustomTrainingSchedule; targetKind = "team"; subProps = new[] { "CustomTrainingSchedule", "TeamTraining" }; break;
                case "training_save_custom": evId = InteropEventIDs.EventFmxSaveCustomTrainingSchedule; targetKind = "team"; subProps = new[] { "CustomTrainingSchedule", "TeamTraining" }; break;
                case "training_delete_custom": evId = InteropEventIDs.EventFmxDeleteCustomTrainingSchedule; targetKind = "team"; subProps = new[] { "CustomTrainingSchedule", "TeamTraining" }; break;
                case "training_bulk_intensity": evId = InteropEventIDs.EventFmxMultiplePlayerTrainingIntensityLevelChanged; targetKind = "team"; subProps = new[] { "PlayerTraining", "TeamTraining" }; break;
                case "training_bulk_focus": evId = InteropEventIDs.EventFmxMultiplePlayerTrainingFocusChanged; targetKind = "team"; subProps = new[] { "PlayerTraining", "TeamTraining" }; break;
                case "training_bulk_position": evId = InteropEventIDs.EventFmxMultiplePlayerTrainingPositionChanged; targetKind = "team"; subProps = new[] { "PlayerTraining", "TeamTraining" }; break;
                case "training_bulk_oop": evId = InteropEventIDs.EventFmxMultiplePlayerOOPTrainingRoleChanged; targetKind = "team"; subProps = new[] { "PlayerTraining", "TeamTraining" }; break;
                case "training_set_availability": evId = InteropEventIDs.EventFmxSetPlayerAvailability; targetKind = "person"; subProps = new[] { "PlayerTraining" }; break;
                default:
                    onDone("{\"ok\":false,\"error\":\"Unsupported scouting event op\"}");
                    return;
            }

            TypedValue payload = TypedValue.Null;
            if (!string.IsNullOrEmpty(nameArg))
                payload = TypedValue.Create(nameArg);
            else if (!string.IsNullOrEmpty(valStr) && int.TryParse(valStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv))
                payload = TypedValue.Create(iv);

            EnsureContextRefsThen(() =>
            {
                if (targetKind == "person" && !string.IsNullOrEmpty(refKey))
                {
                    ResolveEntity("person", refKey, (pRef, _) =>
                        ResolveSubRefAndSendEvent(pRef ?? _cachedTeamRef ?? _cachedClubRef, subProps, evId, payload, op, onDone, probeGame));
                }
                else if (targetKind == "club")
                {
                    if (!string.IsNullOrEmpty(clubRefKey))
                        ResolveEntity("club", clubRefKey, (cRef, _) => ResolveSubRefAndSendEvent(cRef ?? _cachedClubRef ?? _cachedTeamRef, subProps, evId, payload, op, onDone, probeGame));
                    else
                        ResolveSubRefAndSendEvent(_cachedClubRef ?? _cachedTeamRef ?? GameReference.Instance, subProps, evId, payload, op, onDone, probeGame);
                }
                else
                {
                    if (!string.IsNullOrEmpty(teamRefKey))
                        ResolveEntity("team", teamRefKey, (tRef, _) => ResolveSubRefAndSendEvent(tRef ?? _cachedTeamRef ?? _cachedClubRef, subProps, evId, payload, op, onDone, probeGame));
                    else
                        ResolveSubRefAndSendEvent(_cachedTeamRef ?? _cachedClubRef ?? GameReference.Instance, subProps, evId, payload, op, onDone, probeGame);
                }
            });
        }

        // ==================== A.5: POST /api/world/action ====================
        private void HandleWorldAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = MiniJson.ParseFlatObject(body);
            if (!NativeActionsHelper.TryValidateWorldOp(GetDictVal(dict, "op", "action"), out string op))
            {
                onDone("{\"ok\":false,\"error\":\"Unknown game world action op\"}");
                return;
            }

            string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
            string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();
            string valStr = GetDictVal(dict, "value", "language").Trim();

            // 1. Canonical World Actions
            switch (op)
            {
                case "go_on_holiday":
                    DispatchCanonicalAction(ActionID.PersonGoOnHoliday, "manager", refKey, onDone);
                    return;
                case "propose_friendly":
                    DispatchCanonicalAction(ActionID.TeamProposeFriendly, "team", teamRefKey, onDone);
                    return;
                case "keep_retired_data":
                    if (string.IsNullOrEmpty(refKey))
                    {
                        onDone("{\"ok\":false,\"op\":\"keep_retired_data\",\"error\":\"Missing person refKey\"}");
                        return;
                    }
                    DispatchCanonicalAction(ActionID.PersonKeepRetiredPersonData, "person", refKey, onDone);
                    return;
                case "export_team":
                    DispatchCanonicalAction(ActionID.TeamExport, "team", teamRefKey, onDone);
                    return;
            }

            // 2. InteropEvents for Game World / Save / Inbox / Advice (exact sub-reference resolution!)
            InteropEventIDs evId;
            string targetKind = "game";
            string[] subProps = null;
            bool probeGame = false;
            switch (op)
            {
                case "mark_all_messages_read": evId = InteropEventIDs.EventFmxMarkAllHumanMessagesAsRead; targetKind = "manager"; subProps = new[] { "Portal", "Inbox" }; probeGame = true; break;
                case "mark_all_messages_unread": evId = InteropEventIDs.EventFmxMarkAllHumanMessagesAsUnread; targetKind = "manager"; subProps = new[] { "Portal", "Inbox" }; probeGame = true; break;
                case "continue_game": evId = InteropEventIDs.EventFmxContinueGame; targetKind = "game"; break;
                case "force_continue_all": evId = InteropEventIDs.EventFmxForceContinueAll; targetKind = "game"; break;
                case "break_processing": evId = InteropEventIDs.EventFmxBreakIntoProcessing; targetKind = "game"; break;
                case "confirm_arrange_friendly": evId = InteropEventIDs.EventFmxConfirmArrangeFriendly; targetKind = "team"; subProps = new[] { "ArrangeFriendly" }; probeGame = true; break;
                case "cancel_friendly": evId = InteropEventIDs.EventFmxCancelFriendly; targetKind = "team"; subProps = new[] { "ArrangeFriendly" }; probeGame = true; break;
                case "confirm_detail_levels": evId = InteropEventIDs.EventFmxConfirmDetailLevels; targetKind = "game"; break;
                case "set_match_rules": evId = InteropEventIDs.EventFmxSetMatchRules; targetKind = "game"; break;
                case "reset_iae_consumables": evId = InteropEventIDs.EventFmxDebugResetIAEConsumables; targetKind = "game"; break;
                case "trigger_pivotal_moment": evId = InteropEventIDs.EventFmxDebugTriggerPivotalMoment; targetKind = "game"; break;
                case "change_language": evId = InteropEventIDs.EventFmxDebugChangeLanguage; targetKind = "game"; break;
                case "import_shortlist": evId = InteropEventIDs.EventFmxImportShortlist; targetKind = "club"; break;
                case "confirm_save_game": evId = InteropEventIDs.EventConfirmSaveGame; targetKind = "game"; break;
                case "apply_all_advice": evId = InteropEventIDs.EventFmxApplyAllAdvice; targetKind = "club"; break;
                case "acknowledge_all_advice": evId = InteropEventIDs.EventFmxAcknowledgeAllAdvice; targetKind = "club"; break;
                default:
                    onDone("{\"ok\":false,\"error\":\"Unsupported world event op\"}");
                    return;
            }

            TypedValue payload = TypedValue.Null;
            if (!string.IsNullOrEmpty(valStr))
            {
                if (int.TryParse(valStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv))
                    payload = TypedValue.Create(iv);
                else
                    payload = TypedValue.Create(valStr);
            }

            EnsureContextRefsThen(() =>
            {
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                InteropReference target = targetKind == "manager" ? (_cachedMgrRef ?? gameRef)
                    : targetKind == "team" ? (_cachedTeamRef ?? _cachedClubRef ?? gameRef)
                    : targetKind == "club" ? (_cachedClubRef ?? _cachedTeamRef ?? gameRef)
                    : (gameRef ?? _cachedMgrRef ?? _cachedClubRef);
                ResolveSubRefAndSendEvent(target, subProps, evId, payload, op, onDone, probeGame);
            });
        }
    }
}
