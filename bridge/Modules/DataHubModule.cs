using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class DataHubHelper
    {
        public const int MaxPlayers = 35;
        public const int MaxLeagueTeams = 28;
        public const int MaxShots = 120;
        public const int MaxPassNodes = 16;
        public const int MaxPassLinks = 64;

        public static readonly string[] ClubDataHubProps = new[]
        {
            "Name", "UniqueId", "MainTeam", "Teams",
            "Division", "MainDivision", "League", "PrimaryCompetition", "Competitions",
            "XgTable", "DataHubXgTable", "LeagueTable",
            "TeamReport", "MatchAnalysis", "LastMatch", "RecentMatches", "ActionZones"
        };

        public static readonly string[] TeamDataHubProps = new[]
        {
            "Name", "UniqueId", "Players",
            "Division", "MainDivision", "League", "PrimaryCompetition", "Competitions",
            "XgTable", "DataHubXgTable", "LeagueTable",
            "TeamReport", "MatchAnalysis", "LastMatch", "RecentMatches",
            "ActionZones", "ShotMap", "PassMap"
        };

        public static readonly string[] CompDataHubProps = new[]
        {
            "Name", "ShortName", "UniqueId",
            "XgTable", "DataHubXgTable", "LeagueTable",
            "Stages", "Standings", "TableRows", "LeagueTableRows", "Teams"
        };

        public static readonly string[] TableContainerProps = new[]
        {
            "Rows", "TableRows", "LeagueTableRows", "Standings", "Entries", "Items", "Teams", "XgTable", "LeagueTable"
        };

        public static readonly string[] TableRowProps = new[]
        {
            "Team", "Club", "Name", "TeamName", "ClubName", "UniqueId",
            "Played", "MatchesPlayed", "GamesPlayed",
            "Won", "Wins", "Drawn", "Draws", "Lost", "Losses",
            "GoalsFor", "GoalsScored", "GoalsAgainst", "GoalsConceded",
            "Points",
            "XgFor", "ExpectedGoals", "ExpectedGoalsFor",
            "XgAgainst", "ExpectedGoalsAgainst",
            "ExpectedPoints", "XPts",
            "Position", "Rank", "LeaguePosition",
            "ExpectedPosition", "ExpectedRank", "ExpectedLeaguePosition"
        };

        public static readonly string[] PlayerDataHubProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "PlayerCurrentAbility",
            "ClubAppearancesThisSeason", "ClubGoalsThisSeason", "ClubAssistsThisSeason", "ClubAverageRatingThisSeason",
            "SeasonStatsCombinedRow",
            "Minutes", "KeyPasses", "Interceptions", "InterceptionsPer90",
            "TacklesWon", "TacklesPer90", "Shots", "TotalShots", "ShotsOnTarget",
            "ExpectedGoals", "ExpectedAssists",
            "PassCompletionPercentage", "PassesCompleted", "PassesAttempted",
            "TotalSaves", "ExpectedGoalsPrevented", "ChancesCreated"
        };

        public static readonly string[] SeasonRowProps = new[]
        {
            "Appearances", "Minutes", "Goals", "Assists", "AverageRating",
            "ExpectedGoals", "ExpectedAssists",
            "Shots", "TotalShots", "ShotsOnTarget", "ShotsOnTargetPercentage",
            "KeyPasses", "PassCompletionPercentage", "PassesCompleted", "PassesAttempted",
            "TacklesWon", "Tackles", "TacklesPer90", "Interceptions", "InterceptionsPer90",
            "SavesHeld", "SavesParried", "SavesTipped", "TotalSaves", "ExpectedGoalsPrevented"
        };

        public static readonly string[] TacticalContainerProps = new[]
        {
            "ShotMap", "Shots", "ShotEvents",
            "ActionZones", "HeatMap", "HeatZones", "ZoneDistribution",
            "PassMap", "PassNodes", "AveragePositions", "PassLinks", "PassCombinations"
        };

        public static readonly string[] ShotItemProps = new[]
        {
            "X", "PosX", "CoordX", "Y", "PosY", "CoordY",
            "Xg", "ExpectedGoals", "Outcome", "Result", "ShotOutcome", "IsGoal",
            "PlayerName", "Name", "Minute", "Time", "IsFor", "IsOwnTeam"
        };

        public static readonly string[] PassNodeProps = new[]
        {
            "Id", "UniqueId", "Name", "PlayerName", "Position", "PositionShort",
            "X", "PosX", "AvgX", "Y", "PosY", "AvgY",
            "Touches", "Passes", "PassPct", "PassCompletionPercentage"
        };

        public static readonly string[] PassLinkProps = new[]
        {
            "From", "FromId", "Source", "To", "ToId", "Target", "Count", "Passes", "Weight"
        };

        public static int ClampCount(int raw, int max)
        {
            if (raw <= 0) return 0;
            return raw > max ? max : raw;
        }

        public static double ClampDouble(double v, double min, double max)
        {
            if (double.IsNaN(v) || double.IsInfinity(v)) return min;
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }

        public static string NormalizeShotOutcome(string raw, bool isGoal)
        {
            if (isGoal) return "goal";
            if (string.IsNullOrWhiteSpace(raw)) return "missed";
            string s = raw.Trim().ToLowerInvariant();
            if (s.Contains("goal") || s.Contains("score")) return "goal";
            if (s.Contains("save") || s.Contains("keep") || s.Contains("parr") || s.Contains("held")) return "saved";
            if (s.Contains("block") || s.Contains("deflect")) return "blocked";
            return "missed";
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class DataHubXgRowRecord
        {
            public string Name = "";
            public string RefKey = "";
            public long Uid;
            public int Played;
            public int Won;
            public int Drawn;
            public int Lost;
            public int GoalsFor;
            public int GoalsAgainst;
            public int Points;
            public double XgFor;
            public double XgAgainst;
            public double ExpectedPoints;
            public int Position;
            public int ExpectedPosition;
            public bool IsManagedClub;
        }

        // ==================== /api/data-hub (v6.0 Data Hub 2.0) ====================
        private void HandleDataHub(string clubRefKey, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> safeDone = payload =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(payload);
            };

            if (!EnsureSubsystems(out var err))
            {
                safeDone(DataHubErrorJson(err, "", ""));
                return;
            }

            EnsureContextRefsThen(() =>
            {
                EnsureGameDateIsoThen(gameDate =>
                {
                    string safeDate = gameDate ?? "";
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            safeDone(DataHubErrorJson(rErr ?? "No active club found", "", safeDate));
                            return;
                        }

                        try
                        {
                            CaptureSaveGuid(clubRef);
                            bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                            var clubProps = new List<string>(DataHubHelper.ClubDataHubProps);

                            BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                            {
                                try
                                {
                                    long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;
                                    string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                                    int clubDbIdx = ExtractCategoryDbIndex(clubRef, EntityCategory.Club);
                                    string resolvedClubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, clubDbIdx, "club");
                                    CacheEntity(resolvedClubRefKey, clubRef);
                                    if (clubUid > 0) CacheEntity($"c_{MiniJson.Num(clubUid)}", clubRef);

                                    var teamRef = DataHubExtractInteropRef(cVals, "MainTeam");
                                    if (teamRef == null)
                                    {
                                        var teamsList = DataHubExtractTvList(cVals.GetValueOrDefault("Teams"));
                                        if (teamsList != null && teamsList.Count > 0)
                                        {
                                            try { teamRef = teamsList[0]?.Get()?.TryCast<InteropReference>(); } catch { }
                                        }
                                    }
                                    if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

                                    var compRef = DataHubFindPrimaryCompetition(cVals);
                                    var clubTableTv = DataHubFirstNonNullTv(cVals, "XgTable", "DataHubXgTable", "LeagueTable");
                                    var clubTacticalTv = DataHubFirstNonNullTv(cVals, "MatchAnalysis", "TeamReport", "LastMatch", "ActionZones");

                                    if (teamRef == null)
                                    {
                                        safeDone(DataHubSerializeResponse(
                                            clubName, "", safeDate, true,
                                            new List<DataHubXgRowRecord>(),
                                            new List<string>(),
                                            new List<string>(),
                                            null,
                                            new List<string>(),
                                            new List<string>()));
                                        return;
                                    }

                                    var teamProps = new List<string>(DataHubHelper.TeamDataHubProps);
                                    BindObjPropsWithContext(teamRef, teamProps, 600, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                                    {
                                        try
                                        {
                                            if (compRef == null) compRef = DataHubFindPrimaryCompetition(tVals);
                                            var tableSourceTv = DataHubFirstNonNullTv(tVals, "XgTable", "DataHubXgTable", "LeagueTable") ?? clubTableTv;
                                            var playersList = DataHubExtractTvList(tVals.GetValueOrDefault("Players"));

                                            string competitionName = "";
                                            var xgRows = new List<DataHubXgRowRecord>();
                                            var playerJsons = new List<string>();
                                            int totalPlayerApps = 0;
                                            var shotJsons = new List<string>();
                                            double[][] heatZones = null;
                                            var passNodeJsons = new List<string>();
                                            var passLinkJsons = new List<string>();

                                            int pendingBranches = 3;
                                            Action onBranchDone = () =>
                                            {
                                                if (Interlocked.Decrement(ref pendingBranches) == 0)
                                                {
                                                    try
                                                    {
                                                        DataHubFinalizeXgRows(xgRows, clubUid, clubName, resolvedClubRefKey);
                                                        int totalTablePlayed = 0;
                                                        for (int i = 0; i < xgRows.Count; i++)
                                                            totalTablePlayed += xgRows[i].Played;

                                                        bool preSeason = totalTablePlayed == 0 && totalPlayerApps == 0;
                                                        safeDone(DataHubSerializeResponse(
                                                            clubName,
                                                            competitionName,
                                                            safeDate,
                                                            preSeason,
                                                            xgRows,
                                                            playerJsons,
                                                            shotJsons,
                                                            heatZones,
                                                            passNodeJsons,
                                                            passLinkJsons));
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        Plugin.WriteLog("HandleDataHub assemble error: " + ex.Message);
                                                        safeDone(DataHubErrorJson(ex.Message, clubName, safeDate));
                                                    }
                                                }
                                            };

                                            // Branch 1: xG League Table
                                            DataHubReadCompetitionAndXgTable(
                                                compRef, tableSourceTv, teamRef, clubRef, clubUid, clubName,
                                                (compName, rows) =>
                                                {
                                                    competitionName = compName ?? "";
                                                    if (rows != null) xgRows.AddRange(rows);
                                                    onBranchDone();
                                                });

                                            // Branch 2: Squad xG & Advanced Season Metrics
                                            DataHubReadSquadAnalytics(
                                                playersList, teamRef, clubRef,
                                                (pList, sumApps) =>
                                                {
                                                    if (pList != null) playerJsons.AddRange(pList);
                                                    totalPlayerApps = sumApps;
                                                    onBranchDone();
                                                });

                                            // Branch 3: Tactical Pitch Visual Data (Shot Map, Heat Zones, Pass Map)
                                            DataHubReadTacticalVisuals(
                                                tVals, clubTacticalTv,
                                                (shots, zones, pNodes, pLinks) =>
                                                {
                                                    if (shots != null) shotJsons.AddRange(shots);
                                                    heatZones = zones;
                                                    if (pNodes != null) passNodeJsons.AddRange(pNodes);
                                                    if (pLinks != null) passLinkJsons.AddRange(pLinks);
                                                    onBranchDone();
                                                });
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog("HandleDataHub team error: " + ex.Message);
                                            safeDone(DataHubErrorJson(ex.Message, clubName, safeDate));
                                        }
                                    });
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleDataHub club error: " + ex.Message);
                                    safeDone(DataHubErrorJson(ex.Message, "", safeDate));
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleDataHub init error: " + ex.Message);
                            safeDone(DataHubErrorJson(ex.Message, "", safeDate));
                        }
                    });
                });
            });
        }

        private void DataHubReadCompetitionAndXgTable(
            InteropReference compRef,
            TypedValue directTableTv,
            InteropReference teamRef,
            InteropReference clubRef,
            long managedClubUid,
            string managedClubName,
            Action<string, List<DataHubXgRowRecord>> onDone)
        {
            if (compRef == null && (directTableTv == null || directTableTv.IsNull))
            {
                onDone("", new List<DataHubXgRowRecord>());
                return;
            }

            if (compRef == null)
            {
                DataHubExtractRowsFromTableTv(directTableTv, teamRef, clubRef, managedClubUid, managedClubName, rows => onDone("", rows));
                return;
            }

            try
            {
                CaptureSaveGuid(compRef);
                var cProps = new List<string>(DataHubHelper.CompDataHubProps);
                BindObjPropsWithContext(compRef, cProps, 550, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                {
                    try
                    {
                        string compName = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(compName)) compName = TvToStr(vals.GetValueOrDefault("ShortName"));

                        var tableTv = DataHubFirstNonNullTv(vals, "XgTable", "DataHubXgTable", "LeagueTable", "Standings", "TableRows", "LeagueTableRows")
                                      ?? directTableTv;

                        if (tableTv != null && !tableTv.IsNull)
                        {
                            DataHubExtractRowsFromTableTv(tableTv, teamRef, clubRef, managedClubUid, managedClubName, rows => onDone(compName, rows));
                            return;
                        }

                        var stagesList = DataHubExtractTvList(vals.GetValueOrDefault("Stages"));
                        if (stagesList != null && stagesList.Count > 0)
                        {
                            TypedValue firstStageTv = null;
                            try { firstStageTv = stagesList[0]; } catch { }
                            if (firstStageTv != null && !firstStageTv.IsNull)
                            {
                                DataHubExtractRowsFromTableTv(firstStageTv, teamRef, clubRef, managedClubUid, managedClubName, rows => onDone(compName, rows));
                                return;
                            }
                        }

                        var teamsList = DataHubExtractTvList(vals.GetValueOrDefault("Teams"));
                        if (teamsList != null && teamsList.Count > 0)
                        {
                            DataHubReadRowsFromTvList(teamsList, teamRef, clubRef, managedClubUid, managedClubName, rows => onDone(compName, rows));
                            return;
                        }

                        onDone(compName, new List<DataHubXgRowRecord>());
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleDataHub comp parse error: " + ex.Message);
                        onDone("", new List<DataHubXgRowRecord>());
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleDataHub comp bind error: " + ex.Message);
                onDone("", new List<DataHubXgRowRecord>());
            }
        }

        private void DataHubExtractRowsFromTableTv(
            TypedValue tableTv,
            InteropReference teamRef,
            InteropReference clubRef,
            long managedClubUid,
            string managedClubName,
            Action<List<DataHubXgRowRecord>> onDone)
        {
            if (tableTv == null || tableTv.IsNull)
            {
                onDone(new List<DataHubXgRowRecord>());
                return;
            }

            var directList = DataHubExtractTvList(tableTv);
            if (directList != null && directList.Count > 0)
            {
                DataHubReadRowsFromTvList(directList, teamRef, clubRef, managedClubUid, managedClubName, onDone);
                return;
            }

            try
            {
                var containerProps = new List<string>(DataHubHelper.TableContainerProps);
                ReadDynamicOrInteropProps(tableTv, containerProps, 450, dict =>
                {
                    try
                    {
                        foreach (string key in DataHubHelper.TableContainerProps)
                        {
                            var nested = DataHubExtractTvList(dict.GetValueOrDefault(key));
                            if (nested != null && nested.Count > 0)
                            {
                                DataHubReadRowsFromTvList(nested, teamRef, clubRef, managedClubUid, managedClubName, onDone);
                                return;
                            }
                        }
                        onDone(new List<DataHubXgRowRecord>());
                    }
                    catch
                    {
                        onDone(new List<DataHubXgRowRecord>());
                    }
                });
            }
            catch
            {
                onDone(new List<DataHubXgRowRecord>());
            }
        }

        private void DataHubReadRowsFromTvList(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            InteropReference teamRef,
            InteropReference clubRef,
            long managedClubUid,
            string managedClubName,
            Action<List<DataHubXgRowRecord>> onDone)
        {
            int count = DataHubHelper.ClampCount(list != null ? list.Count : 0, DataHubHelper.MaxLeagueTeams);
            if (count == 0)
            {
                onDone(new List<DataHubXgRowRecord>());
                return;
            }

            var results = new DataHubXgRowRecord[count];
            int rem = count;
            var rowProps = new List<string>(DataHubHelper.TableRowProps);

            Action finishRow = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    var valid = new List<DataHubXgRowRecord>(count);
                    for (int i = 0; i < count; i++)
                    {
                        if (results[i] != null && !string.IsNullOrWhiteSpace(results[i].Name))
                            valid.Add(results[i]);
                    }
                    onDone(valid);
                }
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue itemTv = null;
                try { itemTv = list[i]; } catch { }
                if (itemTv == null || itemTv.IsNull)
                {
                    finishRow();
                    continue;
                }

                try
                {
                    ReadDynamicOrInteropProps(itemTv, rowProps, 400, d =>
                    {
                        try
                        {
                            var rec = new DataHubXgRowRecord();
                            rec.Name = DataHubFirstNonEmptyStr(d, "ClubName", "TeamName", "Name");
                            rec.Uid = TvToLong(d.GetValueOrDefault("UniqueId")) ?? 0;
                            rec.Played = (int)(DataHubFirstStatLong(d, "Played", "MatchesPlayed", "GamesPlayed") ?? 0);
                            rec.Won = (int)(DataHubFirstStatLong(d, "Won", "Wins") ?? 0);
                            rec.Drawn = (int)(DataHubFirstStatLong(d, "Drawn", "Draws") ?? 0);
                            rec.Lost = (int)(DataHubFirstStatLong(d, "Lost", "Losses") ?? 0);
                            rec.GoalsFor = (int)(DataHubFirstStatLong(d, "GoalsFor", "GoalsScored") ?? 0);
                            rec.GoalsAgainst = (int)(DataHubFirstStatLong(d, "GoalsAgainst", "GoalsConceded") ?? 0);
                            rec.Points = (int)(DataHubFirstStatLong(d, "Points") ?? (rec.Won * 3 + rec.Drawn));
                            rec.XgFor = DataHubFirstStatDouble(d, "XgFor", "ExpectedGoalsFor", "ExpectedGoals") ?? 0;
                            rec.XgAgainst = DataHubFirstStatDouble(d, "XgAgainst", "ExpectedGoalsAgainst") ?? 0;
                            rec.ExpectedPoints = DataHubFirstStatDouble(d, "ExpectedPoints", "XPts") ?? 0;
                            rec.Position = (int)(DataHubFirstStatLong(d, "Position", "LeaguePosition", "Rank") ?? (idx + 1));
                            rec.ExpectedPosition = (int)(DataHubFirstStatLong(d, "ExpectedPosition", "ExpectedLeaguePosition", "ExpectedRank") ?? 0);

                            InteropReference entityRef = DataHubExtractInteropRef(d, "Club") ?? DataHubExtractInteropRef(d, "Team");
                            if (entityRef == null)
                            {
                                try { entityRef = itemTv.Get()?.TryCast<InteropReference>(); } catch { }
                            }

                            if (entityRef != null && (string.IsNullOrEmpty(rec.Name) || rec.Uid <= 0))
                            {
                                BindObjPropsWithContext(entityRef, new List<string> { "Name", "UniqueId", "Club" }, 300, false, _cachedMgrRef, teamRef, clubRef, (ev, _) =>
                                {
                                    try
                                    {
                                        if (string.IsNullOrEmpty(rec.Name)) rec.Name = TvToStr(ev.GetValueOrDefault("Name"));
                                        if (rec.Uid <= 0) rec.Uid = TvToLong(ev.GetValueOrDefault("UniqueId")) ?? 0;
                                        var nestedClub = DataHubExtractInteropRef(ev, "Club") ?? entityRef;
                                        int cDbIdx = ExtractCategoryDbIndex(nestedClub, EntityCategory.Club);
                                        rec.RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, rec.Uid, cDbIdx, $"dh_club_{MiniJson.Num(idx)}");
                                        CacheEntity(rec.RefKey, nestedClub);
                                        if (rec.Uid > 0) CacheEntity($"c_{MiniJson.Num(rec.Uid)}", nestedClub);
                                        rec.IsManagedClub = DataHubMatchesClub(rec.Uid, rec.Name, managedClubUid, managedClubName);
                                        results[idx] = rec;
                                    }
                                    catch
                                    {
                                        results[idx] = rec;
                                    }
                                    finally { finishRow(); }
                                });
                            }
                            else
                            {
                                if (entityRef != null)
                                {
                                    int cDbIdx = ExtractCategoryDbIndex(entityRef, EntityCategory.Club);
                                    rec.RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, rec.Uid, cDbIdx, $"dh_club_{MiniJson.Num(idx)}");
                                    CacheEntity(rec.RefKey, entityRef);
                                    if (rec.Uid > 0) CacheEntity($"c_{MiniJson.Num(rec.Uid)}", entityRef);
                                }
                                else if (rec.Uid > 0)
                                {
                                    rec.RefKey = $"c_{MiniJson.Num(rec.Uid)}";
                                }
                                rec.IsManagedClub = DataHubMatchesClub(rec.Uid, rec.Name, managedClubUid, managedClubName);
                                results[idx] = rec;
                                finishRow();
                            }
                        }
                        catch
                        {
                            finishRow();
                        }
                    });
                }
                catch
                {
                    finishRow();
                }
            }
        }

        private void DataHubReadSquadAnalytics(
            Il2CppSystem.Collections.Generic.List<TypedValue> playersList,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>, int> onDone)
        {
            int count = DataHubHelper.ClampCount(playersList != null ? playersList.Count : 0, DataHubHelper.MaxPlayers);
            if (count == 0)
            {
                onDone(new List<string>(), 0);
                return;
            }

            var items = new string[count];
            int rem = count;
            int totalApps = 0;
            var pProps = new List<string>(DataHubHelper.PlayerDataHubProps);
            var rowProps = new List<string>(DataHubHelper.SeasonRowProps);

            Action finishPlayer = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    var valid = new List<string>(count);
                    for (int i = 0; i < count; i++)
                    {
                        if (items[i] != null) valid.Add(items[i]);
                    }
                    onDone(valid, totalApps);
                }
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                InteropReference pref = null;
                try { pref = playersList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                if (pref == null)
                {
                    finishPlayer();
                    continue;
                }

                try
                {
                    CaptureSaveGuid(pref);
                    BindObjPropsWithContext(pref, pProps, 550, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                    {
                        try
                        {
                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"dh_p_{MiniJson.Num(idx)}");
                            CacheEntity(refKey, pref);
                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                            string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                            if (string.IsNullOrEmpty(pos) && TvToBool(vals.GetValueOrDefault("IsGoalkeeper"))) pos = "GK";

                            long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                            long clubApps = TvToLong(vals.GetValueOrDefault("ClubAppearancesThisSeason")) ?? 0;
                            long clubGoals = TvToLong(vals.GetValueOrDefault("ClubGoalsThisSeason")) ?? 0;
                            long clubAssists = TvToLong(vals.GetValueOrDefault("ClubAssistsThisSeason")) ?? 0;
                            double clubAvgRating = TvToDouble(vals.GetValueOrDefault("ClubAverageRatingThisSeason")) ?? 0;

                            long minutesBase = TvToStatLong(vals.GetValueOrDefault("Minutes")) ?? 0;
                            long keyPassesBase = TvToStatLong(vals.GetValueOrDefault("KeyPasses"))
                                                 ?? TvToStatLong(vals.GetValueOrDefault("ChancesCreated"))
                                                 ?? 0;
                            long interceptionsBase = TvToStatLong(vals.GetValueOrDefault("Interceptions")) ?? 0;
                            double interceptionsP90Base = TvToStatDouble(vals.GetValueOrDefault("InterceptionsPer90")) ?? 0;
                            long tacklesWonBase = TvToStatLong(vals.GetValueOrDefault("TacklesWon")) ?? 0;
                            double tacklesP90Base = TvToStatDouble(vals.GetValueOrDefault("TacklesPer90")) ?? 0;
                            long shotsBase = DataHubFirstStatLong(vals, "Shots", "TotalShots") ?? 0;
                            long shotsOnTargetBase = TvToStatLong(vals.GetValueOrDefault("ShotsOnTarget")) ?? 0;
                            double xgBase = TvToStatDouble(vals.GetValueOrDefault("ExpectedGoals")) ?? 0;
                            double xaBase = TvToStatDouble(vals.GetValueOrDefault("ExpectedAssists")) ?? 0;
                            double passPctBase = TvToStatDouble(vals.GetValueOrDefault("PassCompletionPercentage")) ?? 0;
                            long passesCompBase = TvToStatLong(vals.GetValueOrDefault("PassesCompleted")) ?? 0;
                            long passesAttBase = TvToStatLong(vals.GetValueOrDefault("PassesAttempted")) ?? 0;
                            long savesBase = TvToStatLong(vals.GetValueOrDefault("TotalSaves")) ?? 0;
                            double xgPrevBase = TvToStatDouble(vals.GetValueOrDefault("ExpectedGoalsPrevented")) ?? 0;

                            var rowTv = vals.GetValueOrDefault("SeasonStatsCombinedRow");
                            ReadDynamicOrInteropProps(rowTv, rowProps, 320, rDict =>
                            {
                                try
                                {
                                    long apps = TvToStatLong(rDict?.GetValueOrDefault("Appearances")) ?? clubApps;
                                    long minutes = TvToStatLong(rDict?.GetValueOrDefault("Minutes")) ?? minutesBase;
                                    long goals = TvToStatLong(rDict?.GetValueOrDefault("Goals")) ?? clubGoals;
                                    long assists = TvToStatLong(rDict?.GetValueOrDefault("Assists")) ?? clubAssists;
                                    double avgRating = TvToStatDouble(rDict?.GetValueOrDefault("AverageRating")) ?? clubAvgRating;
                                    double xg = TvToStatDouble(rDict?.GetValueOrDefault("ExpectedGoals")) ?? xgBase;
                                    double xa = TvToStatDouble(rDict?.GetValueOrDefault("ExpectedAssists")) ?? xaBase;
                                    long shots = DataHubFirstStatLong(rDict, "Shots", "TotalShots") ?? shotsBase;
                                    long shotsOnTarget = TvToStatLong(rDict?.GetValueOrDefault("ShotsOnTarget")) ?? shotsOnTargetBase;
                                    if (shotsOnTarget == 0 && shots > 0)
                                    {
                                        double sotPct = TvToStatDouble(rDict?.GetValueOrDefault("ShotsOnTargetPercentage")) ?? 0;
                                        if (sotPct > 0) shotsOnTarget = (long)Math.Round(shots * (sotPct / 100.0));
                                    }

                                    long keyPasses = TvToStatLong(rDict?.GetValueOrDefault("KeyPasses")) ?? keyPassesBase;
                                    double passPct = TvToStatDouble(rDict?.GetValueOrDefault("PassCompletionPercentage")) ?? passPctBase;
                                    if (passPct <= 0)
                                    {
                                        long pComp = TvToStatLong(rDict?.GetValueOrDefault("PassesCompleted")) ?? passesCompBase;
                                        long pAtt = TvToStatLong(rDict?.GetValueOrDefault("PassesAttempted")) ?? passesAttBase;
                                        if (pAtt > 0) passPct = Math.Round((double)pComp * 100.0 / pAtt, 1);
                                    }

                                    double minutes90 = minutes > 0 ? minutes / 90.0 : (apps > 0 ? apps * 0.85 : 0);
                                    long tackles = DataHubFirstStatLong(rDict, "TacklesWon", "Tackles") ?? tacklesWonBase;
                                    double tacklesP90 = TvToStatDouble(rDict?.GetValueOrDefault("TacklesPer90")) ?? tacklesP90Base;
                                    if (tacklesP90 <= 0 && tackles > 0 && minutes90 > 0)
                                        tacklesP90 = Math.Round(tackles / minutes90, 2);

                                    long interceptions = TvToStatLong(rDict?.GetValueOrDefault("Interceptions")) ?? interceptionsBase;
                                    double interceptionsP90 = TvToStatDouble(rDict?.GetValueOrDefault("InterceptionsPer90")) ?? interceptionsP90Base;
                                    if (interceptionsP90 <= 0 && interceptions > 0 && minutes90 > 0)
                                        interceptionsP90 = Math.Round(interceptions / minutes90, 2);

                                    long saves = TvToStatLong(rDict?.GetValueOrDefault("TotalSaves")) ?? savesBase;
                                    if (saves == 0)
                                    {
                                        long sh = TvToStatLong(rDict?.GetValueOrDefault("SavesHeld")) ?? 0;
                                        long sp = TvToStatLong(rDict?.GetValueOrDefault("SavesParried")) ?? 0;
                                        long st = TvToStatLong(rDict?.GetValueOrDefault("SavesTipped")) ?? 0;
                                        saves = sh + sp + st;
                                    }
                                    double xgPrevented = TvToStatDouble(rDict?.GetValueOrDefault("ExpectedGoalsPrevented")) ?? xgPrevBase;

                                    if (apps > 0) Interlocked.Add(ref totalApps, (int)apps);

                                    var sb = new StringBuilder(384);
                                    sb.Append("{");
                                    sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                    sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                    sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                    sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                    sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                    sb.Append($"\"appearances\":{MiniJson.Num(apps)},");
                                    sb.Append($"\"minutes\":{MiniJson.Num(minutes)},");
                                    sb.Append($"\"goals\":{MiniJson.Num(goals)},");
                                    sb.Append($"\"xg\":{MiniJson.Num(xg)},");
                                    sb.Append($"\"assists\":{MiniJson.Num(assists)},");
                                    sb.Append($"\"xa\":{MiniJson.Num(xa)},");
                                    sb.Append($"\"shots\":{MiniJson.Num(shots)},");
                                    sb.Append($"\"shotsOnTarget\":{MiniJson.Num(shotsOnTarget)},");
                                    sb.Append($"\"keyPasses\":{MiniJson.Num(keyPasses)},");
                                    sb.Append($"\"passCompletionPct\":{MiniJson.Num(passPct)},");
                                    sb.Append($"\"tacklesPer90\":{MiniJson.Num(tacklesP90)},");
                                    sb.Append($"\"interceptionsPer90\":{MiniJson.Num(interceptionsP90)},");
                                    sb.Append($"\"saves\":{MiniJson.Num(saves)},");
                                    sb.Append($"\"xgPrevented\":{MiniJson.Num(xgPrevented)},");
                                    sb.Append($"\"avgRating\":{MiniJson.Num(avgRating)}");
                                    sb.Append("}");
                                    items[idx] = sb.ToString();
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"HandleDataHub player[{idx}] row error: {ex.Message}");
                                }
                                finally { finishPlayer(); }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"HandleDataHub player[{idx}] error: {ex.Message}");
                            finishPlayer();
                        }
                    });
                }
                catch
                {
                    finishPlayer();
                }
            }
        }

        private void DataHubReadTacticalVisuals(
            Dictionary<string, TypedValue> teamVals,
            TypedValue clubTacticalTv,
            Action<List<string>, double[][], List<string>, List<string>> onDone)
        {
            var shots = new List<string>();
            double[][] heatZones = null;
            var passNodes = new List<string>();
            var passLinks = new List<string>();

            try
            {
                var directShotTv = teamVals.GetValueOrDefault("ShotMap");
                var directZoneTv = teamVals.GetValueOrDefault("ActionZones");
                var directPassTv = teamVals.GetValueOrDefault("PassMap");
                var reportTv = DataHubFirstNonNullTv(teamVals, "MatchAnalysis", "TeamReport", "LastMatch") ?? clubTacticalTv;

                bool hasDirectShot = directShotTv != null && !directShotTv.IsNull;
                bool hasDirectZone = directZoneTv != null && !directZoneTv.IsNull;
                bool hasDirectPass = directPassTv != null && !directPassTv.IsNull;
                bool hasReport = reportTv != null && !reportTv.IsNull;

                if (!hasDirectShot && !hasDirectZone && !hasDirectPass && !hasReport)
                {
                    onDone(shots, heatZones, passNodes, passLinks);
                    return;
                }

                Action<Dictionary<string, TypedValue>> extractFromDict = dict =>
                {
                    try
                    {
                        var shotList = DataHubExtractTvList(directShotTv)
                                       ?? DataHubExtractTvList(DataHubFirstNonNullTv(dict, "ShotMap", "Shots", "ShotEvents"));
                        var zoneTv = (directZoneTv != null && !directZoneTv.IsNull)
                            ? directZoneTv
                            : DataHubFirstNonNullTv(dict, "ActionZones", "HeatMap", "HeatZones", "ZoneDistribution");
                        var passNodesList = DataHubExtractTvList(DataHubFirstNonNullTv(dict, "PassNodes", "AveragePositions"))
                                            ?? DataHubExtractTvList(directPassTv);
                        var passLinksList = DataHubExtractTvList(DataHubFirstNonNullTv(dict, "PassLinks", "PassCombinations"));

                        heatZones = DataHubParseHeatZones(zoneTv);

                        int subPending = 3;
                        Action subDone = () =>
                        {
                            if (Interlocked.Decrement(ref subPending) == 0)
                                onDone(shots, heatZones, passNodes, passLinks);
                        };

                        DataHubParseShotList(shotList, parsed => { if (parsed != null) shots.AddRange(parsed); subDone(); });
                        DataHubParsePassNodeList(passNodesList, parsed => { if (parsed != null) passNodes.AddRange(parsed); subDone(); });
                        DataHubParsePassLinkList(passLinksList, parsed => { if (parsed != null) passLinks.AddRange(parsed); subDone(); });
                    }
                    catch
                    {
                        onDone(shots, heatZones, passNodes, passLinks);
                    }
                };

                if (hasReport)
                {
                    ReadDynamicOrInteropProps(reportTv, new List<string>(DataHubHelper.TacticalContainerProps), 400, extractFromDict);
                }
                else
                {
                    extractFromDict(new Dictionary<string, TypedValue>());
                }
            }
            catch
            {
                onDone(shots, heatZones, passNodes, passLinks);
            }
        }

        private void DataHubParseShotList(Il2CppSystem.Collections.Generic.List<TypedValue> list, Action<List<string>> onDone)
        {
            int count = DataHubHelper.ClampCount(list != null ? list.Count : 0, DataHubHelper.MaxShots);
            if (count == 0) { onDone(new List<string>()); return; }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DataHubHelper.ShotItemProps);

            Action finishOne = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onDone(items.Where(x => x != null).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue tv = null;
                try { tv = list[i]; } catch { }
                if (tv == null || tv.IsNull) { finishOne(); continue; }

                try
                {
                    ReadDynamicOrInteropProps(tv, props, 240, d =>
                    {
                        try
                        {
                            double x = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "X", "PosX", "CoordX") ?? 50, 0, 100);
                            double y = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "Y", "PosY", "CoordY") ?? 85, 0, 100);
                            double xg = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "Xg", "ExpectedGoals") ?? 0.08, 0.01, 0.99);
                            bool isGoal = TvToBool(d.GetValueOrDefault("IsGoal"));
                            string outcomeRaw = DataHubFirstNonEmptyStr(d, "Outcome", "ShotOutcome", "Result");
                            string outcome = DataHubHelper.NormalizeShotOutcome(outcomeRaw, isGoal);
                            string playerName = DataHubFirstNonEmptyStr(d, "PlayerName", "Name");
                            int minute = (int)(DataHubFirstStatLong(d, "Minute", "Time") ?? 0);
                            bool isFor = !d.ContainsKey("IsFor") && !d.ContainsKey("IsOwnTeam")
                                ? true
                                : (TvToBool(d.GetValueOrDefault("IsFor")) || TvToBool(d.GetValueOrDefault("IsOwnTeam")));

                            items[idx] = $"{{\"x\":{MiniJson.Num(x)},\"y\":{MiniJson.Num(y)},\"xg\":{MiniJson.Num(xg)},\"outcome\":{MiniJson.Esc(outcome)},\"playerName\":{MiniJson.Esc(playerName)},\"minute\":{MiniJson.Num(minute)},\"isFor\":{(isFor ? "true" : "false")}}}";
                        }
                        catch { }
                        finally { finishOne(); }
                    });
                }
                catch { finishOne(); }
            }
        }

        private void DataHubParsePassNodeList(Il2CppSystem.Collections.Generic.List<TypedValue> list, Action<List<string>> onDone)
        {
            int count = DataHubHelper.ClampCount(list != null ? list.Count : 0, DataHubHelper.MaxPassNodes);
            if (count == 0) { onDone(new List<string>()); return; }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DataHubHelper.PassNodeProps);

            Action finishOne = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onDone(items.Where(x => x != null).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue tv = null;
                try { tv = list[i]; } catch { }
                if (tv == null || tv.IsNull) { finishOne(); continue; }

                try
                {
                    ReadDynamicOrInteropProps(tv, props, 240, d =>
                    {
                        try
                        {
                            string id = DataHubFirstNonEmptyStr(d, "Id");
                            if (string.IsNullOrEmpty(id))
                            {
                                long uid = TvToLong(d.GetValueOrDefault("UniqueId")) ?? (idx + 1);
                                id = MiniJson.Num(uid);
                            }
                            string name = DataHubFirstNonEmptyStr(d, "Name", "PlayerName");
                            if (string.IsNullOrEmpty(name)) return;
                            string pos = DataHubFirstNonEmptyStr(d, "Position", "PositionShort");
                            double x = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "X", "PosX", "AvgX") ?? 50, 4, 96);
                            double y = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "Y", "PosY", "AvgY") ?? 50, 4, 96);
                            long touches = DataHubFirstStatLong(d, "Touches", "Passes") ?? 0;
                            double passPct = DataHubHelper.ClampDouble(DataHubFirstStatDouble(d, "PassPct", "PassCompletionPercentage") ?? 0, 0, 100);

                            items[idx] = $"{{\"id\":{MiniJson.Esc(id)},\"name\":{MiniJson.Esc(name)},\"position\":{MiniJson.Esc(pos)},\"x\":{MiniJson.Num(x)},\"y\":{MiniJson.Num(y)},\"touches\":{MiniJson.Num(touches)},\"passPct\":{MiniJson.Num(passPct)}}}";
                        }
                        catch { }
                        finally { finishOne(); }
                    });
                }
                catch { finishOne(); }
            }
        }

        private void DataHubParsePassLinkList(Il2CppSystem.Collections.Generic.List<TypedValue> list, Action<List<string>> onDone)
        {
            int count = DataHubHelper.ClampCount(list != null ? list.Count : 0, DataHubHelper.MaxPassLinks);
            if (count == 0) { onDone(new List<string>()); return; }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DataHubHelper.PassLinkProps);

            Action finishOne = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onDone(items.Where(x => x != null).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue tv = null;
                try { tv = list[i]; } catch { }
                if (tv == null || tv.IsNull) { finishOne(); continue; }

                try
                {
                    ReadDynamicOrInteropProps(tv, props, 240, d =>
                    {
                        try
                        {
                            string from = DataHubFirstNonEmptyStr(d, "From", "FromId", "Source");
                            string to = DataHubFirstNonEmptyStr(d, "To", "ToId", "Target");
                            long cnt = DataHubFirstStatLong(d, "Count", "Passes", "Weight") ?? 0;
                            if (!string.IsNullOrEmpty(from) && !string.IsNullOrEmpty(to) && cnt > 0)
                                items[idx] = $"{{\"from\":{MiniJson.Esc(from)},\"to\":{MiniJson.Esc(to)},\"count\":{MiniJson.Num(cnt)}}}";
                        }
                        catch { }
                        finally { finishOne(); }
                    });
                }
                catch { finishOne(); }
            }
        }

        private double[][] DataHubParseHeatZones(TypedValue zoneTv)
        {
            if (zoneTv == null || zoneTv.IsNull) return null;
            try
            {
                var outerList = DataHubExtractTvList(zoneTv);
                if (outerList == null || outerList.Count == 0) return null;

                var flat = new List<double>(24);
                for (int i = 0; i < outerList.Count && flat.Count < 24; i++)
                {
                    TypedValue elem = null;
                    try { elem = outerList[i]; } catch { }
                    if (elem == null || elem.IsNull) continue;

                    var innerList = DataHubExtractTvList(elem);
                    if (innerList != null && innerList.Count > 0)
                    {
                        for (int j = 0; j < innerList.Count && flat.Count < 24; j++)
                        {
                            double? dv = TvToStatDouble(innerList[j]);
                            if (dv.HasValue) flat.Add(DataHubHelper.ClampDouble(dv.Value, 0, 100));
                        }
                    }
                    else
                    {
                        double? dv = TvToStatDouble(elem);
                        if (dv.HasValue) flat.Add(DataHubHelper.ClampDouble(dv.Value, 0, 100));
                    }
                }

                if (flat.Count < 6) return null;
                while (flat.Count < 24) flat.Add(0);

                var grid = new double[6][];
                for (int c = 0; c < 6; c++)
                {
                    grid[c] = new double[4];
                    for (int r = 0; r < 4; r++)
                    {
                        grid[c][r] = Math.Round(flat[c * 4 + r], 1);
                    }
                }
                return grid;
            }
            catch
            {
                return null;
            }
        }

        private static void DataHubFinalizeXgRows(
            List<DataHubXgRowRecord> rows,
            long managedClubUid,
            string managedClubName,
            string managedClubRefKey)
        {
            if (rows == null || rows.Count == 0) return;

            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                if (r.IsManagedClub && string.IsNullOrEmpty(r.RefKey))
                    r.RefKey = managedClubRefKey;
                else if (!r.IsManagedClub)
                    r.IsManagedClub = DataHubMatchesClub(r.Uid, r.Name, managedClubUid, managedClubName);

                if (r.ExpectedPoints <= 0 && r.Played > 0 && (r.XgFor > 0 || r.XgAgainst > 0))
                {
                    double xgdPerMatch = (r.XgFor - r.XgAgainst) / r.Played;
                    double estPtsPerMatch = DataHubHelper.ClampDouble(1.38 + xgdPerMatch * 0.72, 0.25, 2.75);
                    r.ExpectedPoints = Math.Round(estPtsPerMatch * r.Played, 1);
                }
            }

            rows.Sort((a, b) =>
            {
                int cmp = a.Position.CompareTo(b.Position);
                if (cmp != 0) return cmp;
                cmp = b.Points.CompareTo(a.Points);
                if (cmp != 0) return cmp;
                return (b.GoalsFor - b.GoalsAgainst).CompareTo(a.GoalsFor - a.GoalsAgainst);
            });

            for (int i = 0; i < rows.Count; i++)
            {
                if (rows[i].Position <= 0) rows[i].Position = i + 1;
            }

            bool needsExpectedRank = rows.Any(r => r.ExpectedPosition <= 0);
            if (needsExpectedRank)
            {
                var byExpected = rows
                    .OrderByDescending(r => r.ExpectedPoints)
                    .ThenByDescending(r => r.XgFor - r.XgAgainst)
                    .ThenByDescending(r => r.XgFor)
                    .ToList();
                for (int i = 0; i < byExpected.Count; i++)
                {
                    byExpected[i].ExpectedPosition = i + 1;
                }
            }
        }

        private static bool DataHubMatchesClub(long uid, string name, long managedUid, string managedName)
        {
            if (managedUid > 0 && uid == managedUid) return true;
            if (!string.IsNullOrWhiteSpace(managedName) && !string.IsNullOrWhiteSpace(name))
                return name.Trim().Equals(managedName.Trim(), StringComparison.OrdinalIgnoreCase);
            return false;
        }

        private static InteropReference DataHubExtractInteropRef(Dictionary<string, TypedValue> dict, string key)
        {
            if (dict == null) return null;
            var tv = dict.GetValueOrDefault(key);
            if (tv == null || tv.IsNull) return null;
            try { return tv.Get()?.TryCast<InteropReference>(); } catch { return null; }
        }

        private static Il2CppSystem.Collections.Generic.List<TypedValue> DataHubExtractTvList(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try { return tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { return null; }
        }

        private static TypedValue DataHubFirstNonNullTv(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull) return tv;
            }
            return null;
        }

        private static InteropReference DataHubFindPrimaryCompetition(Dictionary<string, TypedValue> dict)
        {
            if (dict == null) return null;
            string[] singleKeys = new[] { "Division", "MainDivision", "League", "PrimaryCompetition" };
            for (int i = 0; i < singleKeys.Length; i++)
            {
                var r = DataHubExtractInteropRef(dict, singleKeys[i]);
                if (r != null) return r;
            }
            var comps = DataHubExtractTvList(dict.GetValueOrDefault("Competitions"));
            if (comps != null && comps.Count > 0)
            {
                try { return comps[0]?.Get()?.TryCast<InteropReference>(); } catch { }
            }
            return null;
        }

        private string DataHubFirstNonEmptyStr(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                string s = TvToStrOrDyn(dict.GetValueOrDefault(keys[i]));
                if (!string.IsNullOrWhiteSpace(s)) return s;
            }
            return "";
        }

        private long? DataHubFirstStatLong(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                var val = TvToStatLong(dict.GetValueOrDefault(keys[i]));
                if (val.HasValue) return val.Value;
            }
            return null;
        }

        private double? DataHubFirstStatDouble(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                var val = TvToStatDouble(dict.GetValueOrDefault(keys[i]));
                if (val.HasValue) return val.Value;
            }
            return null;
        }

        private static string DataHubErrorJson(string error, string clubName, string gameDate)
        {
            return $"{{\"ok\":false,\"error\":{MiniJson.Esc(error ?? "Unknown error")},\"clubName\":{MiniJson.Esc(clubName ?? "")},\"competitionName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"preSeason\":true,\"dataSource\":\"live_v6\",\"xgTable\":[],\"playerAnalytics\":[],\"shotMap\":[],\"heatZones\":[],\"passNodes\":[],\"passLinks\":[]}}";
        }

        private static string DataHubSerializeResponse(
            string clubName,
            string competitionName,
            string gameDate,
            bool preSeason,
            List<DataHubXgRowRecord> xgRows,
            List<string> playerJsons,
            List<string> shotJsons,
            double[][] heatZones,
            List<string> passNodeJsons,
            List<string> passLinkJsons)
        {
            var sb = new StringBuilder(4096);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
            sb.Append($"\"competitionName\":{MiniJson.Esc(competitionName ?? "")},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");
            sb.Append($"\"preSeason\":{(preSeason ? "true" : "false")},");
            sb.Append("\"dataSource\":\"live_v6\",");

            sb.Append("\"xgTable\":[");
            for (int i = 0; i < xgRows.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var r = xgRows[i];
                sb.Append("{");
                sb.Append($"\"name\":{MiniJson.Esc(r.Name)},");
                sb.Append($"\"refKey\":{MiniJson.Esc(r.RefKey)},");
                sb.Append($"\"uid\":{MiniJson.Num(r.Uid)},");
                sb.Append($"\"played\":{MiniJson.Num(r.Played)},");
                sb.Append($"\"won\":{MiniJson.Num(r.Won)},");
                sb.Append($"\"drawn\":{MiniJson.Num(r.Drawn)},");
                sb.Append($"\"lost\":{MiniJson.Num(r.Lost)},");
                sb.Append($"\"goalsFor\":{MiniJson.Num(r.GoalsFor)},");
                sb.Append($"\"goalsAgainst\":{MiniJson.Num(r.GoalsAgainst)},");
                sb.Append($"\"points\":{MiniJson.Num(r.Points)},");
                sb.Append($"\"xgFor\":{MiniJson.Num(r.XgFor)},");
                sb.Append($"\"xgAgainst\":{MiniJson.Num(r.XgAgainst)},");
                sb.Append($"\"expectedPoints\":{MiniJson.Num(r.ExpectedPoints)},");
                sb.Append($"\"position\":{MiniJson.Num(r.Position)},");
                sb.Append($"\"expectedPosition\":{MiniJson.Num(r.ExpectedPosition)},");
                sb.Append($"\"isManagedClub\":{(r.IsManagedClub ? "true" : "false")}");
                sb.Append("}");
            }
            sb.Append("],");

            sb.Append("\"playerAnalytics\":[");
            sb.Append(string.Join(",", playerJsons));
            sb.Append("],");

            sb.Append("\"shotMap\":[");
            sb.Append(string.Join(",", shotJsons));
            sb.Append("],");

            sb.Append("\"heatZones\":[");
            if (heatZones != null && heatZones.Length == 6)
            {
                for (int c = 0; c < 6; c++)
                {
                    if (c > 0) sb.Append(",");
                    sb.Append("[");
                    double[] col = heatZones[c];
                    for (int r = 0; r < 4; r++)
                    {
                        if (r > 0) sb.Append(",");
                        double v = (col != null && r < col.Length) ? col[r] : 0;
                        sb.Append(MiniJson.Num(v));
                    }
                    sb.Append("]");
                }
            }
            sb.Append("],");

            sb.Append("\"passNodes\":[");
            sb.Append(string.Join(",", passNodeJsons));
            sb.Append("],");

            sb.Append("\"passLinks\":[");
            sb.Append(string.Join(",", passLinkJsons));
            sb.Append("]");
            sb.Append("}");
            return sb.ToString();
        }
    }
}
