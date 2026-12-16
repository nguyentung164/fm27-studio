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
    internal static class CoachingAttrHelper
    {
        // Verified 13 zero-context FM27 PersonReference staff coaching attributes
        // (FM27 unifies GK coaching into GoalkeepingCoaching; gkShotStopping/gkHandling map from it when separate props are absent)
        public static readonly string[] StaffCoachingProps = new[]
        {
            "Attacking",
            "Defending",
            "CoachingFitness",
            "GoalkeepingCoaching",
            "Tactical",
            "Technical",
            "Possession",
            "SetPieces",
            "Determination",
            "Authority",
            "PeopleManagement",
            "Motivating",
            "WorkingWithYoungster"
        };

        public static int ClampAttr(long? raw)
        {
            if (!raw.HasValue) return 0;
            long v = raw.Value;
            if (v < 0) return 0;
            if (v > 20) return 20;
            return (int)v;
        }

        public static int ResolveGkSubAttr(int? specific, int goalkeepingFallback)
        {
            int gk = ClampAttr(goalkeepingFallback);
            if (specific.HasValue && specific.Value > 0)
                return ClampAttr(specific.Value);
            return gk;
        }

        public static string BuildCoachingJson(
            int attacking,
            int defending,
            int fitness,
            int goalkeeping,
            int tactical,
            int technical,
            int possession,
            int setPieces,
            int determination,
            int discipline,
            int motivating,
            int peopleManagement,
            int workingWithYoungsters,
            int? gkShotStopping = null,
            int? gkHandling = null)
        {
            int gk = ClampAttr(goalkeeping);
            int shot = ResolveGkSubAttr(gkShotStopping, gk);
            int hand = ResolveGkSubAttr(gkHandling, gk);

            var sb = new StringBuilder(280);
            sb.Append("{");
            sb.Append($"\"attacking\":{MiniJson.Num(ClampAttr(attacking))},");
            sb.Append($"\"defending\":{MiniJson.Num(ClampAttr(defending))},");
            sb.Append($"\"fitness\":{MiniJson.Num(ClampAttr(fitness))},");
            sb.Append($"\"goalkeeping\":{MiniJson.Num(gk)},");
            sb.Append($"\"gkShotStopping\":{MiniJson.Num(shot)},");
            sb.Append($"\"gkHandling\":{MiniJson.Num(hand)},");
            sb.Append($"\"tactical\":{MiniJson.Num(ClampAttr(tactical))},");
            sb.Append($"\"technical\":{MiniJson.Num(ClampAttr(technical))},");
            sb.Append($"\"possession\":{MiniJson.Num(ClampAttr(possession))},");
            sb.Append($"\"setPieces\":{MiniJson.Num(ClampAttr(setPieces))},");
            sb.Append($"\"determination\":{MiniJson.Num(ClampAttr(determination))},");
            sb.Append($"\"discipline\":{MiniJson.Num(ClampAttr(discipline))},");
            sb.Append($"\"motivating\":{MiniJson.Num(ClampAttr(motivating))},");
            sb.Append($"\"peopleManagement\":{MiniJson.Num(ClampAttr(peopleManagement))},");
            sb.Append($"\"workingWithYoungsters\":{MiniJson.Num(ClampAttr(workingWithYoungsters))}");
            sb.Append("}");
            return sb.ToString();
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== /api/status ====================
        private void HandleStatus(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"safety\":{BuildSafetyFragmentJson()},\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            var paths = new Dictionary<string, string>
            {
                ["gameRef"] = "game",
                ["club"] = "game.GameCurrentManager.ManagedClubTeam.Club",
                ["clubName"] = "game.GameCurrentManager.ManagedClubTeam.Club.Name",
                ["clubUid"] = "game.GameCurrentManager.ManagedClubTeam.Club.UniqueId",
                ["clubRep"] = "game.GameCurrentManager.ManagedClubTeam.Club.Reputation",
                ["clubBalance"] = "game.GameCurrentManager.ManagedClubTeam.Club.OverallBalance",
                ["clubTransfer"] = "game.GameCurrentManager.ManagedClubTeam.Club.TransferBudget",
                ["clubWage"] = "game.GameCurrentManager.ManagedClubTeam.Club.WageBudget",
                ["clubRemWage"] = "game.GameCurrentManager.ManagedClubTeam.Club.RemainingWageBudgetWithText",
                ["mgr"] = "game.GameCurrentManager",
                ["mgrName"] = "game.GameCurrentManager.Name",
                ["mgrUid"] = "game.GameCurrentManager.UniqueId",
                ["mgrCa"] = "game.GameCurrentManager.NonPlayerCurrentAbility",
                ["mgrPa"] = "game.GameCurrentManager.NonPlayerPotentialAbility",
                ["team"] = "game.GameCurrentManager.Team",
                ["cap"] = "game.GameCurrentManager.Team.Captain",
                ["capUid"] = "game.GameCurrentManager.Team.Captain.UniqueId",
                ["capName"] = "game.GameCurrentManager.Team.Captain.Name",
                ["igeAvail"] = "game.InGameEditorAvailable",
                ["igeUsed"] = "game.GameInGameEditorUsed",
                ["lastSave"] = "game.LastSaveDate",
                ["gameStart"] = "game.GameStartDate",
                ["gameDate"] = "game.CurrentGameDate",
                ["viewed"] = "IGE.IGEObject"
            };

            var res = new ConcurrentDictionary<string, TypedValue>();
            int rem = paths.Count;
            foreach (var kv in paths)
            {
                string k = kv.Key;
                BindPathAsync(kv.Value, 450, false, (_, tv) =>
                {
                    try
                    {
                        if (tv != null && !tv.IsNull) res[k] = tv;
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleStatus prop '{k}' error: {ex.Message}");
                    }
                    finally
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                        {
                            try
                            {
                                FinalizeStatusWithContexts(res, onDone);
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleStatus finalize error: " + ex);
                                onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        }
                    }
                });
            }
        }

        private void FinalizeStatusWithContexts(ConcurrentDictionary<string, TypedValue> res, Action<string> onDone)
        {
            var clubRef = res.TryGetValue("club", out var ctv) ? ctv?.Get()?.TryCast<InteropReference>() : null;
            var mgrRef = res.TryGetValue("mgr", out var mtv) ? mtv?.Get()?.TryCast<InteropReference>() : null;
            var teamRef = res.TryGetValue("team", out var ttv) ? ttv?.Get()?.TryCast<InteropReference>() : null;
            var gameRef = res.TryGetValue("gameRef", out var gtv) ? gtv?.Get()?.TryCast<InteropReference>() : null;
            if (gameRef == null)
            {
                try { gameRef = GameReference.Instance; } catch { }
            }

            long clubUid = TvToLong(res.GetValueOrDefault("clubUid")) ?? 0;
            long mgrUid = TvToLong(res.GetValueOrDefault("mgrUid")) ?? 0;
            bool clubUidPresent = clubRef != null && (clubUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("clubUid"))));
            bool mgrUidPresent = mgrRef != null && (mgrUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("mgrUid"))));
            bool inSave = clubUidPresent || mgrUidPresent;

            if (!inSave)
            {
                EmitStatusJson(res, 0, "", onDone);
                return;
            }

            bool needPlayers = teamRef != null && mgrRef != null;
            bool needGameDateStr = gameRef != null;
            int pending = (needPlayers ? 1 : 0) + (needGameDateStr ? 1 : 0);
            if (pending == 0)
            {
                EmitStatusJson(res, 0, "", onDone);
                return;
            }

            int squadCount = 0;
            string formattedGameDate = "";
            Action subDone = () =>
            {
                if (Interlocked.Decrement(ref pending) == 0)
                {
                    try { EmitStatusJson(res, squadCount, formattedGameDate, onDone); }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleStatus emit error: " + ex);
                        onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                }
            };

            if (needPlayers)
            {
                // [CRITICAL-3] TeamReference.Players requires [human] sibling context!
                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 450, false, mgrRef, teamRef, clubRef, (pVals, _) =>
                {
                    try
                    {
                        var pl = pVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (pl != null) squadCount = pl.Count;
                    }
                    catch { }
                    finally { subDone(); }
                });
            }

            if (needGameDateStr)
            {
                // [HIGH-4] Bind game.CurrentGameDateString with sibling format context (verified FM27 token)
                var fmtCtx = new Dictionary<string, TypedValue>
                {
                    ["format"] = TypedValue.Create(GameDateFormatHelper.PreferredDateFormatToken)
                };
                BindObjPropsWithContextCore(
                    gameRef,
                    new List<string> { "CurrentGameDateString" },
                    400,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    fmtCtx,
                    null,
                    SettleDebounceMs,
                    (dVals, _, __) =>
                    {
                        try
                        {
                            string rawDate = TvToStr(dVals.GetValueOrDefault("CurrentGameDateString"));
                            if (GameDateFormatHelper.TryNormalizeDateString(rawDate, out string clean))
                                formattedGameDate = clean;
                        }
                        catch { }
                        finally { subDone(); }
                    });
            }
        }

        private void EmitStatusJson(ConcurrentDictionary<string, TypedValue> res, int squadCount, string formattedGameDate, Action<string> onDone)
        {
            var clubRef = res.TryGetValue("club", out var ctv) ? ctv?.Get()?.TryCast<InteropReference>() : null;
            var mgrRef = res.TryGetValue("mgr", out var mtv) ? mtv?.Get()?.TryCast<InteropReference>() : null;
            var teamRef = res.TryGetValue("team", out var ttv) ? ttv?.Get()?.TryCast<InteropReference>() : null;
            var capRef = res.TryGetValue("cap", out var captv) ? captv?.Get()?.TryCast<InteropReference>() : null;
            var viewedRef = res.TryGetValue("viewed", out var vtv) ? vtv?.Get()?.TryCast<InteropReference>() : null;

            long clubUid = TvToLong(res.GetValueOrDefault("clubUid")) ?? 0;
            long mgrUid = TvToLong(res.GetValueOrDefault("mgrUid")) ?? 0;
            long capUid = TvToLong(res.GetValueOrDefault("capUid")) ?? 0;

            bool clubUidPresent = clubRef != null && (clubUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("clubUid"))));
            bool mgrUidPresent = mgrRef != null && (mgrUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("mgrUid"))));
            bool inSave = clubUidPresent || mgrUidPresent;

            // [H-3] Reset save state & saveGuid when returning to main menu so reloading the SAME save resets cleanly
            if (_wasInSave && !inSave)
            {
                Plugin.WriteLog("Detected exit from active save (main menu); resetting save state and saveGuid.");
                ResetSaveState();
                _saveGuid = 0;
                _wasInSave = false;
            }
            else if (inSave)
            {
                _wasInSave = true;
                CaptureSaveGuid(clubRef ?? mgrRef ?? viewedRef);
                if (_saveGuid == 0 && mgrRef != null) CaptureSaveGuid(mgrRef);
                if (_saveGuid == 0 && viewedRef != null) CaptureSaveGuid(viewedRef);

                if (clubRef != null)
                {
                    _cachedClubRef = clubRef;
                    CacheEntity("club", clubRef);
                    if (clubUid > 0)
                    {
                        _cachedClubUid = clubUid;
                        CacheEntity($"c_{MiniJson.Num(clubUid)}", clubRef);
                        int cDbIdx = ExtractCategoryDbIndex(clubRef, EntityCategory.Club);
                        if (cDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, cDbIdx), clubRef);
                    }
                }
                if (mgrRef != null)
                {
                    _cachedMgrRef = mgrRef;
                    CacheEntity("manager", mgrRef);
                    if (mgrUid > 0)
                    {
                        _cachedManagerUid = mgrUid;
                        CacheEntity($"p_{MiniJson.Num(mgrUid)}", mgrRef);
                        int mDbIdx = ExtractCategoryDbIndex(mgrRef, EntityCategory.Person);
                        if (mDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, mgrUid, mDbIdx), mgrRef);
                    }
                }
                if (teamRef != null)
                {
                    _cachedTeamRef = teamRef;
                }
                if (capRef != null)
                {
                    CacheEntity("captain", capRef);
                    if (capUid > 0)
                    {
                        _cachedCaptainUid = capUid;
                        CacheEntity($"p_{MiniJson.Num(capUid)}", capRef);
                        int capDbIdx = ExtractCategoryDbIndex(capRef, EntityCategory.Person);
                        if (capDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, capUid, capDbIdx), capRef);
                    }
                }
            }

            string finalGameDate = !string.IsNullOrEmpty(formattedGameDate)
                ? formattedGameDate
                : FormatDateOrStr(res.GetValueOrDefault("gameDate"));
            if (GameDateFormatHelper.IsRawRecordDump(finalGameDate))
                finalGameDate = "";
            if (!string.IsNullOrEmpty(finalGameDate) && GameDateFormatHelper.TryParseToIsoDate(finalGameDate, out string gdIso))
                SetCachedGameDateIso(gdIso);

            string viewedType = "";
            if (viewedRef != null)
            {
                try { viewedType = viewedRef.GetIl2CppType()?.Name ?? ""; } catch { }
            }
            string viewedId = SafePersistentId(viewedRef);

            var sb = new StringBuilder();
            sb.Append("{");
            sb.Append("\"connected\":true,");
            sb.Append($"\"ready\":{(inSave ? "true" : "false")},");
            sb.Append($"\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},");
            sb.Append($"\"saveGuid\":{MiniJson.Num(_saveGuid)},");
            sb.Append($"\"igeAvailable\":{(TvToBool(res.GetValueOrDefault("igeAvail")) ? "true" : "false")},");
            sb.Append($"\"igeUsed\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("igeUsed")))},");
            sb.Append($"\"lastSaveDate\":{MiniJson.Esc(FormatDateOrStr(res.GetValueOrDefault("lastSave")))},");
            sb.Append($"\"gameStartDate\":{MiniJson.Esc(FormatDateOrStr(res.GetValueOrDefault("gameStart")))},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(finalGameDate)},");
            sb.Append($"\"squadCount\":{MiniJson.Num(squadCount)},");
            if (inSave && !_ramEngine.IsReady)
            {
                _ramEngine.WarmupInBackground();
            }

            sb.Append("\"capabilities\":[");
            for (int ci = 0; ci < Plugin.BridgeCapabilities.Length; ci++)
            {
                if (ci > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(Plugin.BridgeCapabilities[ci]));
            }
            sb.Append("],");
            sb.Append($"\"ramTurbo\":{_ramEngine.BuildStatusFragmentJson()},");
            sb.Append($"\"safety\":{BuildSafetyFragmentJson()},");
            sb.Append($"\"autoSim\":{BuildAutoSimStatusFragmentJson()},");
            sb.Append("\"club\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("clubName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(clubUid)},");
            sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubRep")) ?? 0)},");
            sb.Append($"\"balance\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubBalance")) ?? 0)},");
            sb.Append($"\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubTransfer")) ?? 0)},");
            sb.Append($"\"wageBudget\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubWage")) ?? 0)},");
            sb.Append($"\"remainingWageText\":{MiniJson.Esc(TvToStrOrDyn(res.GetValueOrDefault("clubRemWage")))}");
            sb.Append("},");
            sb.Append("\"manager\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("mgrName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(mgrUid)},");
            sb.Append($"\"ca\":{MiniJson.Num(TvToLong(res.GetValueOrDefault("mgrCa")) ?? 0)},");
            sb.Append($"\"pa\":{MiniJson.Num(TvToLong(res.GetValueOrDefault("mgrPa")) ?? 0)}");
            sb.Append("},");
            sb.Append("\"captain\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("capName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(capUid)}");
            sb.Append("},");
            sb.Append("\"viewed\":{");
            sb.Append($"\"type\":{MiniJson.Esc(viewedType)},");
            sb.Append($"\"id\":{MiniJson.Esc(viewedId)}");
            sb.Append("}}");
            onDone(sb.ToString());
        }

        // ==================== /api/teams ====================
        private void HandleTeams(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }
                    CaptureSaveGuid(clubRef);

                    bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                    if (isManagedClub) _cachedClubRef = clubRef;

                    var clubProps = new List<string> { "Name", "UniqueId", "Teams", "PlayersOutOnLoan", "AllYouthCandidates" };
                    // [CRITICAL-3] AllYouthCandidates requires [team, human] sibling contexts!
                    BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                    {
                        try
                        {
                            string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                            long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;

                            int loanedOutCount = 0;
                            var loanList = cVals.GetValueOrDefault("PlayersOutOnLoan")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (loanList != null) loanedOutCount = loanList.Count;

                            int youthCount = 0;
                            var youthList = cVals.GetValueOrDefault("AllYouthCandidates")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (youthList != null) youthCount = youthList.Count;

                            var teamList = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (isManagedClub)
                            {
                                _clubTeamsCache.Clear();
                                _clubTeamsCacheSaveGuid = _saveGuid;
                            }

                            if (teamList == null || teamList.Count == 0)
                            {
                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"clubUid\":{MiniJson.Num(clubUid)},\"teams\":[],\"loanedOutCount\":{MiniJson.Num(loanedOutCount)},\"youthCandidatesCount\":{MiniJson.Num(youthCount)}}}");
                                return;
                            }

                            int count = teamList.Count;
                            var teamJsons = new string[count];
                            int rem = count;
                            var teamProps = new List<string> { "Name", "UniqueId", "Players" };

                            Action emitTeams = () =>
                            {
                                var valid = teamJsons.Where(x => x != null).ToList();
                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"clubUid\":{MiniJson.Num(clubUid)},\"teams\":[{string.Join(",", valid)}],\"loanedOutCount\":{MiniJson.Num(loanedOutCount)},\"youthCandidatesCount\":{MiniJson.Num(youthCount)}}}");
                            };

                            for (int i = 0; i < count; i++)
                            {
                                int idx = i;
                                InteropReference tref = null;
                                try { tref = teamList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                if (tref == null)
                                {
                                    if (Interlocked.Decrement(ref rem) == 0) emitTeams();
                                    continue;
                                }

                                if (isManagedClub) _clubTeamsCache[idx] = tref;

                                // [CRITICAL-3] TeamReference.Players requires [human] sibling context!
                                BindObjPropsWithContext(tref, teamProps, 450, false, _cachedMgrRef, tref, clubRef, (tVals, __) =>
                                {
                                    try
                                    {
                                        string tName = TvToStr(tVals.GetValueOrDefault("Name"));
                                        long tUid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                        int pCount = 0;
                                        var pl = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                        if (pl != null) pCount = pl.Count;
                                        if (tUid > 0) CacheEntity($"team_{MiniJson.Num(tUid)}", tref);
                                        teamJsons[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"name\":{MiniJson.Esc(tName)},\"uid\":{MiniJson.Num(tUid)},\"playerCount\":{MiniJson.Num(pCount)}}}";
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleTeams team[{idx}] error: {ex.Message}");
                                    }
                                    finally
                                    {
                                        if (Interlocked.Decrement(ref rem) == 0) emitTeams();
                                    }
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleTeams error: " + ex);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    });
                });
            });
        }

        // ==================== /api/squad ====================
        private void HandleSquad(int? teamIndex, string scope, string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"players\":[]}}"); return; }

            string normScope = (scope ?? "first").Trim().ToLowerInvariant();

            EnsureContextRefsThen(() =>
            {
                if (normScope == "loaned" || normScope == "youth")
                {
                    string propName = normScope == "loaned" ? "PlayersOutOnLoan" : "AllYouthCandidates";
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club")},\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);
                        InteropReference effTeamCtx = _cachedTeamRef;
                        // [CRITICAL-3] AllYouthCandidates requires [team, human]; PlayersOutOnLoan uses club context
                        BindObjPropsWithContext(clubRef, new List<string> { propName }, 550, false, _cachedMgrRef, effTeamCtx, clubRef, (vals, _) =>
                        {
                            var list = vals.GetValueOrDefault(propName)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            LoadRichSquadFromList(list, _cachedMgrRef, effTeamCtx, clubRef, onDone);
                        });
                    });
                    return;
                }

                if (teamIndex.HasValue && teamIndex.Value >= 0)
                {
                    int wantedIdx = teamIndex.Value;
                    if (string.IsNullOrWhiteSpace(clubRefKey)
                        && _clubTeamsCacheSaveGuid == _saveGuid
                        && _clubTeamsCache.TryGetValue(wantedIdx, out var cachedTeam)
                        && cachedTeam != null)
                    {
                        BindObjPropsWithContext(cachedTeam, new List<string> { "Players" }, 550, false, _cachedMgrRef, cachedTeam, _cachedClubRef, (vals, _) =>
                        {
                            var list = vals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            LoadRichSquadFromList(list, _cachedMgrRef, cachedTeam, _cachedClubRef, onDone);
                        });
                        return;
                    }

                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club")},\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);
                        BindObjPropsWithContext(clubRef, new List<string> { "Teams" }, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teams = vals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (teams == null || wantedIdx < 0 || wantedIdx >= teams.Count)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Team index {wantedIdx} out of range")},\"players\":[]}}");
                                return;
                            }
                            if (string.IsNullOrWhiteSpace(clubRefKey))
                            {
                                _clubTeamsCache.Clear();
                                _clubTeamsCacheSaveGuid = _saveGuid;
                                for (int i = 0; i < teams.Count; i++)
                                {
                                    var tr = teams[i]?.Get()?.TryCast<InteropReference>();
                                    if (tr != null) _clubTeamsCache[i] = tr;
                                }
                            }
                            var targetTeam = teams[wantedIdx]?.Get()?.TryCast<InteropReference>();
                            if (targetTeam == null)
                            {
                                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                                return;
                            }
                            BindObjPropsWithContext(targetTeam, new List<string> { "Players" }, 550, false, _cachedMgrRef, targetTeam, clubRef, (tVals, __) =>
                            {
                                var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                LoadRichSquadFromList(list, _cachedMgrRef, targetTeam, clubRef, onDone);
                            });
                        });
                    });
                    return;
                }

                if (!string.IsNullOrWhiteSpace(clubRefKey))
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"players\":[]}}");
                            return;
                        }
                        BindObjPropsWithContext(clubRef, new List<string> { "MainTeam", "Teams" }, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teamRef = vals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            if (teamRef == null)
                            {
                                var teams = vals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (teams != null && teams.Count > 0)
                                    teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                            }
                            if (teamRef == null)
                            {
                                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                                return;
                            }
                            BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                            {
                                var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                LoadRichSquadFromList(list, _cachedMgrRef, teamRef, clubRef, onDone);
                            });
                        });
                    });
                    return;
                }

                if (_cachedTeamRef == null)
                {
                    onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                    return;
                }

                // [CRITICAL-3] Bind Team.Players with [human, team, club] sibling contexts!
                BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tVals, _) =>
                {
                    try
                    {
                        var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        LoadRichSquadFromList(list, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, onDone);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleSquad error: " + ex);
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"players\":[]}}");
                    }
                });
            });
        }

        private void LoadRichSquadFromList(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Action<string> onDone)
        {
            if (list == null || list.Count == 0)
            {
                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                return;
            }

            int count = list.Count;
            var items = new string[count];
            var props = new List<string>
            {
                "UniqueId", "Name", "NameSortOrder",
                "PlayerCurrentAbility", "PlayerPotentialAbility",
                "PositionCombinedString", "NaturalPositionShortString",
                "SquadNumber", "PreferredSquadNumber", "Height",
                "Age", "NationalityText",
                "Condition", "Sharpness", "Fatigue",
                "Morale", "MoraleString",
                "IsInjured", "SuspensionsCount",
                "ContextContractWeeklyWage", "TransferValueRange",
                "IsLoanIn", "PlayerWorldReputation", "IsGoalkeeper",
                "Regenerated", "IsPersonFemale",
                "FullContract", "CurrentInjury"
            };

            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishIfDone) =>
                {
                    InteropReference pref = null;
                    try { pref = list[idx]?.Get()?.TryCast<InteropReference>(); } catch { }
                    if (pref == null)
                    {
                        finishIfDone();
                        return;
                    }
                    CaptureSaveGuid(pref);

                    // [CRITICAL-3] Mount [human, team, club] so Morale/MoraleString, IsLoanIn, TransferValueRange, FullContract all open channels!
                    BindObjPropsWithContext(pref, props, 550, false, humanCtx, teamCtx, clubCtx, (vals, __) =>
                {
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                        string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"idx_{MiniJson.Num(idx)}");
                        CacheEntity(refKey, pref);
                        if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        string sortName = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                        if (string.IsNullOrEmpty(name)) name = sortName;

                        long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                        long pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                        long height = TvToLongOrDyn(vals.GetValueOrDefault("Height")) ?? 0;
                        long sqNum = TvToLong(vals.GetValueOrDefault("SquadNumber")) ?? 0;
                        if (sqNum <= 0)
                        {
                            long prefNum = TvToLong(vals.GetValueOrDefault("PreferredSquadNumber")) ?? 0;
                            if (prefNum > 0) sqNum = prefNum;
                        }
                        string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                        if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));

                        long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                        string nationality = TvToStr(vals.GetValueOrDefault("NationalityText"));
                        long condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                        long sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                        long fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                        long morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;
                        string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                        if (string.IsNullOrEmpty(moraleText)) moraleText = TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                        bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                        long suspensions = TvToLong(vals.GetValueOrDefault("SuspensionsCount")) ?? 0;
                        long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                        // [HIGH-6] TransferValueRange is a DynamicReference keyed by TransferValueRangeString
                        string valueRange = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                        bool isLoanIn = TvToBool(vals.GetValueOrDefault("IsLoanIn"));
                        long reputation = TvToLongOrDyn(vals.GetValueOrDefault("PlayerWorldReputation")) ?? 0;
                        bool isGoalkeeper = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));
                        bool isNewgen = TvToBool(vals.GetValueOrDefault("Regenerated"));
                        bool isFemale = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));

                        var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();

                        // [HIGH-6] CurrentInjury (PlayerInjuryReference) is a DynamicReference! Read InjuryDescription synchronously first.
                        string syncInjuryText = "";
                        InteropReference injuryRef = null;
                        if (isInjured)
                        {
                            var injTv = vals.GetValueOrDefault("CurrentInjury");
                            if (injTv != null && !injTv.IsNull)
                            {
                                try
                                {
                                    var injDyn = injTv.Get()?.TryCast<DynamicReference>();
                                    if (injDyn != null)
                                    {
                                        uint injDescId = GetCachedPropertyId("InjuryDescription");
                                        if (injDescId != 0 && injDyn.TryGetValue(injDescId, out var descTv) && descTv != null && !descTv.IsNull)
                                            syncInjuryText = TvToStrOrDyn(descTv);
                                        if (string.IsNullOrEmpty(syncInjuryText))
                                            syncInjuryText = TvToStrOrDyn(injTv);
                                    }
                                    else
                                    {
                                        injuryRef = injTv.Get()?.TryCast<InteropReference>();
                                    }
                                }
                                catch { }
                            }
                        }

                        Action<string, string> emitPlayer = (contractExpiry, injuryText) =>
                        {
                            var sb = new StringBuilder(384);
                            sb.Append("{");
                            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"sortName\":{MiniJson.Esc(sortName)},");
                            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                            sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                            sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                            sb.Append($"\"squadNumber\":{MiniJson.Num(sqNum)},");
                            sb.Append($"\"height\":{MiniJson.Num(height)},");
                            sb.Append($"\"age\":{MiniJson.Num(age)},");
                            sb.Append($"\"nationality\":{MiniJson.Esc(nationality)},");
                            sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                            sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                            sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                            sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                            sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                            sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                            sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                            sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                            sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                            sb.Append($"\"value\":{MiniJson.Esc(valueRange)},");
                            sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                            sb.Append($"\"isLoanIn\":{(isLoanIn ? "true" : "false")},");
                            sb.Append($"\"reputation\":{MiniJson.Num(reputation)},");
                            sb.Append($"\"isGoalkeeper\":{(isGoalkeeper ? "true" : "false")},");
                            sb.Append($"\"isNewgen\":{(isNewgen ? "true" : "false")},");
                            sb.Append($"\"isFemale\":{(isFemale ? "true" : "false")}");
                            sb.Append("}");
                            items[idx] = sb.ToString();
                            finishIfDone();
                        };

                        int subPending = (contractRef != null ? 1 : 0) + (injuryRef != null ? 1 : 0);
                        if (subPending == 0)
                        {
                            emitPlayer("", syncInjuryText);
                            return;
                        }

                        string expiryStr = "";
                        string injStr = syncInjuryText;
                        Action subDone = () =>
                        {
                            if (Interlocked.Decrement(ref subPending) == 0)
                                emitPlayer(expiryStr, injStr);
                        };

                        if (contractRef != null)
                        {
                            BindObjPropsWithContext(contractRef, new List<string> { "EndDateShortText" }, 220, false, humanCtx, teamCtx, clubCtx, (cv, ___) =>
                            {
                                try { expiryStr = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText")); } catch { }
                                subDone();
                            });
                        }
                        if (injuryRef != null)
                        {
                            BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, humanCtx, teamCtx, clubCtx, (iv, ___) =>
                            {
                                try { injStr = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                subDone();
                            });
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"LoadRichSquadFromList player[{idx}] error: {ex.Message}");
                        items[idx] = null;
                        finishIfDone();
                    }
                });
                },
                () =>
                {
                    var valid = items.Where(x => x != null).ToList();
                    onDone($"{{\"ok\":true,\"count\":{MiniJson.Num(valid.Count)},\"players\":[{string.Join(",", valid)}]}}");
                });
        }

        // [v6.3.2] 8 Native metadata props when RAM Turbo reads CA/PA/Rep + all 13 coaching attributes (16/24 props cut)
        private static readonly string[] StaffLiteMetaProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age", "NationalityText",
            "JobString", "ContextContractWeeklyWage", "IsNonPlayer"
        };

        private static List<string> BuildStaffFullPropList()
        {
            var props = new List<string>
            {
                "UniqueId", "Name", "NameSortOrder", "Age", "NationalityText",
                "JobString", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                "NonPlayerWorldReputation", "ContextContractWeeklyWage", "IsNonPlayer"
            };
            props.AddRange(CoachingAttrHelper.StaffCoachingProps);
            return props;
        }

        private (long uid, string json, bool isBoard, bool usedRam) BuildStaffParsedEntry(
            int idx,
            InteropReference pref,
            bool isBoard,
            Dictionary<string, TypedValue> vals,
            RamStaffCoachingSnapshot ramSnap)
        {
            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"staff_{MiniJson.Num(idx)}");
            CacheEntity(refKey, pref);
            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

            string name = TvToStr(vals.GetValueOrDefault("Name"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
            string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
            string job = TvToStr(vals.GetValueOrDefault("JobString"));
            long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

            long ca;
            long pa;
            long rep;
            int cAttacking, cDefending, cFitness, cGoalkeeping;
            int cTactical, cTechnical, cPossession, cSetPieces;
            int cDetermination, cDiscipline, cMotivating, cPeopleMgmt, cYoungsters;

            if (ramSnap != null)
            {
                ca = ramSnap.Ca;
                pa = ramSnap.Pa;
                rep = ramSnap.WorldReputation;
                cAttacking = ramSnap.Attacking;
                cDefending = ramSnap.Defending;
                cFitness = ramSnap.Fitness;
                cGoalkeeping = ramSnap.Goalkeeping;
                cTactical = ramSnap.Tactical;
                cTechnical = ramSnap.Technical;
                cPossession = ramSnap.Possession;
                cSetPieces = ramSnap.SetPieces;
                cDetermination = ramSnap.Determination;
                cDiscipline = ramSnap.Discipline;
                cMotivating = ramSnap.Motivating;
                cPeopleMgmt = ramSnap.PeopleManagement;
                cYoungsters = ramSnap.WorkingWithYoungsters;
            }
            else
            {
                ca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                pa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                rep = TvToLongOrDyn(vals.GetValueOrDefault("NonPlayerWorldReputation")) ?? 0;

                cAttacking = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Attacking")));
                cDefending = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Defending")));
                cFitness = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("CoachingFitness")));
                cGoalkeeping = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("GoalkeepingCoaching")));
                cTactical = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Tactical")));
                cTechnical = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Technical")));
                cPossession = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Possession")));
                cSetPieces = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("SetPieces")));
                cDetermination = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Determination")));
                cDiscipline = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Authority")));
                cMotivating = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Motivating")));
                cPeopleMgmt = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("PeopleManagement")));
                cYoungsters = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("WorkingWithYoungster")));
            }

            string coachingJson = CoachingAttrHelper.BuildCoachingJson(
                cAttacking, cDefending, cFitness, cGoalkeeping,
                cTactical, cTechnical, cPossession, cSetPieces,
                cDetermination, cDiscipline, cMotivating,
                cPeopleMgmt, cYoungsters);

            if (uid > 0 || !string.IsNullOrEmpty(name))
            {
                string json = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"age\":{MiniJson.Num(age)},\"nationality\":{MiniJson.Esc(nat)},\"job\":{MiniJson.Esc(job)},\"ca\":{MiniJson.Num(ca)},\"pa\":{MiniJson.Num(pa)},\"reputation\":{MiniJson.Num(rep)},\"wage\":{MiniJson.Num(wage)},\"isBoard\":{(isBoard ? "true" : "false")},\"coaching\":{coachingJson}}}";
                return (uid, json, isBoard, ramSnap != null);
            }
            return (0, null, isBoard, false);
        }

        // ==================== /api/staff ====================
        private void HandleStaff(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"staff\":[]}}"); return; }

            var sw = Stopwatch.StartNew();
            EnsureContextRefsThen(() =>
            {
                Action<InteropReference, InteropReference> loadStaffAndBoard = (teamRef, clubRef) =>
                {
                    var staffListRefs = new List<(InteropReference pref, bool isBoard)>();
                    int pendingSources = (teamRef != null ? 1 : 0) + (clubRef != null ? 1 : 0);
                    if (pendingSources == 0)
                    {
                        onDone("{\"ok\":true,\"count\":0,\"staff\":[]}");
                        return;
                    }

                    InteropReference effTeamCtx = teamRef ?? _cachedTeamRef;
                    InteropReference effClubCtx = clubRef ?? _cachedClubRef;

                    var listLock = new object();
                    Action sourceDone = () =>
                    {
                        if (Interlocked.Decrement(ref pendingSources) != 0) return;

                        List<(InteropReference pref, bool isBoard)> snapshot;
                        lock (listLock) snapshot = new List<(InteropReference, bool)>(staffListRefs);
                        if (snapshot.Count == 0)
                        {
                            onDone("{\"ok\":true,\"count\":0,\"staff\":[]}");
                            return;
                        }

                        bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                        var liteProps = useRamTurbo ? new List<string>(StaffLiteMetaProps) : null;
                        List<string> fullProps = useRamTurbo ? null : BuildStaffFullPropList();

                        var parsed = new (long uid, string json, bool isBoard, bool usedRam)[snapshot.Count];

                        BoundedAsyncWindow.Run(
                            snapshot.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (idx, completeItem) =>
                            {
                                var item = snapshot[idx];
                                CaptureSaveGuid(item.pref);
                                if (useRamTurbo)
                                {
                                    // [CRITICAL-3] JobString requires [team, human] sibling contexts!
                                    BindObjPropsWithContext(item.pref, liteProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                                    {
                                        bool handedOffToFallback = false;
                                        try
                                        {
                                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                            int dbIdx = ExtractCategoryDbIndex(item.pref, EntityCategory.Person);
                                            if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                                && _ramEngine.TryReadStaffCoachingRam(dbIdx, uid, out var ramSnap))
                                            {
                                                parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, vals, ramSnap);
                                            }
                                            else
                                            {
                                                var fallbackProps = fullProps ?? (fullProps = BuildStaffFullPropList());
                                                handedOffToFallback = true;
                                                BindObjPropsWithContext(item.pref, fallbackProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (fVals, __) =>
                                                {
                                                    try
                                                    {
                                                        parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, fVals, null);
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        Plugin.WriteLog($"HandleStaff fallback person[{idx}] error: {ex.Message}");
                                                    }
                                                    finally
                                                    {
                                                        completeItem();
                                                    }
                                                });
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            handedOffToFallback = false;
                                            Plugin.WriteLog($"HandleStaff person[{idx}] error: {ex.Message}");
                                        }
                                        finally
                                        {
                                            if (!handedOffToFallback)
                                                completeItem();
                                        }
                                    });
                                }
                                else
                                {
                                    // [CRITICAL-3] JobString requires [team, human] sibling contexts!
                                    BindObjPropsWithContext(item.pref, fullProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                                    {
                                        try
                                        {
                                            parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, vals, null);
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleStaff person[{idx}] error: {ex.Message}");
                                        }
                                        finally
                                        {
                                            completeItem();
                                        }
                                    });
                                }
                            },
                            () =>
                            {
                                sw.Stop();
                                var seenUids = new HashSet<long>();
                                var deduped = new List<string>(parsed.Length);
                                int finalRamHits = 0;
                                // Prefer board flag if same person appears in both StaffAllList and BoardMembers
                                var boardUids = new HashSet<long>();
                                for (int j = 0; j < parsed.Length; j++)
                                {
                                    if (parsed[j].json != null && parsed[j].isBoard && parsed[j].uid > 0)
                                        boardUids.Add(parsed[j].uid);
                                }
                                for (int j = 0; j < parsed.Length; j++)
                                {
                                    var p = parsed[j];
                                    if (p.json == null) continue;
                                    if (p.uid > 0)
                                    {
                                        if (boardUids.Contains(p.uid) && !p.isBoard) continue;
                                        if (!seenUids.Add(p.uid)) continue;
                                    }
                                    deduped.Add(p.json);
                                    if (p.usedRam) finalRamHits++;
                                }
                                string ramJson = $"{{\"used\":{(finalRamHits > 0 ? "true" : "false")},\"ramHits\":{MiniJson.Num(finalRamHits)},\"total\":{MiniJson.Num(deduped.Count)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)}}}";
                                onDone($"{{\"ok\":true,\"count\":{MiniJson.Num(deduped.Count)},\"ramTurbo\":{ramJson},\"staff\":[{string.Join(",", deduped)}]}}");
                            });
                    };

                    if (teamRef != null)
                    {
                        BindObjPropsWithContext(teamRef, new List<string> { "StaffAllList" }, 500, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                        {
                            try
                            {
                                var list = vals.GetValueOrDefault("StaffAllList")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list != null)
                                {
                                    lock (listLock)
                                    {
                                        for (int i = 0; i < list.Count; i++)
                                        {
                                            var pr = list[i]?.Get()?.TryCast<InteropReference>();
                                            if (pr != null) staffListRefs.Add((pr, false));
                                        }
                                    }
                                }
                            }
                            catch (Exception ex) { Plugin.WriteLog("HandleStaff StaffAllList error: " + ex.Message); }
                            finally { sourceDone(); }
                        });
                    }

                    if (clubRef != null)
                    {
                        BindObjPropsWithContext(clubRef, new List<string> { "BoardMembers" }, 500, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                        {
                            try
                            {
                                var list = vals.GetValueOrDefault("BoardMembers")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list != null)
                                {
                                    lock (listLock)
                                    {
                                        for (int i = 0; i < list.Count; i++)
                                        {
                                            var pr = list[i]?.Get()?.TryCast<InteropReference>();
                                            if (pr != null) staffListRefs.Add((pr, true));
                                        }
                                    }
                                }
                            }
                            catch (Exception ex) { Plugin.WriteLog("HandleStaff BoardMembers error: " + ex.Message); }
                            finally { sourceDone(); }
                        });
                    }
                };

                if (!string.IsNullOrWhiteSpace(clubRefKey))
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"count\":0,\"staff\":[]}}");
                            return;
                        }
                        BindObjPropsWithContext(clubRef, new List<string> { "MainTeam" }, 450, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teamRef = vals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            loadStaffAndBoard(teamRef, clubRef);
                        });
                    });
                    return;
                }

                loadStaffAndBoard(_cachedTeamRef, _cachedClubRef);
            });
        }

        // ==================== /api/nations ====================
        private void HandleNations(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"nations\":[]}}"); return; }

            EnsureSaveGuidThen(() =>
            {
                if (_nationsCacheJson != null && _nationsCacheSaveGuid == _saveGuid)
                {
                    onDone(_nationsCacheJson);
                    return;
                }

                if (_nationsInFlight != null)
                {
                    _nationsInFlight.Add(onDone);
                    return;
                }
                _nationsInFlight = new List<Action<string>> { onDone };

                Action<string> completeAllNations = json =>
                {
                    var waiters = _nationsInFlight;
                    _nationsInFlight = null;
                    if (waiters != null)
                    {
                        for (int w = 0; w < waiters.Count; w++)
                        {
                            try { waiters[w](json); } catch { }
                        }
                    }
                };

                int targetSaveGuid = _saveGuid;
                int targetSaveGen = Volatile.Read(ref _saveGeneration);
                var results = new string[NationScanCount];
                // [HIGH-5] NationReference does NOT accept "Reputation" (omitting eliminates 420ms timeout stall per nation!)
                var props = new List<string> { "UniqueId", "Name", "ShortName", "ThreeLetterName" };

                Action<int> runWave = null;
                runWave = waveStart =>
                {
                    if (Volatile.Read(ref _saveGeneration) != targetSaveGen)
                    {
                        completeAllNations("{\"ok\":false,\"error\":\"Save changed during nations scan\",\"count\":0,\"nations\":[]}");
                        return;
                    }

                    if (waveStart >= NationScanCount)
                    {
                        var valid = results.Where(x => x != null).ToList();
                        string json = $"{{\"ok\":true,\"saveGuid\":{MiniJson.Num(targetSaveGuid)},\"count\":{MiniJson.Num(valid.Count)},\"nations\":[{string.Join(",", valid)}]}}";
                        if (Volatile.Read(ref _saveGeneration) == targetSaveGen && _saveGuid == targetSaveGuid)
                        {
                            _nationsCacheJson = json;
                            _nationsCacheSaveGuid = targetSaveGuid;
                        }
                        completeAllNations(json);
                        return;
                    }

                    int waveEnd = Math.Min(NationScanCount, waveStart + NationScanBatchSize);
                    int waveRem = waveEnd - waveStart;

                    Action itemDone = () =>
                    {
                        if (Interlocked.Decrement(ref waveRem) == 0)
                            runWave(waveEnd);
                    };

                    for (int idx = waveStart; idx < waveEnd; idx++)
                    {
                        int dbIdx = idx;
                        InteropReference nRef;
                        try { nRef = CreateDbRef(EntityCategory.Nation, dbIdx); }
                        catch
                        {
                            itemDone();
                            continue;
                        }

                        BindObjProps(nRef, props, 420, false, (vals, _) =>
                        {
                            try
                            {
                                long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                string name = TvToStr(vals.GetValueOrDefault("Name"));
                                if (uid > 0 && !string.IsNullOrEmpty(name))
                                {
                                    string shortName = TvToStr(vals.GetValueOrDefault("ShortName"));
                                    if (string.IsNullOrEmpty(shortName)) shortName = name;
                                    string threeLetter = TvToStr(vals.GetValueOrDefault("ThreeLetterName"));
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Nation, uid, dbIdx);
                                    results[dbIdx] = $"{{\"dbIndex\":{MiniJson.Num(dbIdx)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"shortName\":{MiniJson.Esc(shortName)},\"threeLetter\":{MiniJson.Esc(threeLetter)},\"reputation\":0,\"refKey\":{MiniJson.Esc(refKey)}}}";
                                }
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleNations[{dbIdx}] error: {ex.Message}");
                            }
                            finally
                            {
                                itemDone();
                            }
                        });
                    }
                };

                runWave(0);
            }, guidErr =>
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"count\":0,\"nations\":[]}}");
            });
        }

        // ==================== /api/viewed ====================
        private void HandleViewed(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }
            BindPathAsync("IGE.IGEObject", 450, false, (_, tv) =>
            {
                try
                {
                    var rawRef = tv?.Get()?.TryCast<InteropReference>();
                    if (rawRef == null) { onDone("{\"found\":false}"); return; }
                    CaptureSaveGuid(rawRef);

                    UnwrapTeamRefIfNeeded(rawRef, iref =>
                    {
                        try
                        {
                            CaptureSaveGuid(iref);
                            EntityCategory cat = DetectEntityCategory(iref);
                            List<string> props;
                            switch (cat)
                            {
                                case EntityCategory.Club:
                                    props = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget" };
                                    break;
                                case EntityCategory.Competition:
                                case EntityCategory.NationalTeam:
                                    props = new List<string> { "UniqueId", "Name", "Reputation" };
                                    break;
                                case EntityCategory.Nation:
                                    // [HIGH-5] NationReference does NOT accept "Reputation"
                                    props = new List<string> { "UniqueId", "Name" };
                                    break;
                                case EntityCategory.Person:
                                    props = new List<string> { "UniqueId", "Name", "NameSortOrder", "PlayerCurrentAbility", "PlayerPotentialAbility", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility" };
                                    break;
                                default:
                                    props = new List<string> { "UniqueId", "Name" };
                                    break;
                            }

                            BindObjProps(iref, props, 450, false, (vals, __) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int dbIdx = ExtractCategoryDbIndex(iref, cat);
                                    string refKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                    CacheEntity(refKey, iref);
                                    if (uid > 0) CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", iref);

                                    string name = TvToStr(vals.GetValueOrDefault("Name"));
                                    if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

                                    if (cat == EntityCategory.Club)
                                    {
                                        onDone($"{{\"found\":true,\"kind\":\"club\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0)},\"balance\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("OverallBalance")) ?? 0)},\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("TransferBudget")) ?? 0)}}}");
                                    }
                                    else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
                                    {
                                        string kindStr = RefKeyHelper.CategoryKindString(cat);
                                        onDone($"{{\"found\":true,\"kind\":{MiniJson.Esc(kindStr)},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0)}}}");
                                    }
                                    else if (cat == EntityCategory.Person)
                                    {
                                        long pca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                        long ppa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                        long nca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                        long npa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                        bool isPlayer = IsPlayerAbilities(pca, ppa);
                                        onDone($"{{\"found\":true,\"kind\":{(isPlayer ? "\"player\"" : "\"staff\"")},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"ca\":{MiniJson.Num(isPlayer ? pca : nca)},\"pa\":{MiniJson.Num(isPlayer ? ppa : npa)}}}");
                                    }
                                    else
                                    {
                                        onDone($"{{\"found\":true,\"kind\":\"other\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)}}}");
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleViewed props error: " + ex.Message);
                                    onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleViewed unwrapped error: " + ex.Message);
                            onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    });
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleViewed error: " + ex.Message);
                    onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }
    }
}
