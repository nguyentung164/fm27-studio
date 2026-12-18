using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed partial class BridgeController
    {
        private static readonly string[] FixtureCollectionPropNames = new[]
        {
            "CurrentFixtures",
            "FixtureListElements",
            "FixtureList",
            "FixtureGroups",
            "CompAndFixtures",
            "UpcomingFixtures",
            "NextFixtures",
            "FutureFixtures",
            "Fixtures",
            "Schedule",
            "Calendar",
            "NextFixtureListElement",
            "NextFixture",
            "NextClubFixture"
        };

        private static readonly string[] FixtureDetailProps = new[]
        {
            "UniqueId",
            "FixtureID",
            "Date",
            "FixtureDate",
            "MatchDate",
            "FixtureDateDistanceInDays",
            "CompetitionName",
            "Competition",
            "HomeTeam",
            "AwayTeam",
            "HomeTeamName",
            "AwayTeamName",
            "Opponent",
            "OpponentName",
            "FixtureName",
            "FixtureNameNoComp",
            "Venue",
            "IsHome",
            "HomeScore",
            "AwayScore",
            "IsPlayed",
            "FixtureHasResult",
            "Importance",
            "FixtureImportanceReason",
            "StageName"
        };

        private static readonly string[] FixtureSquadReadinessProps = new[]
        {
            "UniqueId",
            "Name",
            "NameSortOrder",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "IsGoalkeeper",
            "PlayerCurrentAbility",
            "PlayerPotentialAbility",
            "Condition",
            "Sharpness",
            "Fatigue",
            "InjuryProneness",
            "IsInjured",
            "CurrentInjury",
            "BansOverview",
            "BanOverviewDefault"
        };

        private static readonly string[] FixtureOpponentProps = new[]
        {
            "UniqueId",
            "Name",
            "ShortName",
            "Reputation",
            "Club",
            "ParentClub"
        };

        private static readonly string[] FixtureClubSummaryProps = new[]
        {
            "UniqueId",
            "Name",
            "ShortName",
            "Reputation"
        };

        private sealed class ParsedFixtureRow
        {
            public int OrderIndex;
            public string Id;
            public string DateIso;
            public System.DateTime? ParsedDate;
            public string Competition;
            public string Stage;
            public string OpponentName;
            public string OpponentRefKey;
            public long OpponentUid;
            public long OpponentRep;
            public bool IsHome;
            public bool IsPlayed;
            public string Score;
            public long Importance;
            public int DaysRestFromPrev;
            public int Difficulty;
        }

        // ==================== /api/club/fixtures (v6.0 Fixture Planner & Rotation) ====================
        private void HandleFixtures(string clubRefKey, int limit, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> safeDone = payload =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                {
                    try { onDone(payload); }
                    catch (Exception ex) { Plugin.WriteLog("HandleFixtures onDone error: " + ex.Message); }
                }
            };

            try
            {
                int maxFixtures = Math.Clamp(limit, 1, 20);
                if (!EnsureSubsystems(out var err))
                {
                    safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"clubName\":\"\",\"gameDate\":\"\",\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    EnsureGameDateIsoThen(gameDate =>
                    {
                        ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                        {
                            try
                            {
                                if (clubRef == null)
                                {
                                    safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
                                    return;
                                }

                                CaptureSaveGuid(clubRef);
                                bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);

                                var clubProps = new List<string>
                                {
                                    "Name", "ShortName", "UniqueId", "Reputation", "MainTeam", "Teams"
                                };
                                clubProps.AddRange(FixtureCollectionPropNames);

                                BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                                {
                                    try
                                    {
                                        string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                                        string clubShortName = TvToStr(cVals.GetValueOrDefault("ShortName"));
                                        long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;

                                        InteropReference teamRef = null;
                                        try { teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>(); } catch { }
                                        if (teamRef == null)
                                        {
                                            try
                                            {
                                                var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                if (teams != null && teams.Count > 0)
                                                    teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                                            }
                                            catch { }
                                        }
                                        if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

                                        var clubFixtureRefs = ExtractFixtureRefsFromDict(cVals);

                                        if (teamRef == null)
                                        {
                                            ResolveFixtureListThen(
                                                clubFixtureRefs,
                                                clubRef,
                                                null,
                                                clubName,
                                                clubShortName,
                                                clubUid,
                                                gameDate ?? "",
                                                maxFixtures,
                                                fixturesJson =>
                                                {
                                                    safeDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":{MiniJson.Num(fixturesJson.Count)},\"fixtures\":[{string.Join(",", fixturesJson)}],\"squadReadiness\":[]}}");
                                                });
                                            return;
                                        }

                                        var teamProps = new List<string>
                                        {
                                            "Name", "UniqueId", "Players"
                                        };
                                        teamProps.AddRange(FixtureCollectionPropNames);

                                        BindObjPropsWithContext(teamRef, teamProps, 1000, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                                        {
                                            try
                                            {
                                                string teamName = TvToStr(tVals.GetValueOrDefault("Name"));
                                                string effectiveClubName = !string.IsNullOrEmpty(clubName) ? clubName : teamName;

                                                var teamFixtureRefs = ExtractFixtureRefsFromDict(tVals);
                                                var combinedFixtureRefs = teamFixtureRefs.Count > 0 ? teamFixtureRefs : clubFixtureRefs;

                                                Il2CppSystem.Collections.Generic.List<TypedValue> playerList = null;
                                                try { playerList = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }

                                                List<string> readyFixtures = new List<string>();
                                                List<string> readySquad = new List<string>();
                                                int branchesPending = 2;

                                                Action finishBranch = () =>
                                                {
                                                    if (Interlocked.Decrement(ref branchesPending) == 0)
                                                    {
                                                        var sb = new StringBuilder(2048);
                                                        sb.Append("{\"ok\":true,");
                                                        sb.Append($"\"clubName\":{MiniJson.Esc(effectiveClubName)},");
                                                        sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");
                                                        sb.Append($"\"count\":{MiniJson.Num(readyFixtures.Count)},");
                                                        sb.Append($"\"fixtures\":[{string.Join(",", readyFixtures)}],");
                                                        sb.Append($"\"squadReadiness\":[{string.Join(",", readySquad)}]");
                                                        sb.Append("}");
                                                        safeDone(sb.ToString());
                                                    }
                                                };

                                                ResolveFixtureListThen(
                                                    combinedFixtureRefs,
                                                    clubRef,
                                                    teamRef,
                                                    effectiveClubName,
                                                    clubShortName,
                                                    clubUid,
                                                    gameDate ?? "",
                                                    maxFixtures,
                                                    fixtureJsons =>
                                                    {
                                                        readyFixtures = fixtureJsons ?? new List<string>();
                                                        finishBranch();
                                                    });

                                                if (playerList != null && playerList.Count > 0)
                                                {
                                                    ResolveSquadReadinessThen(
                                                        playerList,
                                                        teamRef,
                                                        clubRef,
                                                        squadJsons =>
                                                        {
                                                            readySquad = squadJsons ?? new List<string>();
                                                            finishBranch();
                                                        });
                                                }
                                                else
                                                {
                                                    ResolveTeamPlayersListThen(teamRef, clubRef, fbList =>
                                                    {
                                                        ResolveSquadReadinessThen(
                                                            fbList,
                                                            teamRef,
                                                            clubRef,
                                                            squadJsons =>
                                                            {
                                                                readySquad = squadJsons ?? new List<string>();
                                                                finishBranch();
                                                            });
                                                    });
                                                }
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog("HandleFixtures team callback error: " + ex);
                                                safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
                                            }
                                        });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("HandleFixtures club callback error: " + ex);
                                        safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleFixtures resolve club error: " + ex);
                                safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
                            }
                        });
                    });
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleFixtures top-level error: " + ex);
                safeDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":\"\",\"gameDate\":\"\",\"count\":0,\"fixtures\":[],\"squadReadiness\":[]}}");
            }
        }

        private static List<InteropReference> ExtractFixtureRefsFromDict(Dictionary<string, TypedValue> vals)
        {
            var result = new List<InteropReference>();
            if (vals == null) return result;

            for (int p = 0; p < FixtureCollectionPropNames.Length; p++)
            {
                string propName = FixtureCollectionPropNames[p];
                var tv = vals.GetValueOrDefault(propName);
                if (tv == null || tv.IsNull) continue;

                try
                {
                    var tvList = tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (tvList != null && tvList.Count > 0)
                    {
                        int cap = Math.Min(tvList.Count, 48);
                        for (int i = 0; i < cap; i++)
                        {
                            try
                            {
                                var itemRef = tvList[i]?.Get()?.TryCast<InteropReference>();
                                if (itemRef != null) result.Add(itemRef);
                            }
                            catch { }
                        }
                        if (result.Count > 0) return result;
                    }
                }
                catch { }

                try
                {
                    var refList = tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<InteropReference>>();
                    if (refList != null && refList.Count > 0)
                    {
                        int cap = Math.Min(refList.Count, 48);
                        for (int i = 0; i < cap; i++)
                        {
                            try
                            {
                                var itemRef = refList[i];
                                if (itemRef != null) result.Add(itemRef);
                            }
                            catch { }
                        }
                        if (result.Count > 0) return result;
                    }
                }
                catch { }

                try
                {
                    var singleRef = tv.Get()?.TryCast<InteropReference>();
                    if (singleRef != null)
                    {
                        result.Add(singleRef);
                        return result;
                    }
                }
                catch { }
            }

            return result;
        }

        private void ResolveSquadReadinessThen(
            Il2CppSystem.Collections.Generic.List<TypedValue> playerList,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>> onReady)
        {
            try
            {
                int rawCount = playerList != null ? playerList.Count : 0;
                int count = ClubAuditHelper.ClampPlayerCount(rawCount);
                if (count == 0)
                {
                    onReady(new List<string>());
                    return;
                }

                var items = new string[count];
                var pProps = new List<string>(FixtureSquadReadinessProps);

                BoundedAsyncWindow.Run(
                    count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishOne) =>
                    {
                        InteropReference pref = null;
                        try { pref = playerList[idx]?.Get()?.TryCast<InteropReference>(); } catch { }
                        if (pref == null)
                        {
                            finishOne();
                            return;
                        }

                        CaptureSaveGuid(pref);
                        BindObjPropsWithContext(pref, pProps, 700, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                    {
                        try
                        {
                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"fixp_{MiniJson.Num(idx)}");
                            CacheEntity(refKey, pref);
                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                            string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                            bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                            long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                            long pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                            long condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                            long sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                            long fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                            int injuryProneness = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")));
                            bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                            long suspensions = ExtractActiveSuspensionCount(vals);

                            InteropReference injuryRef = null;
                            string syncInjText = isInjured
                                ? ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out injuryRef)
                                : "";

                            Action<string> emitPlayer = injText =>
                            {
                                var sb = new StringBuilder(384);
                                sb.Append("{");
                                sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                sb.Append($"\"name\":{MiniJson.Esc(name ?? "")},");
                                sb.Append($"\"position\":{MiniJson.Esc(pos ?? "")},");
                                sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                sb.Append($"\"age\":{MiniJson.Num(age)},");
                                sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                sb.Append($"\"injuryProneness\":{MiniJson.Num(injuryProneness)},");
                                sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                                sb.Append($"\"injuryText\":{MiniJson.Esc(injText ?? "")},");
                                sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)}");
                                sb.Append("}");
                                items[idx] = sb.ToString();
                                finishOne();
                            };

                            if (injuryRef != null)
                            {
                                BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, _cachedMgrRef, teamRef, clubRef, (iv, __) =>
                                {
                                    string resolvedInj = syncInjText;
                                    try
                                    {
                                        string desc = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription"));
                                        if (!string.IsNullOrEmpty(desc)) resolvedInj = desc;
                                    }
                                    catch { }
                                    emitPlayer(resolvedInj);
                                });
                            }
                            else
                            {
                                emitPlayer(syncInjText);
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"HandleFixtures player[{idx}] error: {ex.Message}");
                            items[idx] = null;
                            finishOne();
                        }
                    });
                    },
                    () =>
                    {
                        var valid = new List<string>(count);
                        for (int k = 0; k < items.Length; k++)
                        {
                            if (items[k] != null) valid.Add(items[k]);
                        }
                        onReady(valid);
                    });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleFixtures squad readiness error: " + ex.Message);
                onReady(new List<string>());
            }
        }

        private void ResolveFixtureListThen(
            List<InteropReference> fixtureRefs,
            InteropReference clubRef,
            InteropReference teamRef,
            string ownClubName,
            string ownClubShortName,
            long ownClubUid,
            string gameDateIso,
            int maxFixtures,
            Action<List<string>> onReady)
        {
            try
            {
                if (fixtureRefs == null || fixtureRefs.Count == 0)
                {
                    onReady(new List<string>());
                    return;
                }

                int inspectCount = Math.Min(fixtureRefs.Count, 48);
                var parsedRows = new ParsedFixtureRow[inspectCount];
                int rem = inspectCount;
                var fProps = new List<string>(FixtureDetailProps);

                Action finishFixture = () =>
                {
                    if (Interlocked.Decrement(ref rem) == 0)
                    {
                        try
                        {
                            var finalJsons = FinalizeFixturesToJson(parsedRows, gameDateIso, maxFixtures);
                            onReady(finalJsons);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleFixtures finalize error: " + ex.Message);
                            onReady(new List<string>());
                        }
                    }
                };

                for (int i = 0; i < inspectCount; i++)
                {
                    int idx = i;
                    var fref = fixtureRefs[i];
                    if (fref == null)
                    {
                        finishFixture();
                        continue;
                    }

                    BindObjPropsWithContext(fref, fProps, 450, false, _cachedMgrRef, teamRef ?? _cachedTeamRef, clubRef, (fv, _) =>
                    {
                        try
                        {
                            string rawDate = ExtractFirstDateString(fv);
                            string isoDate = "";
                            System.DateTime? parsedDt = null;
                            if (!string.IsNullOrEmpty(rawDate))
                            {
                                if (GameDateFormatHelper.TryParseToIsoDate(rawDate, out string parsedIso))
                                {
                                    isoDate = parsedIso;
                                    if (TryParseIsoYmd(parsedIso, out var dt)) parsedDt = dt;
                                }
                                else
                                {
                                    isoDate = rawDate;
                                }
                            }

                            long fixUid = TvToLong(fv.GetValueOrDefault("UniqueId")) ?? 0;
                            string compName = TvToStrOrDyn(fv.GetValueOrDefault("CompetitionName"));
                            InteropReference compRef = null;
                            try { compRef = fv.GetValueOrDefault("Competition")?.Get()?.TryCast<InteropReference>(); } catch { }
                            if (string.IsNullOrEmpty(compName))
                                compName = TvToStrOrDyn(fv.GetValueOrDefault("Competition"));

                            string stageName = TvToStrOrDyn(fv.GetValueOrDefault("StageName"));

                            string homeName = TvToStrOrDyn(fv.GetValueOrDefault("HomeTeamName"));
                            string awayName = TvToStrOrDyn(fv.GetValueOrDefault("AwayTeamName"));
                            string directOppName = TvToStrOrDyn(fv.GetValueOrDefault("OpponentName"));

                            InteropReference homeRef = null;
                            InteropReference awayRef = null;
                            InteropReference directOppRef = null;
                            try { homeRef = fv.GetValueOrDefault("HomeTeam")?.Get()?.TryCast<InteropReference>(); } catch { }
                            try { awayRef = fv.GetValueOrDefault("AwayTeam")?.Get()?.TryCast<InteropReference>(); } catch { }
                            try { directOppRef = fv.GetValueOrDefault("Opponent")?.Get()?.TryCast<InteropReference>(); } catch { }

                            if (string.IsNullOrEmpty(homeName) && homeRef == null)
                                homeName = TvToStrOrDyn(fv.GetValueOrDefault("HomeTeam"));
                            if (string.IsNullOrEmpty(awayName) && awayRef == null)
                                awayName = TvToStrOrDyn(fv.GetValueOrDefault("AwayTeam"));
                            if (string.IsNullOrEmpty(directOppName) && directOppRef == null)
                                directOppName = TvToStrOrDyn(fv.GetValueOrDefault("Opponent"));

                            bool isHome = DetermineIsHome(
                                fv.GetValueOrDefault("IsHome"),
                                TvToStrOrDyn(fv.GetValueOrDefault("Venue")),
                                homeName,
                                awayName,
                                ownClubName,
                                ownClubShortName);

                            string oppName = !string.IsNullOrEmpty(directOppName)
                                ? directOppName
                                : (isHome ? awayName : homeName);
                            if (string.IsNullOrEmpty(oppName))
                                oppName = TvToStrOrDyn(fv.GetValueOrDefault("FixtureNameNoComp"));
                            if (string.IsNullOrEmpty(oppName))
                                oppName = TvToStrOrDyn(fv.GetValueOrDefault("FixtureName"));

                            InteropReference oppRef = directOppRef ?? (isHome ? awayRef : homeRef);

                            bool isPlayed = TvToBool(fv.GetValueOrDefault("IsPlayed"))
                                || TvToBool(fv.GetValueOrDefault("FixtureHasResult"));
                            long? hScore = TvToLong(fv.GetValueOrDefault("HomeScore"));
                            long? aScore = TvToLong(fv.GetValueOrDefault("AwayScore"));
                            string score = (isPlayed && hScore.HasValue && aScore.HasValue && hScore.Value >= 0 && aScore.Value >= 0)
                                ? $"{MiniJson.Num(hScore.Value)}-{MiniJson.Num(aScore.Value)}"
                                : "";

                            long importance = TvToLongOrDyn(fv.GetValueOrDefault("Importance")) ?? 0;

                            var row = new ParsedFixtureRow
                            {
                                OrderIndex = idx,
                                Id = fixUid > 0 ? $"fix_{MiniJson.Num(fixUid)}" : $"fix_{MiniJson.Num(idx)}_{isoDate}",
                                DateIso = isoDate,
                                ParsedDate = parsedDt,
                                Competition = compName ?? "",
                                Stage = stageName ?? "",
                                OpponentName = oppName ?? "",
                                OpponentRefKey = "",
                                OpponentUid = 0,
                                OpponentRep = 0,
                                IsHome = isHome,
                                IsPlayed = isPlayed,
                                Score = score,
                                Importance = importance,
                                DaysRestFromPrev = -1,
                                Difficulty = 3
                            };

                            bool bindBothTeams = directOppRef == null && homeRef != null && awayRef != null;
                            bool needOppBind = !bindBothTeams && oppRef != null;
                            bool needCompBind = compRef != null && string.IsNullOrEmpty(row.Competition);
                            int subRem = (bindBothTeams ? 2 : (needOppBind ? 1 : 0)) + (needCompBind ? 1 : 0);

                            if (subRem == 0)
                            {
                                row.OpponentName = ResolveOpponentFromFixtureName(row.OpponentName, ownClubName, ownClubShortName);
                                parsedRows[idx] = row;
                                finishFixture();
                                return;
                            }

                            string boundHomeName = homeName ?? "", boundHomeRefKey = "";
                            long boundHomeUid = 0, boundHomeRep = 0;
                            string boundAwayName = awayName ?? "", boundAwayRefKey = "";
                            long boundAwayUid = 0, boundAwayRep = 0;

                            Action subDone = () =>
                            {
                                if (Interlocked.Decrement(ref subRem) == 0)
                                {
                                    if (bindBothTeams)
                                    {
                                        var resolved = ResolveFixtureTeams(
                                            ownClubName, ownClubShortName, ownClubUid,
                                            boundHomeName, boundHomeUid, boundHomeRefKey, boundHomeRep,
                                            boundAwayName, boundAwayUid, boundAwayRefKey, boundAwayRep,
                                            row.IsHome);
                                        row.IsHome = resolved.isHome;
                                        if (!string.IsNullOrEmpty(resolved.oppName)) row.OpponentName = resolved.oppName;
                                        row.OpponentRefKey = resolved.oppRefKey ?? "";
                                        row.OpponentUid = resolved.oppUid;
                                        row.OpponentRep = resolved.oppRep;
                                    }
                                    else if (IsOwnClubMatch(row.OpponentName, row.OpponentUid, ownClubName, ownClubShortName, ownClubUid))
                                    {
                                        row.IsHome = !row.IsHome;
                                        string altName = row.IsHome ? awayName : homeName;
                                        row.OpponentName = !string.IsNullOrEmpty(altName)
                                            ? altName
                                            : ResolveOpponentFromFixtureName(
                                                TvToStrOrDyn(fv.GetValueOrDefault("FixtureNameNoComp")),
                                                ownClubName, ownClubShortName);
                                        row.OpponentUid = 0;
                                        row.OpponentRefKey = "";
                                        row.OpponentRep = 0;
                                    }
                                    row.OpponentName = ResolveOpponentFromFixtureName(row.OpponentName, ownClubName, ownClubShortName);
                                    parsedRows[idx] = row;
                                    finishFixture();
                                }
                            };

                            if (needCompBind)
                            {
                                try
                                {
                                    BindObjPropsWithContext(compRef, new List<string> { "Name", "ShortName" }, 220, false, _cachedMgrRef, teamRef ?? _cachedTeamRef, clubRef, (cv, __) =>
                                    {
                                        try
                                        {
                                            string cName = TvToStr(cv.GetValueOrDefault("Name"));
                                            if (string.IsNullOrEmpty(cName)) cName = TvToStr(cv.GetValueOrDefault("ShortName"));
                                            if (!string.IsNullOrEmpty(cName)) row.Competition = cName;
                                        }
                                        catch { }
                                        subDone();
                                    });
                                }
                                catch
                                {
                                    subDone();
                                }
                            }

                            if (bindBothTeams)
                            {
                                ResolveOpponentMetadataThen(homeRef, teamRef ?? _cachedTeamRef, clubRef, idx * 2, (hName, hRefKey, hUid, hRep) =>
                                {
                                    if (!string.IsNullOrEmpty(hName)) boundHomeName = hName;
                                    boundHomeRefKey = hRefKey ?? "";
                                    boundHomeUid = hUid;
                                    boundHomeRep = hRep;
                                    subDone();
                                });
                                ResolveOpponentMetadataThen(awayRef, teamRef ?? _cachedTeamRef, clubRef, idx * 2 + 1, (aName, aRefKey, aUid, aRep) =>
                                {
                                    if (!string.IsNullOrEmpty(aName)) boundAwayName = aName;
                                    boundAwayRefKey = aRefKey ?? "";
                                    boundAwayUid = aUid;
                                    boundAwayRep = aRep;
                                    subDone();
                                });
                            }
                            else if (needOppBind)
                            {
                                ResolveOpponentMetadataThen(oppRef, teamRef ?? _cachedTeamRef, clubRef, idx, (oName, oRefKey, oUid, oRep) =>
                                {
                                    if (!string.IsNullOrEmpty(oName)) row.OpponentName = oName;
                                    if (!string.IsNullOrEmpty(oRefKey)) row.OpponentRefKey = oRefKey;
                                    if (oUid > 0) row.OpponentUid = oUid;
                                    if (oRep > 0) row.OpponentRep = oRep;
                                    subDone();
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"HandleFixtures fixture[{idx}] error: {ex.Message}");
                            parsedRows[idx] = null;
                            finishFixture();
                        }
                    });
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleFixtures fixture list error: " + ex.Message);
                onReady(new List<string>());
            }
        }

        internal static bool IsOwnClubMatch(
            string candidateName,
            long candidateUid,
            string ownClubName,
            string ownClubShortName,
            long ownClubUid)
        {
            if (ownClubUid > 0 && candidateUid > 0 && candidateUid == ownClubUid)
                return true;
            if (string.IsNullOrWhiteSpace(candidateName)) return false;
            string c = candidateName.Trim();
            if (!string.IsNullOrWhiteSpace(ownClubName) && string.Equals(c, ownClubName.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;
            if (!string.IsNullOrWhiteSpace(ownClubShortName) && string.Equals(c, ownClubShortName.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;
            return false;
        }

        internal static (bool isHome, string oppName, string oppRefKey, long oppUid, long oppRep) ResolveFixtureTeams(
            string ownClubName,
            string ownClubShortName,
            long ownClubUid,
            string homeName,
            long homeUid,
            string homeRefKey,
            long homeRep,
            string awayName,
            long awayUid,
            string awayRefKey,
            long awayRep,
            bool fallbackIsHome)
        {
            bool homeIsOwn = IsOwnClubMatch(homeName, homeUid, ownClubName, ownClubShortName, ownClubUid);
            bool awayIsOwn = IsOwnClubMatch(awayName, awayUid, ownClubName, ownClubShortName, ownClubUid);

            if (homeIsOwn && !awayIsOwn)
                return (true, awayName ?? "", awayRefKey ?? "", awayUid, awayRep);
            if (awayIsOwn && !homeIsOwn)
                return (false, homeName ?? "", homeRefKey ?? "", homeUid, homeRep);

            if (fallbackIsHome)
                return (true, awayName ?? "", awayRefKey ?? "", awayUid, awayRep);
            return (false, homeName ?? "", homeRefKey ?? "", homeUid, homeRep);
        }

        internal static string ResolveOpponentFromFixtureName(
            string rawName,
            string ownClubName,
            string ownClubShortName)
        {
            if (string.IsNullOrWhiteSpace(rawName)) return "";
            string s = rawName.Trim();
            string[] seps = new[] { " vs ", " v ", " - ", " – " };
            for (int i = 0; i < seps.Length; i++)
            {
                int idx = s.IndexOf(seps[i], StringComparison.OrdinalIgnoreCase);
                if (idx > 0)
                {
                    string left = s.Substring(0, idx).Trim();
                    string right = s.Substring(idx + seps[i].Length).Trim();
                    bool leftOwn = IsOwnClubMatch(left, 0, ownClubName, ownClubShortName, 0);
                    bool rightOwn = IsOwnClubMatch(right, 0, ownClubName, ownClubShortName, 0);
                    if (leftOwn && !rightOwn && !string.IsNullOrEmpty(right)) return right;
                    if (rightOwn && !leftOwn && !string.IsNullOrEmpty(left)) return left;
                }
            }
            return s;
        }

        private void ResolveOpponentMetadataThen(
            InteropReference oppRef,
            InteropReference ctxTeamRef,
            InteropReference ctxClubRef,
            int idx,
            Action<string, string, long, long> onResolved)
        {
            try
            {
                CaptureSaveGuid(oppRef);
                var oProps = new List<string>(FixtureOpponentProps);
                BindObjPropsWithContext(oppRef, oProps, 280, false, _cachedMgrRef, ctxTeamRef, ctxClubRef, (ov, _) =>
                {
                    try
                    {
                        string name = TvToStr(ov.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(ov.GetValueOrDefault("ShortName"));
                        long uid = TvToLong(ov.GetValueOrDefault("UniqueId")) ?? 0;
                        long rep = TvToLongOrDyn(ov.GetValueOrDefault("Reputation")) ?? 0;

                        InteropReference parentClubRef = null;
                        try { parentClubRef = ov.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>(); } catch { }
                        if (parentClubRef == null)
                        {
                            try { parentClubRef = ov.GetValueOrDefault("ParentClub")?.Get()?.TryCast<InteropReference>(); } catch { }
                        }

                        if (parentClubRef != null)
                        {
                            CaptureSaveGuid(parentClubRef);
                            var cProps = new List<string>(FixtureClubSummaryProps);
                            BindObjPropsWithContext(parentClubRef, cProps, 250, false, _cachedMgrRef, ctxTeamRef, ctxClubRef, (cv, __) =>
                            {
                                try
                                {
                                    string cName = TvToStr(cv.GetValueOrDefault("Name"));
                                    if (string.IsNullOrEmpty(cName)) cName = TvToStr(cv.GetValueOrDefault("ShortName"));
                                    if (!string.IsNullOrEmpty(cName)) name = cName;

                                    long cUid = TvToLong(cv.GetValueOrDefault("UniqueId")) ?? 0;
                                    if (cUid > 0) uid = cUid;

                                    long cRep = TvToLongOrDyn(cv.GetValueOrDefault("Reputation")) ?? 0;
                                    if (cRep > 0) rep = cRep;

                                    int dbIdx = ExtractCategoryDbIndex(parentClubRef, EntityCategory.Club);
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, uid, dbIdx, $"oppc_{MiniJson.Num(idx)}");
                                    CacheEntity(refKey, parentClubRef);
                                    if (uid > 0) CacheEntity($"c_{MiniJson.Num(uid)}", parentClubRef);

                                    onResolved(name ?? "", refKey, uid, rep);
                                }
                                catch
                                {
                                    onResolved(name ?? "", "", uid, rep);
                                }
                            });
                            return;
                        }

                        int directDbIdx = ExtractCategoryDbIndex(oppRef, EntityCategory.Club);
                        string directRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, uid, directDbIdx, $"opp_{MiniJson.Num(idx)}");
                        CacheEntity(directRefKey, oppRef);
                        if (uid > 0) CacheEntity($"c_{MiniJson.Num(uid)}", oppRef);

                        onResolved(name ?? "", directRefKey, uid, rep);
                    }
                    catch
                    {
                        onResolved("", "", 0, 0);
                    }
                });
            }
            catch
            {
                onResolved("", "", 0, 0);
            }
        }

        private static string ExtractFirstDateString(Dictionary<string, TypedValue> fv)
        {
            if (fv == null) return "";
            string[] keys = new[] { "Date", "FixtureDate", "MatchDate" };
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = fv.GetValueOrDefault(keys[i]);
                if (tv == null || tv.IsNull) continue;
                string formatted = FormatDateOrStr(tv);
                if (!string.IsNullOrWhiteSpace(formatted))
                    return formatted.Trim();
            }
            return "";
        }

        private static bool DetermineIsHome(
            TypedValue isHomeTv,
            string venue,
            string homeName,
            string awayName,
            string ownClubName,
            string ownClubShortName)
        {
            if (isHomeTv != null && !isHomeTv.IsNull)
            {
                return TvToBool(isHomeTv);
            }

            if (!string.IsNullOrWhiteSpace(venue))
            {
                string v = venue.Trim();
                if (v.Equals("H", StringComparison.OrdinalIgnoreCase)
                    || v.IndexOf("Home", StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
                if (v.Equals("A", StringComparison.OrdinalIgnoreCase)
                    || v.IndexOf("Away", StringComparison.OrdinalIgnoreCase) >= 0)
                    return false;
            }

            if (ClubNameMatches(homeName, ownClubName, ownClubShortName)) return true;
            if (ClubNameMatches(awayName, ownClubName, ownClubShortName)) return false;

            return true;
        }

        private static bool ClubNameMatches(string candidate, string ownClubName, string ownShortName)
        {
            if (string.IsNullOrWhiteSpace(candidate)) return false;
            string c = candidate.Trim();
            if (!string.IsNullOrWhiteSpace(ownClubName))
            {
                string own = ownClubName.Trim();
                if (c.Equals(own, StringComparison.OrdinalIgnoreCase)
                    || c.IndexOf(own, StringComparison.OrdinalIgnoreCase) >= 0
                    || own.IndexOf(c, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            if (!string.IsNullOrWhiteSpace(ownShortName))
            {
                string s = ownShortName.Trim();
                if (s.Length >= 3 && (c.Equals(s, StringComparison.OrdinalIgnoreCase)
                    || c.IndexOf(s, StringComparison.OrdinalIgnoreCase) >= 0))
                    return true;
            }
            return false;
        }

        private static bool TryParseIsoYmd(string iso, out System.DateTime dt)
        {
            dt = default;
            if (string.IsNullOrWhiteSpace(iso)) return false;
            return System.DateTime.TryParseExact(
                iso.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out dt);
        }

        private static List<string> FinalizeFixturesToJson(ParsedFixtureRow[] rawRows, string gameDateIso, int maxFixtures)
        {
            bool hasGameDate = TryParseIsoYmd(gameDateIso, out var gameDt);

            var candidates = new List<ParsedFixtureRow>();
            for (int i = 0; i < rawRows.Length; i++)
            {
                var r = rawRows[i];
                if (r == null) continue;
                if (string.IsNullOrWhiteSpace(r.OpponentName) && string.IsNullOrWhiteSpace(r.DateIso)) continue;
                candidates.Add(r);
            }

            // Sort chronologically (parsed dates first, then original order)
            candidates.Sort((a, b) =>
            {
                if (a.ParsedDate.HasValue && b.ParsedDate.HasValue)
                {
                    int cmp = a.ParsedDate.Value.CompareTo(b.ParsedDate.Value);
                    if (cmp != 0) return cmp;
                }
                else if (a.ParsedDate.HasValue)
                {
                    return -1;
                }
                else if (b.ParsedDate.HasValue)
                {
                    return 1;
                }
                return a.OrderIndex.CompareTo(b.OrderIndex);
            });

            // Filter upcoming fixtures from gameDate onward (skip already played matches)
            var upcoming = new List<ParsedFixtureRow>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < candidates.Count; i++)
            {
                var r = candidates[i];
                if (r.IsPlayed) continue;
                if (hasGameDate && r.ParsedDate.HasValue && r.ParsedDate.Value < gameDt) continue;

                string dedupeKey = $"{r.DateIso}|{r.OpponentName}|{r.Competition}";
                if (!seen.Add(dedupeKey)) continue;

                upcoming.Add(r);
                if (upcoming.Count >= maxFixtures) break;
            }

            // Compute daysRestFromPrev and difficulty (1..5)
            System.DateTime? prevDate = hasGameDate ? (System.DateTime?)gameDt : null;
            var jsonItems = new List<string>(upcoming.Count);

            for (int i = 0; i < upcoming.Count; i++)
            {
                var r = upcoming[i];
                if (r.ParsedDate.HasValue && prevDate.HasValue)
                {
                    int diffDays = (int)(r.ParsedDate.Value - prevDate.Value).TotalDays;
                    r.DaysRestFromPrev = diffDays >= 0 ? diffDays : -1;
                }
                else
                {
                    r.DaysRestFromPrev = -1;
                }

                if (r.ParsedDate.HasValue) prevDate = r.ParsedDate;
                r.Difficulty = ComputeBridgeFixtureDifficulty(r.OpponentRep, r.IsHome, r.Competition, r.Stage, r.Importance);

                var sb = new StringBuilder(320);
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(r.Id)},");
                sb.Append($"\"date\":{MiniJson.Esc(r.DateIso ?? "")},");
                sb.Append($"\"competition\":{MiniJson.Esc(r.Competition ?? "")},");
                sb.Append($"\"stage\":{MiniJson.Esc(r.Stage ?? "")},");
                sb.Append($"\"opponentName\":{MiniJson.Esc(r.OpponentName ?? "")},");
                sb.Append($"\"opponentRefKey\":{MiniJson.Esc(r.OpponentRefKey ?? "")},");
                sb.Append($"\"opponentUid\":{MiniJson.Num(r.OpponentUid)},");
                sb.Append($"\"opponentRep\":{MiniJson.Num(r.OpponentRep)},");
                sb.Append($"\"isHome\":{(r.IsHome ? "true" : "false")},");
                sb.Append($"\"isPlayed\":{(r.IsPlayed ? "true" : "false")},");
                sb.Append($"\"score\":{MiniJson.Esc(r.Score ?? "")},");
                sb.Append($"\"daysRestFromPrev\":{MiniJson.Num(r.DaysRestFromPrev)},");
                sb.Append($"\"difficulty\":{MiniJson.Num(r.Difficulty)}");
                sb.Append("}");
                jsonItems.Add(sb.ToString());
            }

            return jsonItems;
        }

        private static int ComputeBridgeFixtureDifficulty(
            long opponentRep,
            bool isHome,
            string competition,
            string stage,
            long importance)
        {
            double score;
            if (opponentRep >= 8300) score = 4.6;
            else if (opponentRep >= 7400) score = 3.9;
            else if (opponentRep >= 6400) score = 3.2;
            else if (opponentRep >= 5200) score = 2.5;
            else if (opponentRep >= 3800) score = 1.9;
            else if (opponentRep > 0) score = 1.3;
            else score = 2.8;

            if (!isHome) score += 0.5;
            else score -= 0.15;

            string comp = (competition ?? "").ToLowerInvariant();
            string stg = (stage ?? "").ToLowerInvariant();

            bool isKnockout = stg.Contains("final")
                || stg.Contains("semi")
                || stg.Contains("quarter")
                || stg.Contains("knockout")
                || stg.Contains("round of")
                || stg.Contains("play-off");

            if (comp.Contains("champions league") || comp.Contains("ucl") || comp.Contains("libertadores"))
                score += isKnockout ? 0.85 : 0.45;
            else if (comp.Contains("europa") || comp.Contains("conference"))
                score += isKnockout ? 0.45 : 0.15;
            else if (comp.Contains("friendly") || comp.Contains("giao"))
                score -= 1.1;
            else if (comp.Contains("super cup") || comp.Contains("community shield"))
                score += 0.35;
            else if (comp.Contains("premier") || comp.Contains("la liga") || comp.Contains("bundesliga")
                     || comp.Contains("serie a") || comp.Contains("ligue 1"))
                score += 0.15;
            else if (comp.Contains("cup") || comp.Contains("copa") || comp.Contains("pokal") || comp.Contains("coupe"))
                score += isKnockout ? 0.2 : -0.25;

            if (importance >= 15) score += 0.3;

            int rounded = (int)Math.Round(score, MidpointRounding.AwayFromZero);
            return Math.Clamp(rounded, 1, 5);
        }
    }
}
