using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class DynamicsHelper
    {
        public const int MaxPromises = 30;
        public const int MaxSocialGroups = 16;
        public const int MaxMentoringGroups = 16;
        public const int MaxBoardObjectives = 20;

        public static readonly string[] ClubDynamicsProps = new[]
        {
            "Name", "UniqueId", "MainTeam", "Teams",
            "CurrentDressingRoomAtmosphere", "CurrentDressingRoomAtmosphereLevel", "Atmosphere",
            "ClubAtmosphereFeedback",
            "TeamCohesion", "MatchCohesionFeedback",
            "ManagerialSupportFeedback",
            "CurrentDynamicSupportValue100", "CurrentDynamicSupportValue", "CurrentDynamicSupportLevel",
            "CurrentMonthManagerSupportLevel", "ManagerSupportScore", "ManagerSupport",
            "DebugBoardConfidenceOverallScore", "BoardConfidenceOverallGrade", "BoardConfidenceOverallString", "BoardConfidence",
            "DebugSupporterConfidenceOverallScore", "SupporterConfidenceOverallGrade", "SupporterConfidenceOverallString", "SupporterConfidence",
            "SocialGroupList", "SocialGroups",
            "HumanActivePromisesMadeList", "ActivePromisesMadeByManager", "HumanPlayerPromises", "HumanBoardPromises", "Promises",
            "MentoringGroups",
            "ClubVisionObjectives", "BoardObjectives"
        };

        public static readonly string[] TeamDynamicsProps = new[]
        {
            "Players",
            "CurrentDressingRoomAtmosphere", "CurrentDressingRoomAtmosphereLevel", "Atmosphere",
            "ClubAtmosphereFeedback",
            "TeamCohesion", "MatchCohesionFeedback",
            "ManagerialSupportFeedback",
            "ManagerSupportPlayersSupportiveCount", "ManagerSupportPlayersNeutralCount", "ManagerSupportPlayersOpposingCount",
            "JobSecurityStatus",
            "CurrentDynamicSupportValue100", "CurrentDynamicSupportValue", "CurrentDynamicSupportLevel",
            "CurrentMonthManagerSupportLevel", "ManagerSupportScore", "ManagerSupport",
            "DebugBoardConfidenceOverallScore", "BoardConfidenceOverallGrade", "BoardConfidenceOverallString", "BoardConfidence",
            "DebugSupporterConfidenceOverallScore", "SupporterConfidenceOverallGrade", "SupporterConfidenceOverallString", "SupporterConfidence",
            "SocialGroupList", "SocialGroups",
            "HumanActivePromisesMadeList", "ActivePromisesMadeByManager", "HumanPlayerPromises", "Promises",
            "MentoringGroups",
            "ClubVisionObjectives"
        };

        public static readonly string[] ManagerPromiseProps = new[]
        {
            "HumanActivePromisesMadeList",
            "HumanPlayerPromises",
            "HumanBoardPromises",
            "HumanOtherManagerPromises"
        };

        public static readonly string[] PlayerDynamicsProps = new[]
        {
            "UniqueId", "FullName", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position", "IsGoalkeeper",
            "PlayerCurrentAbility", "CurrentAbility", "PlayerPotentialAbility", "PotentialAbility",
            "Morale", "MoraleString",
            "IsUnhappy", "HierarchyOverallHappinessLevel", "HappinessNegativesCount", "HappinessSummary",
            "Personality", "MediaHandling",
            "SocialGroup", "SquadInfluence", "HierarchyTier",
            "AttributeLeadership", "Leadership",
            "AttributeDetermination", "Determination",
            "AttributeProfessionalism", "Professionalism",
            "AttributeAmbition", "Ambition",
            "AttributeLoyalty", "Loyalty",
            "AttributePressure", "Pressure",
            "AttributeSportsmanship", "Sportsmanship",
            "AttributeTemperament", "Temperament",
            "AttributeControversy", "Controversy",
            "Consistency", "ImportantMatches", "TrainingRating"
        };

        // Lightweight non-RAM metadata props used when HybridRamEngine supplies Personality + Hidden + Mental + CA/PA/Morale directly from RAM
        public static readonly string[] PlayerDynamicsLiteProps = new[]
        {
            "UniqueId", "FullName", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position", "IsGoalkeeper",
            "MoraleString",
            "IsUnhappy", "HierarchyOverallHappinessLevel", "HappinessNegativesCount", "HappinessSummary",
            "Personality", "MediaHandling",
            "SocialGroup", "SquadInfluence", "HierarchyTier",
            "TrainingRating"
        };

        public static readonly string[] PromiseProps = new[]
        {
            "UniqueId", "Id",
            "InteractionPromiseTitle", "Title",
            "InteractionPromiseDescription", "Description", "Name",
            "InteractionPromisePromiser", "Player", "Person", "PlayerName",
            "InteractionPromiseStatusText", "Status", "State",
            "DueDate", "ExpiryDate", "EndDate",
            "InteractionPromiseDaysRemaining", "DaysLeft", "DaysRemaining"
        };

        public static readonly string[] SocialGroupProps = new[]
        {
            "Name", "Title", "Type", "GroupType", "Tier",
            "MemberCount", "Members", "Players"
        };

        public static readonly string[] MentoringGroupProps = new[]
        {
            "Name", "Title", "Members", "Players"
        };

        public static readonly string[] BoardObjectiveProps = new[]
        {
            "Title", "Description", "Name",
            "Importance", "Priority",
            "Status", "Progress", "Year"
        };

        public static int ConvertSignedAtmosphereToPct(long signedRaw)
        {
            long clamped = Math.Max(-100L, Math.Min(100L, signedRaw));
            return (int)Math.Round((clamped + 100.0) / 2.0);
        }

        public static void ExtractFeedbackValues(
            long? pct100,
            long? rawSigned,
            string shortText,
            string longText,
            bool signedScale,
            out int pct,
            out string label,
            out string desc)
        {
            label = DynamicValueHelper.SanitizeText(shortText ?? "").Trim();
            desc = DynamicValueHelper.SanitizeText(longText ?? "").Trim();

            if (pct100.HasValue)
            {
                long clamped = pct100.Value;
                if (clamped < 0L) clamped = 0L;
                if (clamped > 100L) clamped = 100L;
                pct = (int)clamped;
                return;
            }

            if (rawSigned.HasValue)
            {
                pct = signedScale
                    ? ConvertSignedAtmosphereToPct(rawSigned.Value)
                    : NormalizeMetricPct(rawSigned, label);
                return;
            }

            pct = NormalizeMetricPct(null, label);
        }

        public static int NormalizeMetricPct(long? raw, string rawText)
        {
            if (raw.HasValue)
            {
                long v = raw.Value;
                if (v < 0) return 0;
                if (v <= 20) return (int)(v * 5);
                if (v <= 100) return (int)v;
                if (v <= 1000) return (int)Math.Round(v / 10.0);
                if (v <= 10000) return (int)Math.Round(v / 100.0);
                return 100;
            }

            if (!string.IsNullOrWhiteSpace(rawText))
            {
                string t = rawText.Trim().ToLowerInvariant();
                if (t.Contains("ecstatic") || t.Contains("superb") || t.Contains("excellent") || t.Contains("a+")) return 95;
                if (t.Contains("very good") || t.Contains("delighted") || t.Contains("strong") || t == "a") return 85;
                if (t.Contains("good") || t.Contains("pleased") || t.Contains("b+")) return 75;
                if (t.Contains("average") || t.Contains("okay") || t.Contains("satisfied") || t == "b" || t == "c+") return 62;
                if (t.Contains("fair") || t.Contains("c-") || t == "c") return 50;
                if (t.Contains("poor") || t.Contains("disappointed") || t.Contains("concerned") || t == "d") return 34;
                if (t.Contains("abysmal") || t.Contains("very poor") || t.Contains("furious") || t == "e" || t == "f") return 18;
            }

            return -1;
        }

        public static int ComputeDaysLeft(string dueDateIso, string gameDateIso, long? directDays)
        {
            if (directDays.HasValue && directDays.Value >= -365 && directDays.Value <= 3650)
                return (int)directDays.Value;

            if (!string.IsNullOrEmpty(dueDateIso) && !string.IsNullOrEmpty(gameDateIso)
                && System.DateTime.TryParseExact(dueDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dueDt)
                && System.DateTime.TryParseExact(gameDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var gameDt))
            {
                return (int)Math.Round((dueDt - gameDt).TotalDays);
            }

            return -1;
        }

        public static string ClassifyPromiseRisk(int daysLeft, string status)
        {
            string s = (status ?? "").Trim().ToLowerInvariant();
            if (s.Contains("broken") || s.Contains("failed") || s.Contains("unhappy") || s.Contains("critical") || s.Contains("urgent"))
                return "critical";
            if (s.Contains("concern") || s.Contains("warning") || s.Contains("risk") || s.Contains("behind") || s.Contains("doubt"))
                return "warning";
            if (daysLeft >= 0 && daysLeft <= 14)
                return "critical";
            if (daysLeft >= 0 && daysLeft <= 45)
                return "warning";
            return "safe";
        }

        public static string NormalizeSocialGroupType(string rawType, string name)
        {
            string combined = ((rawType ?? "") + " " + (name ?? "")).Trim().ToLowerInvariant();
            if (combined.Contains("core") || combined.Contains("primary") || combined.Contains("leader") || combined.Contains("trụ cột"))
                return "core";
            if (combined.Contains("secondary") || combined.Contains("second") || combined.Contains("kế cận"))
                return "secondary";
            return "other";
        }

        public static double ClampTrainingRating(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value)) return 0.0;
            double v = raw.Value;
            if (v <= 0.0) return 0.0;
            if (v > 10.0 && v <= 100.0) v = v / 10.0;
            if (v > 10.0) v = 10.0;
            return Math.Round(v, 2);
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class DynamicsPlayerRecord
        {
            public string Json;
            public string Name;
            public string SocialGroup;
            public long Morale;
            public bool IsUnhappy;
        }

        private void HandleDynamics(string clubRefKey, Action<string> onDone)
        {
            var sw = Stopwatch.StartNew();
            int doneFlag = 0;
            Action<string> safeDone = payload =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(payload);
            };

            if (!EnsureSubsystems(out var err))
            {
                safeDone(BuildEmptyDynamicsJson(false, err, "", ""));
                return;
            }

            try
            {
                EnsureContextRefsThen(() =>
                {
                    EnsureGameDateIsoThen(gameDate =>
                    {
                        ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                        {
                            if (clubRef == null)
                            {
                                safeDone(BuildEmptyDynamicsJson(false, rErr ?? "No active club found", "", gameDate ?? ""));
                                return;
                            }

                            try
                            {
                                CaptureSaveGuid(clubRef);
                                bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                                var clubProps = new List<string>(DynamicsHelper.ClubDynamicsProps);

                                BindObjPropsWithContext(clubRef, clubProps, 900, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                                {
                                    try
                                    {
                                        string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                                        var teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                        if (teamRef == null)
                                        {
                                            var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                            if (teams != null && teams.Count > 0)
                                                teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                                        }
                                        if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

                                        if (teamRef == null)
                                        {
                                            safeDone(BuildEmptyDynamicsJson(true, null, clubName, gameDate ?? ""));
                                            return;
                                        }

                                        var teamProps = new List<string>(DynamicsHelper.TeamDynamicsProps);
                                        BindObjPropsWithContext(teamRef, teamProps, 1000, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                                        {
                                            try
                                            {
                                                ReadDynamicsFeedback(tVals, cVals, "ClubAtmosphereFeedback", true,
                                                    out int atmosphere, out string atmosphereLabel, out string atmosphereDesc);
                                                if (atmosphere < 0)
                                                {
                                                    long? rawSignedAtmo = TvToLongOrDyn(tVals.GetValueOrDefault("CurrentDressingRoomAtmosphere"))
                                                        ?? TvToLongOrDyn(cVals.GetValueOrDefault("CurrentDressingRoomAtmosphere"));
                                                    if (rawSignedAtmo.HasValue)
                                                        atmosphere = DynamicsHelper.ConvertSignedAtmosphereToPct(rawSignedAtmo.Value);
                                                }
                                                if (atmosphere < 0)
                                                {
                                                    atmosphere = ReadDynamicsMetricAny(tVals, cVals,
                                                        "CurrentDressingRoomAtmosphereLevel", "Atmosphere");
                                                }

                                                ReadDynamicsFeedback(tVals, cVals, "MatchCohesionFeedback", true,
                                                    out int cohesion, out string cohesionLabel, out string cohesionDesc);
                                                if (cohesion < 0)
                                                {
                                                    cohesion = ReadDynamicsMetricAny(tVals, cVals,
                                                        "TeamCohesion", "MatchCohesionFeedback");
                                                }

                                                ReadDynamicsFeedback(tVals, cVals, "ManagerialSupportFeedback", true,
                                                    out int managerSupport, out string managerSupportLabel, out string managerSupportDesc);
                                                if (managerSupport < 0)
                                                {
                                                    managerSupport = ReadDynamicsMetricAny(tVals, cVals,
                                                        "CurrentDynamicSupportValue100", "CurrentDynamicSupportValue",
                                                        "CurrentDynamicSupportLevel", "CurrentMonthManagerSupportLevel",
                                                        "ManagerSupportScore", "ManagerSupport");
                                                }

                                                long? suppCntRaw = TvToLongOrDyn(tVals.GetValueOrDefault("ManagerSupportPlayersSupportiveCount"));
                                                long? neutCntRaw = TvToLongOrDyn(tVals.GetValueOrDefault("ManagerSupportPlayersNeutralCount"));
                                                long? oppCntRaw = TvToLongOrDyn(tVals.GetValueOrDefault("ManagerSupportPlayersOpposingCount"));
                                                int supportiveCount = suppCntRaw.HasValue && suppCntRaw.Value >= 0 ? (int)suppCntRaw.Value : -1;
                                                int neutralCount = neutCntRaw.HasValue && neutCntRaw.Value >= 0 ? (int)neutCntRaw.Value : -1;
                                                int opposingCount = oppCntRaw.HasValue && oppCntRaw.Value >= 0 ? (int)oppCntRaw.Value : -1;

                                                long? jobSecRaw = TvToLongOrDyn(tVals.GetValueOrDefault("JobSecurityStatus"));
                                                int jobSecurityStatus = jobSecRaw.HasValue ? (int)jobSecRaw.Value : -1;

                                                int boardConfidence = ReadDynamicsMetricAny(cVals, tVals,
                                                    "DebugBoardConfidenceOverallScore", "BoardConfidenceOverallGrade",
                                                    "BoardConfidenceOverallString", "BoardConfidence");
                                                int supporterConfidence = ReadDynamicsMetricAny(cVals, tVals,
                                                    "DebugSupporterConfidenceOverallScore", "SupporterConfidenceOverallGrade",
                                                    "SupporterConfidenceOverallString", "SupporterConfidence");

                                                var playerList = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                int playerCount = ClubAuditHelper.ClampPlayerCount(playerList != null ? playerList.Count : 0);

                                                var socialList = FirstNonEmptyTvList(
                                                    tVals.GetValueOrDefault("SocialGroupList"),
                                                    cVals.GetValueOrDefault("SocialGroupList"),
                                                    tVals.GetValueOrDefault("SocialGroups"),
                                                    cVals.GetValueOrDefault("SocialGroups"));
                                                var mentoringList = FirstNonEmptyTvList(tVals.GetValueOrDefault("MentoringGroups"), cVals.GetValueOrDefault("MentoringGroups"));
                                                var fallbackObjectiveList = FirstNonEmptyTvList(
                                                    cVals.GetValueOrDefault("ClubVisionObjectives"),
                                                    cVals.GetValueOrDefault("BoardObjectives"),
                                                    tVals.GetValueOrDefault("ClubVisionObjectives"));

                                                var playerRecords = new DynamicsPlayerRecord[playerCount];
                                                List<string> promiseJsons = new List<string>();
                                                List<string> socialJsons = new List<string>();
                                                List<string> mentoringJsons = new List<string>();
                                                List<string> objectiveJsons = new List<string>();
                                                int usedRamTurboFlag = 0;

                                                int sectionsRemaining = 5;
                                                Action finishSection = () =>
                                                {
                                                    if (Interlocked.Decrement(ref sectionsRemaining) != 0)
                                                        return;

                                                    try
                                                    {
                                                        sw.Stop();
                                                        bool usedRamTurbo = Volatile.Read(ref usedRamTurboFlag) != 0;
                                                        var validPlayers = playerRecords.Where(p => p != null).ToList();

                                                        // Fill missing atmosphere from live squad morale average if engine didn't expose direct scalar
                                                        int effAtmo = atmosphere;
                                                        if (effAtmo < 0)
                                                        {
                                                            var moraleSamples = validPlayers.Where(p => p.Morale > 0).ToList();
                                                            if (moraleSamples.Count > 0)
                                                            {
                                                                double avgM = moraleSamples.Average(p => p.Morale <= 20 ? p.Morale * 5.0 : (double)p.Morale);
                                                                int unhappyCnt = validPlayers.Count(p => p.IsUnhappy);
                                                                effAtmo = Math.Max(0, Math.Min(100, (int)Math.Round(avgM - unhappyCnt * 3.5)));
                                                            }
                                                            else
                                                            {
                                                                effAtmo = 0;
                                                            }
                                                        }

                                                        int effCohesion = cohesion >= 0 ? cohesion : -1;
                                                        int effSupport = managerSupport >= 0 ? managerSupport : -1;
                                                        int effBoard = boardConfidence >= 0 ? boardConfidence : -1;
                                                        int effSupporter = supporterConfidence >= 0 ? supporterConfidence : -1;

                                                        // Synthesize social groups from player SocialGroup tags if team list was empty
                                                        if (socialJsons.Count == 0 && validPlayers.Count > 0)
                                                        {
                                                            socialJsons = SynthesizeSocialGroupsFromPlayers(validPlayers);
                                                        }

                                                        var sb = new StringBuilder(4096);
                                                        sb.Append("{\"ok\":true,");
                                                        sb.Append($"\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},");
                                                        sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                                                        sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                                                        sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");
                                                        sb.Append("\"metrics\":{");
                                                        sb.Append($"\"atmosphere\":{MiniJson.Num(effAtmo)},");
                                                        sb.Append($"\"atmosphereLabel\":{MiniJson.Esc(atmosphereLabel ?? "")},");
                                                        sb.Append($"\"atmosphereDesc\":{MiniJson.Esc(atmosphereDesc ?? "")},");
                                                        sb.Append($"\"cohesion\":{MiniJson.Num(effCohesion)},");
                                                        sb.Append($"\"cohesionLabel\":{MiniJson.Esc(cohesionLabel ?? "")},");
                                                        sb.Append($"\"cohesionDesc\":{MiniJson.Esc(cohesionDesc ?? "")},");
                                                        sb.Append($"\"managerSupport\":{MiniJson.Num(effSupport)},");
                                                        sb.Append($"\"managerSupportLabel\":{MiniJson.Esc(managerSupportLabel ?? "")},");
                                                        sb.Append($"\"managerSupportDesc\":{MiniJson.Esc(managerSupportDesc ?? "")},");
                                                        sb.Append($"\"supportiveCount\":{MiniJson.Num(supportiveCount)},");
                                                        sb.Append($"\"neutralCount\":{MiniJson.Num(neutralCount)},");
                                                        sb.Append($"\"opposingCount\":{MiniJson.Num(opposingCount)},");
                                                        sb.Append($"\"jobSecurityStatus\":{MiniJson.Num(jobSecurityStatus)},");
                                                        sb.Append($"\"boardConfidence\":{MiniJson.Num(effBoard)},");
                                                        sb.Append($"\"supporterConfidence\":{MiniJson.Num(effSupporter)}");
                                                        sb.Append("},");
                                                        sb.Append($"\"promises\":[{string.Join(",", promiseJsons)}],");
                                                        sb.Append($"\"socialGroups\":[{string.Join(",", socialJsons)}],");
                                                        sb.Append($"\"mentoringGroups\":[{string.Join(",", mentoringJsons)}],");
                                                        sb.Append($"\"boardObjectives\":[{string.Join(",", objectiveJsons)}],");
                                                        sb.Append($"\"players\":[{string.Join(",", validPlayers.Select(p => p.Json))}]");
                                                        sb.Append("}");
                                                        safeDone(sb.ToString());
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        Plugin.WriteLog("HandleDynamics finalize error: " + ex.Message);
                                                        safeDone(BuildEmptyDynamicsJson(false, "Dynamics assembly failed: " + ex.Message, clubName, gameDate ?? ""));
                                                    }
                                                };

                                                // Section 1: Players (RAM Turbo when ready, resilient fallback if ctx=1 Players timed out)
                                                if (playerCount > 0)
                                                {
                                                    ReadDynamicsPlayers(playerList, playerCount, teamRef, clubRef, playerRecords, ramUsed =>
                                                    {
                                                        if (ramUsed) Volatile.Write(ref usedRamTurboFlag, 1);
                                                        finishSection();
                                                    });
                                                }
                                                else
                                                {
                                                    ResolveTeamPlayersListThen(teamRef, clubRef, fbPlayers =>
                                                    {
                                                        int fbCount = ClubAuditHelper.ClampPlayerCount(fbPlayers != null ? fbPlayers.Count : 0);
                                                        if (fbCount <= 0)
                                                        {
                                                            finishSection();
                                                            return;
                                                        }
                                                        playerRecords = new DynamicsPlayerRecord[fbCount];
                                                        ReadDynamicsPlayers(fbPlayers, fbCount, teamRef, clubRef, playerRecords, ramUsed =>
                                                        {
                                                            if (ramUsed) Volatile.Write(ref usedRamTurboFlag, 1);
                                                            finishSection();
                                                        });
                                                    });
                                                }

                                                // Section 2: Promises (live on _cachedMgrRef for managed club, fallback to team/club)
                                                Action<List<TypedValue>> runPromises = collectedSeeds =>
                                                {
                                                    ReadDynamicsPromises(collectedSeeds, gameDate ?? "", teamRef, clubRef, list =>
                                                    {
                                                        promiseJsons = list;
                                                        finishSection();
                                                    });
                                                };
                                                if (isManagedClub && _cachedMgrRef != null)
                                                {
                                                    BindObjPropsWithContext(
                                                        _cachedMgrRef,
                                                        new List<string>(DynamicsHelper.ManagerPromiseProps),
                                                        450,
                                                        false,
                                                        _cachedMgrRef,
                                                        teamRef,
                                                        clubRef,
                                                        (mVals, ___) =>
                                                        {
                                                            var seeds = CollectUniqueTypedListItems(
                                                                DynamicsHelper.MaxPromises,
                                                                mVals.GetValueOrDefault("HumanPlayerPromises"),
                                                                mVals.GetValueOrDefault("HumanBoardPromises"),
                                                                mVals.GetValueOrDefault("HumanOtherManagerPromises"),
                                                                mVals.GetValueOrDefault("HumanActivePromisesMadeList"),
                                                                tVals.GetValueOrDefault("HumanActivePromisesMadeList"),
                                                                cVals.GetValueOrDefault("HumanActivePromisesMadeList"));
                                                            runPromises(seeds);
                                                        });
                                                }
                                                else
                                                {
                                                    var seeds = CollectUniqueTypedListItems(
                                                        DynamicsHelper.MaxPromises,
                                                        tVals.GetValueOrDefault("HumanActivePromisesMadeList"),
                                                        cVals.GetValueOrDefault("HumanActivePromisesMadeList"),
                                                        tVals.GetValueOrDefault("ActivePromisesMadeByManager"),
                                                        cVals.GetValueOrDefault("ActivePromisesMadeByManager"),
                                                        tVals.GetValueOrDefault("HumanPlayerPromises"),
                                                        cVals.GetValueOrDefault("HumanPlayerPromises"),
                                                        cVals.GetValueOrDefault("HumanBoardPromises"),
                                                        tVals.GetValueOrDefault("Promises"),
                                                        cVals.GetValueOrDefault("Promises"));
                                                    runPromises(seeds);
                                                }

                                                // Section 3: Social Groups
                                                ReadDynamicsSocialGroups(socialList, teamRef, clubRef, list =>
                                                {
                                                    socialJsons = list;
                                                    finishSection();
                                                });

                                                // Section 4: Mentoring Groups
                                                ReadDynamicsMentoringGroups(mentoringList, teamRef, clubRef, list =>
                                                {
                                                    mentoringJsons = list;
                                                    finishSection();
                                                });

                                                // Section 5: Board / Club Vision Objectives (BoardRecruitmentObjectives with VisionIsUsingPerformanceData=false)
                                                ReadClubVisionObjectives(clubRef, teamRef, fallbackObjectiveList, list =>
                                                {
                                                    objectiveJsons = list;
                                                    finishSection();
                                                });
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog("HandleDynamics team bind error: " + ex.Message);
                                                safeDone(BuildEmptyDynamicsJson(false, ex.Message, clubName, gameDate ?? ""));
                                            }
                                        });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("HandleDynamics club bind error: " + ex.Message);
                                        safeDone(BuildEmptyDynamicsJson(false, ex.Message, "", gameDate ?? ""));
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleDynamics resolve error: " + ex.Message);
                                safeDone(BuildEmptyDynamicsJson(false, ex.Message, "", gameDate ?? ""));
                            }
                        });
                    });
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleDynamics outer error: " + ex.Message);
                safeDone(BuildEmptyDynamicsJson(false, ex.Message, "", ""));
            }
        }

        private DynamicsPlayerRecord BuildDynamicsPlayerRecord(
            int idx,
            InteropReference pref,
            Dictionary<string, TypedValue> vals,
            RamPlayerDynamicsSnapshot ramDyn)
        {
            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"dyn_{MiniJson.Num(idx)}");
            CacheEntity(refKey, pref);
            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

            string name = TvToStr(vals.GetValueOrDefault("FullName"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("Name"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
            string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("Position"));

            long ca;
            long pa;
            long morale;
            int leadership;
            int determination;
            int professionalism;
            int ambition;
            int loyalty;
            int pressure;
            int sportsmanship;
            int temperament;
            int controversy;
            int consistency;
            int importantMatches;

            if (ramDyn != null)
            {
                ca = ramDyn.Ca;
                pa = ramDyn.Pa;
                morale = ramDyn.Morale;
                leadership = CoachingAttrHelper.ClampAttr(ramDyn.Leadership);
                determination = CoachingAttrHelper.ClampAttr(ramDyn.Determination);
                professionalism = CoachingAttrHelper.ClampAttr(ramDyn.Professionalism);
                ambition = CoachingAttrHelper.ClampAttr(ramDyn.Ambition);
                loyalty = CoachingAttrHelper.ClampAttr(ramDyn.Loyalty);
                pressure = CoachingAttrHelper.ClampAttr(ramDyn.Pressure);
                sportsmanship = CoachingAttrHelper.ClampAttr(ramDyn.Sportsmanship);
                temperament = CoachingAttrHelper.ClampAttr(ramDyn.Temperament);
                controversy = CoachingAttrHelper.ClampAttr(ramDyn.Controversy);
                consistency = CoachingAttrHelper.ClampAttr(ramDyn.Consistency);
                importantMatches = CoachingAttrHelper.ClampAttr(ramDyn.ImportantMatches);
            }
            else
            {
                ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility"))
                    ?? TvToLong(vals.GetValueOrDefault("CurrentAbility")) ?? 0;
                pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility"))
                    ?? TvToLong(vals.GetValueOrDefault("PotentialAbility")) ?? 0;
                morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;

                leadership = ReadDynAttr(vals, "AttributeLeadership", "Leadership");
                determination = ReadDynAttr(vals, "AttributeDetermination", "Determination");
                professionalism = ReadDynAttr(vals, "AttributeProfessionalism", "Professionalism");
                ambition = ReadDynAttr(vals, "AttributeAmbition", "Ambition");
                loyalty = ReadDynAttr(vals, "AttributeLoyalty", "Loyalty");
                pressure = ReadDynAttr(vals, "AttributePressure", "Pressure");
                sportsmanship = ReadDynAttr(vals, "AttributeSportsmanship", "Sportsmanship");
                temperament = ReadDynAttr(vals, "AttributeTemperament", "Temperament");
                controversy = ReadDynAttr(vals, "AttributeControversy", "Controversy");
                consistency = ReadDynAttr(vals, "Consistency", null);
                importantMatches = ReadDynAttr(vals, "ImportantMatches", null);
            }

            long? hierHappiness = TvToLongOrDyn(vals.GetValueOrDefault("HierarchyOverallHappinessLevel"));
            long negCount = TvToLongOrDyn(vals.GetValueOrDefault("HappinessNegativesCount")) ?? 0;
            bool isUnhappy = TvToBool(vals.GetValueOrDefault("IsUnhappy"))
                || ClubAuditHelper.ComputeIsUnhappy(hierHappiness, negCount, morale);

            string happiness = TvToStrOrDyn(vals.GetValueOrDefault("HappinessSummary"));
            if (string.IsNullOrEmpty(happiness)) happiness = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));

            string personality = TvToStrOrDyn(vals.GetValueOrDefault("Personality"));
            string mediaHandling = TvToStrOrDyn(vals.GetValueOrDefault("MediaHandling"));
            string socialGroup = TvToStrOrDyn(vals.GetValueOrDefault("SocialGroup"));
            string squadInfluence = TvToStrOrDyn(vals.GetValueOrDefault("SquadInfluence"));
            string hierarchyTier = TvToStrOrDyn(vals.GetValueOrDefault("HierarchyTier"));
            if (string.IsNullOrEmpty(hierarchyTier)) hierarchyTier = squadInfluence;

            double trainingRating = DynamicsHelper.ClampTrainingRating(TvToDouble(vals.GetValueOrDefault("TrainingRating")));

            var sb = new StringBuilder(640);
            sb.Append("{");
            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
            sb.Append($"\"name\":{MiniJson.Esc(name ?? "")},");
            sb.Append($"\"age\":{MiniJson.Num(age)},");
            sb.Append($"\"position\":{MiniJson.Esc(pos ?? "")},");
            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
            sb.Append($"\"pa\":{MiniJson.Num(pa)},");
            sb.Append($"\"morale\":{MiniJson.Num(morale)},");
            sb.Append($"\"isUnhappy\":{(isUnhappy ? "true" : "false")},");
            sb.Append($"\"happiness\":{MiniJson.Esc(happiness ?? "")},");
            sb.Append($"\"personality\":{MiniJson.Esc(personality ?? "")},");
            sb.Append($"\"mediaHandling\":{MiniJson.Esc(mediaHandling ?? "")},");
            sb.Append($"\"socialGroup\":{MiniJson.Esc(socialGroup ?? "")},");
            sb.Append($"\"squadInfluence\":{MiniJson.Esc(squadInfluence ?? "")},");
            sb.Append($"\"hierarchyTier\":{MiniJson.Esc(hierarchyTier ?? "")},");
            sb.Append($"\"trainingRating\":{MiniJson.Num(trainingRating)},");
            sb.Append($"\"leadership\":{MiniJson.Num(leadership)},");
            sb.Append($"\"determination\":{MiniJson.Num(determination)},");
            sb.Append($"\"professionalism\":{MiniJson.Num(professionalism)},");
            sb.Append($"\"ambition\":{MiniJson.Num(ambition)},");
            sb.Append($"\"loyalty\":{MiniJson.Num(loyalty)},");
            sb.Append($"\"pressure\":{MiniJson.Num(pressure)},");
            sb.Append($"\"sportsmanship\":{MiniJson.Num(sportsmanship)},");
            sb.Append($"\"temperament\":{MiniJson.Num(temperament)},");
            sb.Append($"\"controversy\":{MiniJson.Num(controversy)},");
            sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
            sb.Append($"\"importantMatches\":{MiniJson.Num(importantMatches)}");
            sb.Append("}");

            return new DynamicsPlayerRecord
            {
                Json = sb.ToString(),
                Name = name ?? "",
                SocialGroup = socialGroup ?? "",
                Morale = morale,
                IsUnhappy = isUnhappy
            };
        }

        private void ReadDynamicsPlayers(
            Il2CppSystem.Collections.Generic.List<TypedValue> playerList,
            int playerCount,
            InteropReference teamRef,
            InteropReference clubRef,
            DynamicsPlayerRecord[] output,
            Action<bool> onComplete)
        {
            if (playerCount <= 0 || playerList == null)
            {
                onComplete(false);
                return;
            }

            int rem = playerCount;
            int ramHits = 0;
            bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
            var liteProps = useRamTurbo ? new List<string>(DynamicsHelper.PlayerDynamicsLiteProps) : null;
            List<string> fullProps = useRamTurbo ? null : new List<string>(DynamicsHelper.PlayerDynamicsProps);

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onComplete(Volatile.Read(ref ramHits) > 0);
            };

            for (int i = 0; i < playerCount; i++)
            {
                int idx = i;
                InteropReference pref = null;
                try { pref = playerList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                if (pref == null)
                {
                    tick();
                    continue;
                }

                int itemDone = 0;
                Action completeItem = () =>
                {
                    if (Interlocked.Exchange(ref itemDone, 1) == 0)
                        tick();
                };

                try
                {
                    CaptureSaveGuid(pref);
                    if (useRamTurbo)
                    {
                        BindObjPropsWithContext(pref, liteProps, 550, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                        {
                            bool handedOffToFallback = false;
                            try
                            {
                                long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                    && _ramEngine.TryReadPlayerDynamicsRam(dbIdx, uid, out var ramDyn))
                                {
                                    Interlocked.Increment(ref ramHits);
                                    output[idx] = BuildDynamicsPlayerRecord(idx, pref, vals, ramDyn);
                                }
                                else
                                {
                                    var fallbackProps = fullProps ?? (fullProps = new List<string>(DynamicsHelper.PlayerDynamicsProps));
                                    handedOffToFallback = true;
                                    BindObjPropsWithContext(pref, fallbackProps, 550, false, _cachedMgrRef, teamRef, clubRef, (fVals, __) =>
                                    {
                                        try
                                        {
                                            output[idx] = BuildDynamicsPlayerRecord(idx, pref, fVals, null);
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog("ReadDynamicsPlayers fallback error: " + ex.Message);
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
                                Plugin.WriteLog("ReadDynamicsPlayers item error: " + ex.Message);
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
                        BindObjPropsWithContext(pref, fullProps, 550, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                        {
                            try
                            {
                                output[idx] = BuildDynamicsPlayerRecord(idx, pref, vals, null);
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("ReadDynamicsPlayers item error: " + ex.Message);
                            }
                            finally
                            {
                                completeItem();
                            }
                        });
                    }
                }
                catch
                {
                    completeItem();
                }
            }
        }

        private void ReadDynamicsPromises(
            List<TypedValue> promiseSeeds,
            string gameDateIso,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>> onComplete)
        {
            int count = promiseSeeds != null ? Math.Min(promiseSeeds.Count, DynamicsHelper.MaxPromises) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            var dedupSigs = new string[count];
            int rem = count;
            var props = new List<string>(DynamicsHelper.PromiseProps);

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    var outList = new List<string>(count);
                    var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    for (int k = 0; k < count; k++)
                    {
                        if (string.IsNullOrEmpty(items[k])) continue;
                        string sig = dedupSigs[k];
                        if (!string.IsNullOrEmpty(sig) && !seen.Add(sig)) continue;
                        outList.Add(items[k]);
                    }
                    onComplete(outList);
                }
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue rawTv = promiseSeeds[i];
                if (rawTv == null || rawTv.IsNull)
                {
                    tick();
                    continue;
                }

                Action<Dictionary<string, TypedValue>> processPromiseVals = vals =>
                {
                    try
                    {
                        string id = TvToStr(vals.GetValueOrDefault("UniqueId"));
                        if (string.IsNullOrEmpty(id)) id = TvToStr(vals.GetValueOrDefault("Id"));
                        if (string.IsNullOrEmpty(id)) id = $"pr_{MiniJson.Num(idx)}";

                        string title = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStrOrDyn(vals.GetValueOrDefault("InteractionPromiseTitle")),
                            TvToStrOrDyn(vals.GetValueOrDefault("Title")),
                            TvToStrOrDyn(vals.GetValueOrDefault("InteractionPromiseDescription")),
                            TvToStrOrDyn(vals.GetValueOrDefault("Description")),
                            TvToStrOrDyn(vals.GetValueOrDefault("Name"))));

                        string status = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStrOrDyn(vals.GetValueOrDefault("InteractionPromiseStatusText")),
                            TvToStrOrDyn(vals.GetValueOrDefault("Status")),
                            TvToStrOrDyn(vals.GetValueOrDefault("State"))));

                        string dueRaw = FirstNonEmptyText(
                            FormatDateOrStr(vals.GetValueOrDefault("DueDate")),
                            FormatDateOrStr(vals.GetValueOrDefault("ExpiryDate")),
                            FormatDateOrStr(vals.GetValueOrDefault("EndDate")));
                        string dueIso = "";
                        if (GameDateFormatHelper.TryParseToIsoDate(dueRaw, out string parsedIso))
                            dueIso = parsedIso;
                        else
                            dueIso = MiniJson.CleanRichText(dueRaw ?? "");

                        long? directDays = TvToLongOrDyn(vals.GetValueOrDefault("InteractionPromiseDaysRemaining"))
                            ?? TvToLongOrDyn(vals.GetValueOrDefault("DaysLeft"))
                            ?? TvToLongOrDyn(vals.GetValueOrDefault("DaysRemaining"));
                        int daysLeft = DynamicsHelper.ComputeDaysLeft(dueIso, gameDateIso, directDays);
                        string risk = DynamicsHelper.ClassifyPromiseRisk(daysLeft, status);

                        string playerName = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStrOrDyn(vals.GetValueOrDefault("PlayerName")),
                            TvToStrOrDyn(vals.GetValueOrDefault("InteractionPromisePromiser"))));
                        string playerRefKey = "";

                        var personRef = AsLiveRef(vals.GetValueOrDefault("InteractionPromisePromiser"))
                            ?? AsLiveRef(vals.GetValueOrDefault("Player"))
                            ?? AsLiveRef(vals.GetValueOrDefault("Person"));

                        if (personRef != null && string.IsNullOrEmpty(playerName))
                        {
                            BindObjPropsWithContext(personRef, new List<string> { "UniqueId", "Name", "FullName" }, 250, false, _cachedMgrRef, teamRef, clubRef, (pv, __) =>
                            {
                                try
                                {
                                    long pUid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                    int pDbIdx = ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                                    playerRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, pDbIdx, "");
                                    if (!string.IsNullOrEmpty(playerRefKey)) CacheEntity(playerRefKey, personRef);
                                    playerName = MiniJson.CleanRichText(FirstNonEmptyText(
                                        TvToStr(pv.GetValueOrDefault("FullName")),
                                        TvToStr(pv.GetValueOrDefault("Name"))));
                                }
                                catch { }
                                if (!string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(playerName))
                                {
                                    items[idx] = BuildPromiseJson(id, playerName, playerRefKey, title, status, dueIso, daysLeft, risk);
                                    dedupSigs[idx] = $"{title}|{playerName}|{dueIso}";
                                }
                                tick();
                            });
                            return;
                        }

                        if (personRef != null)
                        {
                            int pDbIdx = ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                            if (pDbIdx >= 0)
                            {
                                playerRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, pDbIdx, "");
                                if (!string.IsNullOrEmpty(playerRefKey)) CacheEntity(playerRefKey, personRef);
                            }
                        }

                        if (!string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(playerName))
                        {
                            items[idx] = BuildPromiseJson(id, playerName, playerRefKey, title, status, dueIso, daysLeft, risk);
                            dedupSigs[idx] = $"{title}|{playerName}|{dueIso}";
                        }
                    }
                    catch { }
                    tick();
                };

                InteropReference itemRef = AsLiveRef(rawTv);
                DynamicReference dynRef = null;
                if (itemRef == null)
                {
                    try { dynRef = rawTv.Get()?.TryCast<DynamicReference>(); } catch { }
                }

                if (itemRef != null)
                {
                    try
                    {
                        BindObjPropsWithContext(itemRef, props, 350, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                        {
                            processPromiseVals(vals);
                        });
                    }
                    catch
                    {
                        tick();
                    }
                }
                else if (dynRef != null)
                {
                    var dynVals = new Dictionary<string, TypedValue>(props.Count);
                    for (int pi = 0; pi < props.Count; pi++)
                    {
                        string p = props[pi];
                        var v = ReadDynamicProp(dynRef, p);
                        if (v != null && !v.IsNull) dynVals[p] = v;
                    }
                    processPromiseVals(dynVals);
                }
                else
                {
                    string fallbackTitle = MiniJson.CleanRichText(TvToStrOrDyn(rawTv));
                    if (!string.IsNullOrEmpty(fallbackTitle))
                    {
                        items[idx] = BuildPromiseJson($"pr_{MiniJson.Num(idx)}", "", "", fallbackTitle, "", "", -1, "safe");
                        dedupSigs[idx] = fallbackTitle;
                    }
                    tick();
                }
            }
        }

        private void ReadDynamicsSocialGroups(
            Il2CppSystem.Collections.Generic.List<TypedValue> groupList,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>> onComplete)
        {
            int count = groupList != null ? Math.Min(groupList.Count, DynamicsHelper.MaxSocialGroups) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DynamicsHelper.SocialGroupProps);

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onComplete(items.Where(x => x != null).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue rawTv = null;
                InteropReference gRef = null;
                try
                {
                    rawTv = groupList[i];
                    gRef = rawTv?.Get()?.TryCast<InteropReference>();
                }
                catch { }

                if (gRef == null)
                {
                    string gName = TvToStrOrDyn(rawTv);
                    if (!string.IsNullOrEmpty(gName))
                    {
                        string gType = DynamicsHelper.NormalizeSocialGroupType("", gName);
                        items[idx] = BuildSocialGroupJson(gName, gType, 0, new List<string>());
                    }
                    tick();
                    continue;
                }

                try
                {
                    BindObjPropsWithContext(gRef, props, 350, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                    {
                        try
                        {
                            string name = TvToStrOrDyn(vals.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(name)) name = TvToStrOrDyn(vals.GetValueOrDefault("Title"));
                            string rawType = TvToStrOrDyn(vals.GetValueOrDefault("Type"));
                            if (string.IsNullOrEmpty(rawType)) rawType = TvToStrOrDyn(vals.GetValueOrDefault("GroupType"));
                            if (string.IsNullOrEmpty(rawType)) rawType = TvToStrOrDyn(vals.GetValueOrDefault("Tier"));
                            string gType = DynamicsHelper.NormalizeSocialGroupType(rawType, name);
                            long? explicitCount = TvToLongOrDyn(vals.GetValueOrDefault("MemberCount"));

                            var memberList = FirstNonEmptyTvList(vals.GetValueOrDefault("Members"), vals.GetValueOrDefault("Players"));
                            ExtractMemberNames(memberList, teamRef, clubRef, members =>
                            {
                                int mc = explicitCount.HasValue && explicitCount.Value > 0 ? (int)explicitCount.Value : members.Count;
                                if (!string.IsNullOrEmpty(name) || members.Count > 0)
                                    items[idx] = BuildSocialGroupJson(string.IsNullOrEmpty(name) ? $"Nhóm XH #{MiniJson.Num(idx + 1)}" : name, gType, mc, members);
                                tick();
                            });
                            return;
                        }
                        catch { }
                        tick();
                    });
                }
                catch
                {
                    tick();
                }
            }
        }

        private void ReadDynamicsMentoringGroups(
            Il2CppSystem.Collections.Generic.List<TypedValue> groupList,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>> onComplete)
        {
            int count = groupList != null ? Math.Min(groupList.Count, DynamicsHelper.MaxMentoringGroups) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DynamicsHelper.MentoringGroupProps);

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onComplete(items.Where(x => x != null).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                InteropReference gRef = null;
                try { gRef = groupList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                if (gRef == null)
                {
                    tick();
                    continue;
                }

                try
                {
                    BindObjPropsWithContext(gRef, props, 350, false, _cachedMgrRef, teamRef, clubRef, (vals, _) =>
                    {
                        try
                        {
                            string name = TvToStrOrDyn(vals.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(name)) name = TvToStrOrDyn(vals.GetValueOrDefault("Title"));
                            if (string.IsNullOrEmpty(name)) name = $"Nhóm Mentoring #{MiniJson.Num(idx + 1)}";

                            var memberList = FirstNonEmptyTvList(vals.GetValueOrDefault("Members"), vals.GetValueOrDefault("Players"));
                            ExtractMemberNames(memberList, teamRef, clubRef, members =>
                            {
                                if (members.Count > 0 || !string.IsNullOrEmpty(name))
                                    items[idx] = BuildMentoringGroupJson(name, members);
                                tick();
                            });
                            return;
                        }
                        catch { }
                        tick();
                    });
                }
                catch
                {
                    tick();
                }
            }
        }

        private void ReadClubVisionObjectives(
            InteropReference clubRef,
            InteropReference teamRef,
            Il2CppSystem.Collections.Generic.List<TypedValue> fallbackObjList,
            Action<List<string>> onComplete)
        {
            int doneFlag = 0;
            Action<List<string>> finishOnce = res =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onComplete(res ?? new List<string>());
            };

            if (clubRef == null)
            {
                ReadDynamicsBoardObjectiveList(fallbackObjList, teamRef, clubRef, null, finishOnce);
                return;
            }

            try
            {
                var visionCtx = new Dictionary<string, TypedValue>
                {
                    ["VisionIsUsingPerformanceData"] = TypedValue.Create(false)
                };

                BindObjPropsWithContextCore(
                    clubRef,
                    new List<string> { "BoardRecruitmentObjectives" },
                    500,
                    false,
                    _cachedMgrRef,
                    teamRef,
                    clubRef,
                    visionCtx,
                    null,
                    SettleDebounceMs,
                    (vVals, _, __) =>
                    {
                        try
                        {
                            var rawObjectivesTv = vVals.GetValueOrDefault("BoardRecruitmentObjectives");
                            var objList = TryGetTypedList(rawObjectivesTv);
                            if (objList == null && rawObjectivesTv != null && !rawObjectivesTv.IsNull)
                            {
                                DynamicReference containerDyn = null;
                                try { containerDyn = rawObjectivesTv.Get()?.TryCast<DynamicReference>(); } catch { }
                                if (containerDyn != null)
                                {
                                    objList = TryGetTypedList(ReadDynamicProp(containerDyn, "List"))
                                        ?? TryGetTypedList(ReadDynamicProp(containerDyn, "Items"))
                                        ?? TryGetTypedList(ReadDynamicProp(containerDyn, "Objectives"));
                                }
                            }

                            var effectiveList = (objList != null && objList.Count > 0) ? objList : fallbackObjList;
                            ReadDynamicsBoardObjectiveList(effectiveList, teamRef, clubRef, visionCtx, finishOnce);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("ReadClubVisionObjectives parse error: " + ex.Message);
                            finishOnce(new List<string>());
                        }
                    });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("ReadClubVisionObjectives bind error: " + ex.Message);
                finishOnce(new List<string>());
            }
        }

        private void ReadDynamicsBoardObjectiveList(
            Il2CppSystem.Collections.Generic.List<TypedValue> objList,
            InteropReference teamRef,
            InteropReference clubRef,
            Dictionary<string, TypedValue> extraCtx,
            Action<List<string>> onComplete)
        {
            int count = objList != null ? Math.Min(objList.Count, DynamicsHelper.MaxBoardObjectives) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            int rem = count;
            var props = new List<string>(DynamicsHelper.BoardObjectiveProps);

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onComplete(items.Where(x => !string.IsNullOrEmpty(x)).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue rawTv = null;
                InteropReference oRef = null;
                DynamicReference oDyn = null;
                try
                {
                    rawTv = objList[i];
                    oRef = AsLiveRef(rawTv);
                    if (oRef == null)
                        oDyn = rawTv?.Get()?.TryCast<DynamicReference>();
                }
                catch { }

                if (oDyn != null)
                {
                    try
                    {
                        string title = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "cvon", Cc("cvon"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Name", Cc("name"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Title", Cc("titl"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "DisplayValue", Cc("qvJ6")))));
                        string desc = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "gWCC", Cc("gWCC"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Description", Cc("desc"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "desc", Cc("desc")))));
                        string importance = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "coip", Cc("coip"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Importance")),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Priority"))));
                        string status = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "cvos", Cc("cvos"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Status"))));
                        string progress = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "cvop", Cc("cvop"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Progress"))));
                        string year = CleanVisionObjectiveText(FirstNonEmptyText(
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Viys", Cc("Viys"))),
                            TvToStrOrDyn(ReadDynamicProp(oDyn, "Year"))));

                        if (string.IsNullOrEmpty(title))
                            title = desc;
                        if (!string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(desc))
                            items[idx] = BuildBoardObjectiveJson(title, desc, importance, status, progress, year);
                    }
                    catch { }
                    tick();
                    continue;
                }

                if (oRef == null)
                {
                    string rawTitle = CleanVisionObjectiveText(TvToStrOrDyn(rawTv));
                    if (!string.IsNullOrEmpty(rawTitle))
                        items[idx] = BuildBoardObjectiveJson(rawTitle, "", "", "", "", "");
                    tick();
                    continue;
                }

                try
                {
                    BindObjPropsWithContextCore(
                        oRef,
                        props,
                        320,
                        false,
                        _cachedMgrRef,
                        teamRef,
                        clubRef,
                        extraCtx,
                        null,
                        SettleDebounceMs,
                        (vals, _, __) =>
                        {
                            try
                            {
                                string title = CleanVisionObjectiveText(FirstNonEmptyText(
                                    TvToStrOrDyn(vals.GetValueOrDefault("Name")),
                                    TvToStrOrDyn(vals.GetValueOrDefault("Title")),
                                    TvToStrOrDyn(vals.GetValueOrDefault("Description"))));
                                string desc = CleanVisionObjectiveText(TvToStrOrDyn(vals.GetValueOrDefault("Description")));
                                string importance = CleanVisionObjectiveText(FirstNonEmptyText(
                                    TvToStrOrDyn(vals.GetValueOrDefault("Importance")),
                                    TvToStrOrDyn(vals.GetValueOrDefault("Priority"))));
                                string status = CleanVisionObjectiveText(TvToStrOrDyn(vals.GetValueOrDefault("Status")));
                                string progress = CleanVisionObjectiveText(TvToStrOrDyn(vals.GetValueOrDefault("Progress")));
                                string year = CleanVisionObjectiveText(TvToStrOrDyn(vals.GetValueOrDefault("Year")));

                                if (string.IsNullOrEmpty(title))
                                    title = desc;
                                if (!string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(desc))
                                    items[idx] = BuildBoardObjectiveJson(title, desc, importance, status, progress, year);
                            }
                            catch { }
                            tick();
                        });
                }
                catch
                {
                    tick();
                }
            }
        }

        private static string CleanVisionObjectiveText(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string clean = DynamicValueHelper.SanitizeText(MiniJson.CleanRichText(raw)).Trim();
            return DynamicValueHelper.IsRawTypeNameDump(clean) ? "" : clean;
        }

        private void ExtractMemberNames(
            Il2CppSystem.Collections.Generic.List<TypedValue> memberList,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>> onComplete)
        {
            int count = memberList != null ? Math.Min(memberList.Count, 30) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var names = new string[count];
            int rem = count;
            var nameProps = new List<string> { "Name", "FullName" };

            Action tick = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                    onComplete(names.Where(n => !string.IsNullOrEmpty(n)).ToList());
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                TypedValue tv = null;
                InteropReference mRef = null;
                try
                {
                    tv = memberList[i];
                    mRef = tv?.Get()?.TryCast<InteropReference>();
                }
                catch { }

                if (mRef == null)
                {
                    names[idx] = TvToStrOrDyn(tv);
                    tick();
                    continue;
                }

                try
                {
                    BindObjPropsWithContext(mRef, nameProps, 220, false, _cachedMgrRef, teamRef, clubRef, (mv, _) =>
                    {
                        try
                        {
                            string n = TvToStr(mv.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(n)) n = TvToStr(mv.GetValueOrDefault("FullName"));
                            names[idx] = n;
                        }
                        catch { }
                        tick();
                    });
                }
                catch
                {
                    tick();
                }
            }
        }

        private bool ReadDynamicsFeedback(
            Dictionary<string, TypedValue> primary,
            Dictionary<string, TypedValue> secondary,
            string prop,
            bool signedScale,
            out int pct,
            out string label,
            out string desc)
        {
            pct = -1;
            label = "";
            desc = "";

            TypedValue[] candidates = new[]
            {
                primary != null ? primary.GetValueOrDefault(prop) : null,
                secondary != null ? secondary.GetValueOrDefault(prop) : null
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                var tv = candidates[i];
                if (tv == null || tv.IsNull) continue;

                DynamicReference dyn = null;
                try { dyn = tv.Get()?.TryCast<DynamicReference>(); } catch { }
                if (dyn == null) continue;

                long? pct100 = TvToLongOrDyn(ReadDynamicProp(dyn, "CurrentDynamicSupportValue100", Cc("A1kV")));
                long? rawSigned = TvToLongOrDyn(ReadDynamicProp(dyn, "CurrentDynamicSupportValue", Cc("A1kQ")));
                string shortText = TvToStrOrDyn(ReadDynamicProp(dyn, "CurrentDynamicSupportStringShort", Cc("KfsX")));
                string longText = TvToStrOrDyn(ReadDynamicProp(dyn, "CurrentDynamicSupportStringLong", Cc("MMb2")));
                if (string.IsNullOrEmpty(longText))
                    longText = TvToStrOrDyn(ReadDynamicProp(dyn, "Description", Cc("desc")));

                DynamicsHelper.ExtractFeedbackValues(
                    pct100, rawSigned, shortText, longText, signedScale,
                    out int p, out string lbl, out string dsc);

                if (pct < 0 && p >= 0) pct = p;
                if (string.IsNullOrEmpty(label) && !string.IsNullOrEmpty(lbl)) label = lbl;
                if (string.IsNullOrEmpty(desc) && !string.IsNullOrEmpty(dsc)) desc = dsc;

                if (pct >= 0 && !string.IsNullOrEmpty(label) && !string.IsNullOrEmpty(desc))
                    return true;
            }

            return pct >= 0 || !string.IsNullOrEmpty(label) || !string.IsNullOrEmpty(desc);
        }

        private List<TypedValue> CollectUniqueTypedListItems(int maxItems, params TypedValue[] listCandidates)
        {
            var collected = new List<TypedValue>();
            if (listCandidates == null || maxItems <= 0) return collected;

            var seenKeys = new HashSet<string>(StringComparer.Ordinal);
            for (int c = 0; c < listCandidates.Length && collected.Count < maxItems; c++)
            {
                var list = TryGetTypedList(listCandidates[c]);
                if (list == null || list.Count == 0) continue;

                for (int i = 0; i < list.Count && collected.Count < maxItems; i++)
                {
                    TypedValue item = null;
                    try { item = list[i]; } catch { }
                    if (item == null || item.IsNull) continue;

                    string key = "";
                    try
                    {
                        var iref = AsLiveRef(item);
                        if (iref != null)
                        {
                            key = SafePersistentId(iref);
                            if (string.IsNullOrEmpty(key))
                                key = "ref:" + iref.Pointer.ToInt64().ToString(CultureInfo.InvariantCulture);
                        }
                        else
                        {
                            var dyn = item.Get()?.TryCast<DynamicReference>();
                            if (dyn != null && dyn.Pointer != IntPtr.Zero)
                                key = "dyn:" + dyn.Pointer.ToInt64().ToString(CultureInfo.InvariantCulture);
                        }
                    }
                    catch { }

                    if (!string.IsNullOrEmpty(key) && !seenKeys.Add(key))
                        continue;

                    collected.Add(item);
                }
            }
            return collected;
        }

        private int ReadDynamicsMetricAny(
            Dictionary<string, TypedValue> primary,
            Dictionary<string, TypedValue> secondary,
            params string[] props)
        {
            if (props == null) return -1;
            for (int i = 0; i < props.Length; i++)
            {
                int v = ReadDynamicsMetric(primary, secondary, props[i]);
                if (v >= 0) return v;
            }
            return -1;
        }

        private int ReadDynamicsMetric(
            Dictionary<string, TypedValue> primary,
            Dictionary<string, TypedValue> secondary,
            string prop)
        {
            var tv1 = primary != null ? primary.GetValueOrDefault(prop) : null;
            int v1 = DynamicsHelper.NormalizeMetricPct(TvToLongOrDyn(tv1), TvToStrOrDyn(tv1));
            if (v1 >= 0) return v1;

            var tv2 = secondary != null ? secondary.GetValueOrDefault(prop) : null;
            int v2 = DynamicsHelper.NormalizeMetricPct(TvToLongOrDyn(tv2), TvToStrOrDyn(tv2));
            return v2;
        }

        private int ReadDynAttr(Dictionary<string, TypedValue> vals, string primary, string fallback)
        {
            long? v = null;
            if (!string.IsNullOrEmpty(primary))
                v = TvToAttrInt(vals.GetValueOrDefault(primary));
            if (!v.HasValue && !string.IsNullOrEmpty(fallback))
                v = TvToAttrInt(vals.GetValueOrDefault(fallback));
            return CoachingAttrHelper.ClampAttr(v);
        }

        private static Il2CppSystem.Collections.Generic.List<TypedValue> FirstNonEmptyTvList(params TypedValue[] candidates)
        {
            if (candidates == null) return null;
            for (int i = 0; i < candidates.Length; i++)
            {
                try
                {
                    var list = candidates[i]?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (list != null && list.Count > 0) return list;
                }
                catch { }
            }
            return null;
        }

        private static List<string> SynthesizeSocialGroupsFromPlayers(List<DynamicsPlayerRecord> players)
        {
            var grouped = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
            foreach (var p in players)
            {
                string sg = string.IsNullOrWhiteSpace(p.SocialGroup) ? "" : p.SocialGroup.Trim();
                if (string.IsNullOrEmpty(sg)) continue;
                if (!grouped.TryGetValue(sg, out var list))
                {
                    list = new List<string>();
                    grouped[sg] = list;
                }
                if (!string.IsNullOrEmpty(p.Name))
                    list.Add(p.Name);
            }

            var result = new List<string>();
            foreach (var kv in grouped.OrderByDescending(k => k.Value.Count))
            {
                string gType = DynamicsHelper.NormalizeSocialGroupType("", kv.Key);
                result.Add(BuildSocialGroupJson(kv.Key, gType, kv.Value.Count, kv.Value));
            }
            return result;
        }

        private static string BuildPromiseJson(
            string id, string playerName, string playerRefKey,
            string title, string status, string dueDate, int daysLeft, string risk)
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"id\":{MiniJson.Esc(id ?? "")},");
            sb.Append($"\"playerName\":{MiniJson.Esc(playerName ?? "")},");
            sb.Append($"\"playerRefKey\":{MiniJson.Esc(playerRefKey ?? "")},");
            sb.Append($"\"title\":{MiniJson.Esc(title ?? "")},");
            sb.Append($"\"status\":{MiniJson.Esc(status ?? "")},");
            sb.Append($"\"dueDate\":{MiniJson.Esc(dueDate ?? "")},");
            sb.Append($"\"daysLeft\":{MiniJson.Num(daysLeft)},");
            sb.Append($"\"risk\":{MiniJson.Esc(risk ?? "safe")}");
            sb.Append("}");
            return sb.ToString();
        }

        private static string BuildSocialGroupJson(string name, string type, int memberCount, List<string> members)
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"name\":{MiniJson.Esc(name ?? "")},");
            sb.Append($"\"type\":{MiniJson.Esc(type ?? "other")},");
            sb.Append($"\"memberCount\":{MiniJson.Num(memberCount)},");
            sb.Append("\"members\":[");
            for (int i = 0; i < members.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(members[i] ?? ""));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static string BuildMentoringGroupJson(string name, List<string> members)
        {
            var sb = new StringBuilder(192);
            sb.Append("{");
            sb.Append($"\"name\":{MiniJson.Esc(name ?? "")},");
            sb.Append("\"members\":[");
            for (int i = 0; i < members.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(members[i] ?? ""));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static string BuildBoardObjectiveJson(
            string title, string description, string importance, string status, string progress, string year)
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"title\":{MiniJson.Esc(title ?? "")},");
            sb.Append($"\"description\":{MiniJson.Esc(description ?? "")},");
            sb.Append($"\"importance\":{MiniJson.Esc(importance ?? "")},");
            sb.Append($"\"status\":{MiniJson.Esc(status ?? "")},");
            sb.Append($"\"progress\":{MiniJson.Esc(progress ?? "")},");
            sb.Append($"\"year\":{MiniJson.Esc(year ?? "")}");
            sb.Append("}");
            return sb.ToString();
        }

        private static string BuildEmptyDynamicsJson(bool ok, string error, string clubName, string gameDate, long elapsedMs = 0)
        {
            var sb = new StringBuilder(384);
            sb.Append($"{{\"ok\":{(ok ? "true" : "false")},\"ramTurbo\":false,\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            if (!string.IsNullOrEmpty(error))
                sb.Append($"\"error\":{MiniJson.Esc(error)},");
            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");
            sb.Append("\"metrics\":{\"atmosphere\":0,\"atmosphereLabel\":\"\",\"atmosphereDesc\":\"\",\"cohesion\":0,\"cohesionLabel\":\"\",\"cohesionDesc\":\"\",\"managerSupport\":0,\"managerSupportLabel\":\"\",\"managerSupportDesc\":\"\",\"supportiveCount\":-1,\"neutralCount\":-1,\"opposingCount\":-1,\"jobSecurityStatus\":-1,\"boardConfidence\":0,\"supporterConfidence\":0},");
            sb.Append("\"promises\":[],\"socialGroups\":[],\"mentoringGroups\":[],\"boardObjectives\":[],\"players\":[]}");
            return sb.ToString();
        }
    }
}
