using System;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class LiveMatchHelper
    {
        public const int MaxLivePlayers = 44;
        public const int MaxLiveEvents = 40;
        public const int MaxMomentumPoints = 120;
        public const int ProbeTimeoutMs = 105;
        public const int NextFixtureTimeoutMs = 85;
        public const int MatchReadTimeoutMs = 240;
        public const int SubItemTimeoutMs = 150;

        public static readonly string[] GameMatchProbeProps = new[]
        {
            "CurrentMatch", "ActiveMatch", "Match", "MatchDugout",
            "InMatch", "IsInMatch", "LiveMatch"
        };

        public static readonly string[] ManagerMatchProbeProps = new[]
        {
            "CurrentMatch", "ActiveMatch", "Match", "MatchDugout",
            "InMatch", "IsInMatch", "LiveMatch"
        };

        public static readonly string[] TeamMatchAndNextProps = new[]
        {
            "Name", "UniqueId",
            "CurrentMatch", "ActiveMatch", "Match", "LiveMatch",
            "NextFixture", "NextMatch", "NextOpponent"
        };

        public static readonly string[] NextFixtureProps = new[]
        {
            "Opponent", "OpponentName", "NextOpponent",
            "HomeTeam", "AwayTeam", "HomeTeamName", "AwayTeamName",
            "Competition", "CompetitionName", "CompName",
            "Date", "FixtureDate", "MatchDate", "DateString",
            "IsHome", "HomeOrAway", "Venue", "Stadium", "StadiumName"
        };

        public static readonly string[] MatchTelemetryProps = new[]
        {
            "HomeTeamName", "AwayTeamName", "HomeTeam", "AwayTeam",
            "HomeScore", "AwayScore", "HomeGoals", "AwayGoals",
            "Minute", "MatchMinute", "Clock", "Time",
            "Period", "MatchPeriod", "Half", "Phase",
            "IsHomeManaged", "IsHome",
            "HomeXg", "AwayXg", "HomeExpectedGoals", "AwayExpectedGoals",
            "HomeShots", "AwayShots", "HomeShotsOnTarget", "AwayShotsOnTarget",
            "HomePossession", "AwayPossession",
            "HomeCorners", "AwayCorners",
            "HomeFouls", "AwayFouls",
            "Momentum", "MomentumPoints", "XgStory",
            "HomePlayers", "AwayPlayers", "MatchPlayers", "Lineup",
            "TimelineEvents", "MatchEvents"
        };

        public static readonly string[] LivePlayerProps = new[]
        {
            "UniqueId", "Name", "PositionCombinedString", "NaturalPositionShortString", "Position",
            "Side", "IsHome", "TeamSide",
            "Rating", "MatchRating",
            "Condition", "Fitness", "Fatigue",
            "Goals", "Assists", "YellowCards", "RedCard", "RedCards",
            "IsSubbedOff", "SubbedOff", "Xg", "ExpectedGoals",
            "IsInjured", "CurrentInjury", "Player", "Person"
        };

        public static readonly string[] LiveEventProps = new[]
        {
            "Minute", "Time", "Type", "EventType", "Kind",
            "Side", "IsHome", "Text", "Description", "Summary", "PlayerName"
        };

        public static string NormalizePeriod(string rawPeriod, int minute)
        {
            string s = MiniJson.CleanRichText(rawPeriod ?? "").Trim().ToUpperInvariant();
            if (!string.IsNullOrEmpty(s))
            {
                if (s == "HT" || s.Contains("HALF TIME") || s.Contains("HALFTIME") || s == "BREAK")
                    return "HT";
                if (s == "FT" || s.Contains("FULL TIME") || s.Contains("FULLTIME") || s.Contains("FINISHED") || s.Contains("ENDED"))
                    return "FT";
                if (s == "ET" || s.Contains("EXTRA") || s.Contains("PEN"))
                    return "ET";
                if (s == "2H" || s == "2" || s.Contains("SECOND"))
                    return "2H";
                if (s == "1H" || s == "1" || s.Contains("FIRST"))
                    return "1H";
            }

            if (minute > 90) return "ET";
            if (minute > 45) return "2H";
            return "1H";
        }

        public static string NormalizeEventType(string rawType, string fallbackText)
        {
            string s = (MiniJson.CleanRichText(rawType ?? "") + " " + MiniJson.CleanRichText(fallbackText ?? ""))
                .Trim()
                .ToLowerInvariant();
            if (s.Contains("red") || s.Contains("sent off") || s.Contains("dismiss"))
                return "red";
            if (s.Contains("yellow") || s.Contains("book") || s.Contains("caution"))
                return "yellow";
            if (s.Contains("goal") || s.Contains("scored") || s.Contains("penalty scored") || s.Contains("own goal"))
                return "goal";
            if (s.Contains("injur") || s.Contains("knock") || s.Contains("hurt"))
                return "injury";
            if (s.Contains("sub") || s.Contains("replaces") || s.Contains("substitution"))
                return "sub";
            return "chance";
        }

        public static int NormalizeConditionPct(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value)) return 0;
            double v = raw.Value;
            if (v <= 0) return 0;
            if (v > 100.0) v = v / 100.0;
            int pct = (int)Math.Round(v);
            if (pct < 0) return 0;
            if (pct > 100) return 100;
            return pct;
        }

        public static int ClampMomentum(double raw)
        {
            if (double.IsNaN(raw) || double.IsInfinity(raw)) return 0;
            double v = raw;
            if (Math.Abs(v) > 0.0 && Math.Abs(v) <= 1.0) v *= 100.0;
            int iv = (int)Math.Round(v);
            if (iv < -100) return -100;
            if (iv > 100) return 100;
            return iv;
        }

        public static double ClampNonNegative(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value)) return 0.0;
            return raw.Value < 0.0 ? 0.0 : raw.Value;
        }

        public static int ClampNonNegativeInt(long? raw)
        {
            if (!raw.HasValue || raw.Value < 0) return 0;
            return raw.Value > int.MaxValue ? int.MaxValue : (int)raw.Value;
        }

        public static string BuildStandbyJson(
            string gameDate,
            string nextOpponent,
            string nextCompetition,
            string nextDate,
            bool nextIsHome,
            string nextVenue)
        {
            var sb = new StringBuilder(256);
            sb.Append("{\"ok\":true,\"inMatch\":false,\"status\":\"standby\",");
            if (!string.IsNullOrWhiteSpace(nextOpponent))
            {
                sb.Append("\"nextMatch\":{");
                sb.Append("\"opponent\":").Append(MiniJson.Esc(nextOpponent)).Append(',');
                sb.Append("\"competition\":").Append(MiniJson.Esc(nextCompetition ?? "")).Append(',');
                sb.Append("\"date\":").Append(MiniJson.Esc(nextDate ?? "")).Append(',');
                sb.Append("\"isHome\":").Append(nextIsHome ? "true" : "false").Append(',');
                sb.Append("\"venue\":").Append(MiniJson.Esc(nextVenue ?? ""));
                sb.Append("},");
            }
            else
            {
                sb.Append("\"nextMatch\":null,");
            }
            sb.Append("\"gameDate\":").Append(MiniJson.Esc(gameDate ?? "")).Append('}');
            return sb.ToString();
        }
    }

    internal sealed partial class BridgeController
    {
        private struct LivePlayerTask
        {
            public TypedValue Value;
            public string Side;
        }

        // ==================== /api/match/live (v6.0 Live Match Telemetry) ====================
        private void HandleLiveMatch(Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> safeDone = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                {
                    try { onDone?.Invoke(json); } catch { }
                }
            };

            try
            {
                if (!EnsureSubsystems(out var err))
                {
                    safeDone($"{{\"ok\":false,\"inMatch\":false,\"status\":\"offline\",\"error\":{MiniJson.Esc(err)},\"nextMatch\":null,\"gameDate\":\"\"}}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    EnsureGameDateIsoThen(gameDate =>
                    {
                        try
                        {
                            ProbeLiveMatchContext(gameDate ?? "", safeDone);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleLiveMatch probe error: " + ex.Message);
                            safeDone(LiveMatchHelper.BuildStandbyJson(gameDate ?? "", "", "", "", true, ""));
                        }
                    });
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleLiveMatch fatal error: " + ex.Message);
                safeDone($"{{\"ok\":false,\"inMatch\":false,\"status\":\"offline\",\"error\":{MiniJson.Esc(ex.Message)},\"nextMatch\":null,\"gameDate\":\"\"}}");
            }
        }

        private void ProbeLiveMatchContext(string gameDate, Action<string> safeDone)
        {
            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }
            InteropReference mgrRef = _cachedMgrRef;
            InteropReference teamRef = _cachedTeamRef;
            InteropReference clubRef = _cachedClubRef;

            Dictionary<string, TypedValue> gameVals = new Dictionary<string, TypedValue>();
            Dictionary<string, TypedValue> mgrVals = new Dictionary<string, TypedValue>();
            Dictionary<string, TypedValue> teamVals = new Dictionary<string, TypedValue>();

            int pending = (gameRef != null ? 1 : 0) + (mgrRef != null ? 1 : 0) + (teamRef != null ? 1 : 0);
            if (pending == 0)
            {
                safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                return;
            }

            Action onProbeComplete = () =>
            {
                if (Interlocked.Decrement(ref pending) != 0) return;
                try
                {
                    ProcessLiveMatchProbeResults(gameDate, gameVals, mgrVals, teamVals, safeDone);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("ProcessLiveMatchProbeResults error: " + ex.Message);
                    safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                }
            };

            if (gameRef != null)
            {
                BindObjPropsWithContext(
                    gameRef,
                    new List<string>(LiveMatchHelper.GameMatchProbeProps),
                    LiveMatchHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) gameVals = vals; } catch { }
                        finally { onProbeComplete(); }
                    });
            }

            if (mgrRef != null)
            {
                BindObjPropsWithContext(
                    mgrRef,
                    new List<string>(LiveMatchHelper.ManagerMatchProbeProps),
                    LiveMatchHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) mgrVals = vals; } catch { }
                        finally { onProbeComplete(); }
                    });
            }

            if (teamRef != null)
            {
                BindObjPropsWithContext(
                    teamRef,
                    new List<string>(LiveMatchHelper.TeamMatchAndNextProps),
                    LiveMatchHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) teamVals = vals; } catch { }
                        finally { onProbeComplete(); }
                    });
            }
        }

        private void ProcessLiveMatchProbeResults(
            string gameDate,
            Dictionary<string, TypedValue> gameVals,
            Dictionary<string, TypedValue> mgrVals,
            Dictionary<string, TypedValue> teamVals,
            Action<string> safeDone)
        {
            string managedTeamName = "";
            long managedTeamUid = 0;
            try
            {
                managedTeamName = TvToStrOrDyn(teamVals.GetValueOrDefault("Name"));
                managedTeamUid = TvToLong(teamVals.GetValueOrDefault("UniqueId")) ?? 0;
            }
            catch { }

            bool flagInMatch =
                TvToBool(gameVals.GetValueOrDefault("InMatch")) ||
                TvToBool(gameVals.GetValueOrDefault("IsInMatch")) ||
                TvToBool(mgrVals.GetValueOrDefault("InMatch")) ||
                TvToBool(mgrVals.GetValueOrDefault("IsInMatch"));

            TypedValue matchTv = PickFirstNonNullObject(
                gameVals,
                new[] { "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout" });
            if (matchTv == null)
            {
                matchTv = PickFirstNonNullObject(
                    mgrVals,
                    new[] { "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout" });
            }
            if (matchTv == null)
            {
                matchTv = PickFirstNonNullObject(
                    teamVals,
                    new[] { "CurrentMatch", "ActiveMatch", "LiveMatch", "Match" });
            }

            if (matchTv == null)
            {
                EmitStandbyWithNextFixture(gameDate, managedTeamName, teamVals, safeDone);
                return;
            }

            ReadLiveMatchTelemetry(matchTv, flagInMatch, gameDate, managedTeamName, managedTeamUid, teamVals, safeDone);
        }

        private static TypedValue PickFirstNonNullObject(Dictionary<string, TypedValue> dict, string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                if (!dict.TryGetValue(keys[i], out var tv) || tv == null || tv.IsNull) continue;
                try
                {
                    if (tv.Get() != null) return tv;
                }
                catch { }
            }
            return null;
        }

        private void EmitStandbyWithNextFixture(
            string gameDate,
            string managedTeamName,
            Dictionary<string, TypedValue> teamVals,
            Action<string> safeDone)
        {
            TypedValue nextFixTv = PickFirstNonNullObject(teamVals, new[] { "NextFixture", "NextMatch" });
            TypedValue nextOppTv = teamVals.GetValueOrDefault("NextOpponent");

            if (nextFixTv == null)
            {
                string directOpp = "";
                try { directOpp = TvToStrOrDyn(nextOppTv); } catch { }
                if (!string.IsNullOrWhiteSpace(directOpp))
                {
                    safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, directOpp, "", "", true, ""));
                    return;
                }

                // Try reading Name if NextOpponent is an InteropReference / DynamicReference
                if (nextOppTv != null && !nextOppTv.IsNull)
                {
                    ReadDynamicOrInteropProps(nextOppTv, new List<string> { "Name" }, LiveMatchHelper.NextFixtureTimeoutMs, oppVals =>
                    {
                        string oppName = "";
                        try { oppName = TvToStrOrDyn(oppVals.GetValueOrDefault("Name")); } catch { }
                        safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, oppName, "", "", true, ""));
                    });
                    return;
                }

                safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                return;
            }

            ReadDynamicOrInteropProps(nextFixTv, new List<string>(LiveMatchHelper.NextFixtureProps), LiveMatchHelper.NextFixtureTimeoutMs, fVals =>
            {
                try
                {
                    string homeName = FirstNonEmptyText(
                        TvToStrOrDyn(fVals.GetValueOrDefault("HomeTeamName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("HomeTeam")));
                    string awayName = FirstNonEmptyText(
                        TvToStrOrDyn(fVals.GetValueOrDefault("AwayTeamName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("AwayTeam")));
                    string opponent = FirstNonEmptyText(
                        TvToStrOrDyn(fVals.GetValueOrDefault("OpponentName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("Opponent")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("NextOpponent")),
                        TvToStrOrDyn(nextOppTv));

                    bool isHome = true;
                    var isHomeTv = fVals.GetValueOrDefault("IsHome");
                    if (isHomeTv != null && !isHomeTv.IsNull)
                    {
                        isHome = TvToBool(isHomeTv);
                    }
                    else
                    {
                        string hoa = TvToStrOrDyn(fVals.GetValueOrDefault("HomeOrAway")).ToLowerInvariant();
                        if (hoa.Contains("away") || hoa == "a")
                            isHome = false;
                        else if (!string.IsNullOrWhiteSpace(managedTeamName) && !string.IsNullOrWhiteSpace(awayName) &&
                                 string.Equals(managedTeamName.Trim(), awayName.Trim(), StringComparison.OrdinalIgnoreCase))
                            isHome = false;
                    }

                    if (string.IsNullOrWhiteSpace(opponent))
                    {
                        if (isHome && !string.IsNullOrWhiteSpace(awayName)) opponent = awayName;
                        else if (!isHome && !string.IsNullOrWhiteSpace(homeName)) opponent = homeName;
                        else opponent = FirstNonEmptyText(awayName, homeName);
                    }

                    string competition = FirstNonEmptyText(
                        TvToStrOrDyn(fVals.GetValueOrDefault("CompetitionName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("CompName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("Competition")));

                    string dateStr = FirstNonEmptyText(
                        FormatDateOrStr(fVals.GetValueOrDefault("Date")),
                        FormatDateOrStr(fVals.GetValueOrDefault("FixtureDate")),
                        FormatDateOrStr(fVals.GetValueOrDefault("MatchDate")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("DateString")));

                    string venue = FirstNonEmptyText(
                        TvToStrOrDyn(fVals.GetValueOrDefault("Venue")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("StadiumName")),
                        TvToStrOrDyn(fVals.GetValueOrDefault("Stadium")));

                    safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, opponent, competition, dateStr, isHome, venue));
                }
                catch
                {
                    safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                }
            });
        }

        private void ReadLiveMatchTelemetry(
            TypedValue matchTv,
            bool flagInMatch,
            string gameDate,
            string managedTeamName,
            long managedTeamUid,
            Dictionary<string, TypedValue> teamVals,
            Action<string> safeDone)
        {
            InteropReference matchRef = null;
            try { matchRef = matchTv.Get()?.TryCast<InteropReference>(); } catch { }

            Action<Dictionary<string, TypedValue>> onMatchProps = mVals =>
            {
                try
                {
                    if (mVals == null || mVals.Count == 0)
                    {
                        EmitStandbyWithNextFixture(gameDate, managedTeamName, teamVals, safeDone);
                        return;
                    }

                    string homeTeamName = FirstNonEmptyText(
                        TvToStrOrDyn(mVals.GetValueOrDefault("HomeTeamName")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("HomeTeam")));
                    string awayTeamName = FirstNonEmptyText(
                        TvToStrOrDyn(mVals.GetValueOrDefault("AwayTeamName")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("AwayTeam")));

                    int minute = LiveMatchHelper.ClampNonNegativeInt(
                        TvToStatLong(mVals.GetValueOrDefault("Minute"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("MatchMinute"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("Clock"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("Time")));

                    string rawPeriod = FirstNonEmptyText(
                        TvToStrOrDyn(mVals.GetValueOrDefault("Period")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("MatchPeriod")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("Half")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("Phase")));

                    bool hasLiveSignal =
                        flagInMatch ||
                        !string.IsNullOrWhiteSpace(homeTeamName) ||
                        !string.IsNullOrWhiteSpace(awayTeamName) ||
                        !string.IsNullOrWhiteSpace(rawPeriod) ||
                        minute > 0 ||
                        mVals.ContainsKey("HomePlayers") ||
                        mVals.ContainsKey("MatchPlayers") ||
                        mVals.ContainsKey("HomeScore");

                    if (!hasLiveSignal)
                    {
                        EmitStandbyWithNextFixture(gameDate, managedTeamName, teamVals, safeDone);
                        return;
                    }

                    int homeScore = LiveMatchHelper.ClampNonNegativeInt(
                        TvToStatLong(mVals.GetValueOrDefault("HomeScore"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("HomeGoals")));
                    int awayScore = LiveMatchHelper.ClampNonNegativeInt(
                        TvToStatLong(mVals.GetValueOrDefault("AwayScore"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("AwayGoals")));

                    double homeXg = LiveMatchHelper.ClampNonNegative(
                        TvToStatDouble(mVals.GetValueOrDefault("HomeXg"))
                        ?? TvToStatDouble(mVals.GetValueOrDefault("HomeExpectedGoals")));
                    double awayXg = LiveMatchHelper.ClampNonNegative(
                        TvToStatDouble(mVals.GetValueOrDefault("AwayXg"))
                        ?? TvToStatDouble(mVals.GetValueOrDefault("AwayExpectedGoals")));

                    int homeShots = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("HomeShots")));
                    int awayShots = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("AwayShots")));
                    int homeSot = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("HomeShotsOnTarget")));
                    int awaySot = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("AwayShotsOnTarget")));

                    int homePoss = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("HomePossession")));
                    int awayPoss = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("AwayPossession")));
                    if (homePoss == 0 && awayPoss == 0)
                    {
                        homePoss = 50;
                        awayPoss = 50;
                    }
                    else if (homePoss > 0 && awayPoss == 0 && homePoss <= 100)
                    {
                        awayPoss = 100 - homePoss;
                    }
                    else if (awayPoss > 0 && homePoss == 0 && awayPoss <= 100)
                    {
                        homePoss = 100 - awayPoss;
                    }

                    int homeCorners = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("HomeCorners")));
                    int awayCorners = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("AwayCorners")));
                    int homeFouls = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("HomeFouls")));
                    int awayFouls = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(mVals.GetValueOrDefault("AwayFouls")));

                    bool isHomeManaged = true;
                    var isHomeManagedTv = mVals.GetValueOrDefault("IsHomeManaged") ?? mVals.GetValueOrDefault("IsHome");
                    if (isHomeManagedTv != null && !isHomeManagedTv.IsNull)
                    {
                        isHomeManaged = TvToBool(isHomeManagedTv);
                    }
                    else if (!string.IsNullOrWhiteSpace(managedTeamName) && !string.IsNullOrWhiteSpace(awayTeamName) &&
                             string.Equals(managedTeamName.Trim(), awayTeamName.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        isHomeManaged = false;
                    }

                    string period = LiveMatchHelper.NormalizePeriod(rawPeriod, minute);

                    // Parse synchronous momentum points (positive = managed team momentum)
                    var momentumJson = ParseMomentumList(
                        mVals.GetValueOrDefault("Momentum")
                        ?? mVals.GetValueOrDefault("MomentumPoints")
                        ?? mVals.GetValueOrDefault("XgStory"),
                        !isHomeManaged);

                    // Resolve team names (if nested InteropReferences), players, and events asynchronously
                    var homeTeamTv = mVals.GetValueOrDefault("HomeTeam");
                    var awayTeamTv = mVals.GetValueOrDefault("AwayTeam");
                    bool needHomeTeamObj = string.IsNullOrWhiteSpace(homeTeamName) && homeTeamTv != null && !homeTeamTv.IsNull;
                    bool needAwayTeamObj = string.IsNullOrWhiteSpace(awayTeamName) && awayTeamTv != null && !awayTeamTv.IsNull;

                    var homePlayersList = TryGetTypedList(mVals.GetValueOrDefault("HomePlayers"));
                    var awayPlayersList = TryGetTypedList(mVals.GetValueOrDefault("AwayPlayers"));
                    var combinedPlayersList = TryGetTypedList(
                        mVals.GetValueOrDefault("MatchPlayers") ?? mVals.GetValueOrDefault("Lineup"));
                    var eventsList = TryGetTypedList(
                        mVals.GetValueOrDefault("TimelineEvents") ?? mVals.GetValueOrDefault("MatchEvents"));

                    var playerTasks = new List<LivePlayerTask>();
                    if (homePlayersList != null)
                    {
                        int n = Math.Min(homePlayersList.Count, LiveMatchHelper.MaxLivePlayers / 2);
                        for (int i = 0; i < n; i++)
                        {
                            try
                            {
                                if (homePlayersList[i] != null && !homePlayersList[i].IsNull)
                                    playerTasks.Add(new LivePlayerTask { Value = homePlayersList[i], Side = "home" });
                            }
                            catch { }
                        }
                    }
                    if (awayPlayersList != null)
                    {
                        int n = Math.Min(awayPlayersList.Count, LiveMatchHelper.MaxLivePlayers / 2);
                        for (int i = 0; i < n; i++)
                        {
                            try
                            {
                                if (awayPlayersList[i] != null && !awayPlayersList[i].IsNull)
                                    playerTasks.Add(new LivePlayerTask { Value = awayPlayersList[i], Side = "away" });
                            }
                            catch { }
                        }
                    }
                    if (playerTasks.Count == 0 && combinedPlayersList != null)
                    {
                        int n = Math.Min(combinedPlayersList.Count, LiveMatchHelper.MaxLivePlayers);
                        for (int i = 0; i < n; i++)
                        {
                            try
                            {
                                if (combinedPlayersList[i] != null && !combinedPlayersList[i].IsNull)
                                    playerTasks.Add(new LivePlayerTask { Value = combinedPlayersList[i], Side = "" });
                            }
                            catch { }
                        }
                    }

                    var eventTasks = new List<TypedValue>();
                    if (eventsList != null)
                    {
                        int n = Math.Min(eventsList.Count, LiveMatchHelper.MaxLiveEvents);
                        for (int i = 0; i < n; i++)
                        {
                            try { if (eventsList[i] != null && !eventsList[i].IsNull) eventTasks.Add(eventsList[i]); } catch { }
                        }
                    }

                    var playerItems = new string[playerTasks.Count];
                    var eventItems = new string[eventTasks.Count];
                    int totalSub = (needHomeTeamObj ? 1 : 0) + (needAwayTeamObj ? 1 : 0) + playerTasks.Count + eventTasks.Count;

                    Action emitFinal = () =>
                    {
                        try
                        {
                            var sb = new StringBuilder(2048);
                            sb.Append("{\"ok\":true,\"inMatch\":true,\"status\":\"live\",");
                            sb.Append("\"gameDate\":").Append(MiniJson.Esc(gameDate)).Append(',');
                            sb.Append("\"homeTeamName\":").Append(MiniJson.Esc(string.IsNullOrWhiteSpace(homeTeamName) ? "Đội nhà" : homeTeamName)).Append(',');
                            sb.Append("\"awayTeamName\":").Append(MiniJson.Esc(string.IsNullOrWhiteSpace(awayTeamName) ? "Đội khách" : awayTeamName)).Append(',');
                            sb.Append("\"homeScore\":").Append(MiniJson.Num(homeScore)).Append(',');
                            sb.Append("\"awayScore\":").Append(MiniJson.Num(awayScore)).Append(',');
                            sb.Append("\"minute\":").Append(MiniJson.Num(minute)).Append(',');
                            sb.Append("\"period\":").Append(MiniJson.Esc(period)).Append(',');
                            sb.Append("\"isHomeManaged\":").Append(isHomeManaged ? "true" : "false").Append(',');
                            sb.Append("\"homeXg\":").Append(MiniJson.Num(homeXg)).Append(',');
                            sb.Append("\"awayXg\":").Append(MiniJson.Num(awayXg)).Append(',');
                            sb.Append("\"homeShots\":").Append(MiniJson.Num(homeShots)).Append(',');
                            sb.Append("\"awayShots\":").Append(MiniJson.Num(awayShots)).Append(',');
                            sb.Append("\"homeShotsOnTarget\":").Append(MiniJson.Num(homeSot)).Append(',');
                            sb.Append("\"awayShotsOnTarget\":").Append(MiniJson.Num(awaySot)).Append(',');
                            sb.Append("\"homePossession\":").Append(MiniJson.Num(homePoss)).Append(',');
                            sb.Append("\"awayPossession\":").Append(MiniJson.Num(awayPoss)).Append(',');
                            sb.Append("\"homeCorners\":").Append(MiniJson.Num(homeCorners)).Append(',');
                            sb.Append("\"awayCorners\":").Append(MiniJson.Num(awayCorners)).Append(',');
                            sb.Append("\"homeFouls\":").Append(MiniJson.Num(homeFouls)).Append(',');
                            sb.Append("\"awayFouls\":").Append(MiniJson.Num(awayFouls)).Append(',');
                            sb.Append("\"momentum\":[").Append(string.Join(",", momentumJson)).Append("],");

                            sb.Append("\"players\":[");
                            bool firstP = true;
                            for (int i = 0; i < playerItems.Length; i++)
                            {
                                if (playerItems[i] == null) continue;
                                if (!firstP) sb.Append(',');
                                sb.Append(playerItems[i]);
                                firstP = false;
                            }
                            sb.Append("],");

                            sb.Append("\"events\":[");
                            bool firstE = true;
                            for (int i = 0; i < eventItems.Length; i++)
                            {
                                if (eventItems[i] == null) continue;
                                if (!firstE) sb.Append(',');
                                sb.Append(eventItems[i]);
                                firstE = false;
                            }
                            sb.Append("]}");

                            safeDone(sb.ToString());
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("EmitLiveMatchJson error: " + ex.Message);
                            safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                        }
                    };

                    if (totalSub == 0)
                    {
                        emitFinal();
                        return;
                    }

                    int remSub = totalSub;
                    Action subDone = () =>
                    {
                        if (Interlocked.Decrement(ref remSub) == 0)
                            emitFinal();
                    };

                    if (needHomeTeamObj)
                    {
                        ReadDynamicOrInteropProps(homeTeamTv, new List<string> { "Name", "UniqueId" }, LiveMatchHelper.SubItemTimeoutMs, tVals =>
                        {
                            try
                            {
                                string n = TvToStrOrDyn(tVals.GetValueOrDefault("Name"));
                                if (!string.IsNullOrWhiteSpace(n)) homeTeamName = n;
                                long uid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                if (uid > 0 && (uid == managedTeamUid || uid == _cachedClubUid))
                                    isHomeManaged = true;
                            }
                            catch { }
                            finally { subDone(); }
                        });
                    }

                    if (needAwayTeamObj)
                    {
                        ReadDynamicOrInteropProps(awayTeamTv, new List<string> { "Name", "UniqueId" }, LiveMatchHelper.SubItemTimeoutMs, tVals =>
                        {
                            try
                            {
                                string n = TvToStrOrDyn(tVals.GetValueOrDefault("Name"));
                                if (!string.IsNullOrWhiteSpace(n)) awayTeamName = n;
                                long uid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                if (uid > 0 && (uid == managedTeamUid || uid == _cachedClubUid))
                                    isHomeManaged = false;
                            }
                            catch { }
                            finally { subDone(); }
                        });
                    }

                    var pProps = new List<string>(LiveMatchHelper.LivePlayerProps);
                    for (int i = 0; i < playerTasks.Count; i++)
                    {
                        int idx = i;
                        var pTv = playerTasks[i].Value;
                        string defaultSide = playerTasks[i].Side;

                        ReadDynamicOrInteropProps(pTv, pProps, LiveMatchHelper.SubItemTimeoutMs, pVals =>
                        {
                            try
                            {
                                playerItems[idx] = BuildLivePlayerJson(pTv, pVals, defaultSide, idx);
                            }
                            catch { }
                            finally { subDone(); }
                        });
                    }

                    var eProps = new List<string>(LiveMatchHelper.LiveEventProps);
                    for (int i = 0; i < eventTasks.Count; i++)
                    {
                        int idx = i;
                        var eTv = eventTasks[i];
                        ReadDynamicOrInteropProps(eTv, eProps, LiveMatchHelper.SubItemTimeoutMs, eVals =>
                        {
                            try
                            {
                                eventItems[idx] = BuildLiveEventJson(eVals);
                            }
                            catch { }
                            finally { subDone(); }
                        });
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("ReadLiveMatchTelemetry parse error: " + ex.Message);
                    safeDone(LiveMatchHelper.BuildStandbyJson(gameDate, "", "", "", true, ""));
                }
            };

            var telemetryProps = new List<string>(LiveMatchHelper.MatchTelemetryProps);
            if (matchRef != null)
            {
                BindObjPropsWithContext(
                    matchRef,
                    telemetryProps,
                    LiveMatchHelper.MatchReadTimeoutMs,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    (vals, _) => onMatchProps(vals));
            }
            else
            {
                ReadDynamicOrInteropProps(matchTv, telemetryProps, LiveMatchHelper.MatchReadTimeoutMs, onMatchProps);
            }
        }

        private string BuildLivePlayerJson(
            TypedValue pTv,
            Dictionary<string, TypedValue> pVals,
            string defaultSide,
            int index)
        {
            if (pVals == null || pVals.Count == 0) return null;

            string name = TvToStrOrDyn(pVals.GetValueOrDefault("Name"));
            long uid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;

            InteropReference pref = null;
            try { pref = pTv?.Get()?.TryCast<InteropReference>(); } catch { }
            if (pref == null)
            {
                try { pref = pVals.GetValueOrDefault("Player")?.Get()?.TryCast<InteropReference>(); } catch { }
            }
            if (pref == null)
            {
                try { pref = pVals.GetValueOrDefault("Person")?.Get()?.TryCast<InteropReference>(); } catch { }
            }

            string refKey = "";
            if (pref != null)
            {
                CaptureSaveGuid(pref);
                int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"live_{MiniJson.Num(index)}");
                CacheEntity(refKey, pref);
                if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);
            }
            else if (uid > 0)
            {
                refKey = $"p_{MiniJson.Num(uid)}";
            }
            else
            {
                refKey = $"live_{MiniJson.Num(index)}";
            }

            if (string.IsNullOrWhiteSpace(name) && uid <= 0) return null;

            string position = FirstNonEmptyText(
                TvToStrOrDyn(pVals.GetValueOrDefault("Position")),
                TvToStrOrDyn(pVals.GetValueOrDefault("PositionCombinedString")),
                TvToStrOrDyn(pVals.GetValueOrDefault("NaturalPositionShortString")));

            string side = defaultSide;
            if (string.IsNullOrEmpty(side))
            {
                string rawSide = FirstNonEmptyText(
                    TvToStrOrDyn(pVals.GetValueOrDefault("Side")),
                    TvToStrOrDyn(pVals.GetValueOrDefault("TeamSide"))).ToLowerInvariant();
                if (rawSide.Contains("away") || rawSide == "a")
                {
                    side = "away";
                }
                else if (rawSide.Contains("home") || rawSide == "h")
                {
                    side = "home";
                }
                else
                {
                    var isHomeTv = pVals.GetValueOrDefault("IsHome");
                    side = (isHomeTv != null && !isHomeTv.IsNull && !TvToBool(isHomeTv)) ? "away" : "home";
                }
            }

            double rating = LiveMatchHelper.ClampNonNegative(
                TvToStatDouble(pVals.GetValueOrDefault("Rating"))
                ?? TvToStatDouble(pVals.GetValueOrDefault("MatchRating")));
            if (rating > 10.0 && rating <= 100.0) rating /= 10.0;
            if (rating > 10.0) rating = 10.0;

            int condition = LiveMatchHelper.NormalizeConditionPct(
                TvToStatDouble(pVals.GetValueOrDefault("Condition"))
                ?? TvToStatDouble(pVals.GetValueOrDefault("Fitness")));

            int fatigue = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(pVals.GetValueOrDefault("Fatigue")));
            int goals = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(pVals.GetValueOrDefault("Goals")));
            int assists = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(pVals.GetValueOrDefault("Assists")));
            int yellowCards = LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(pVals.GetValueOrDefault("YellowCards")));

            bool redCard = TvToBool(pVals.GetValueOrDefault("RedCard"))
                || LiveMatchHelper.ClampNonNegativeInt(TvToStatLong(pVals.GetValueOrDefault("RedCards"))) > 0;
            bool isSubbedOff = TvToBool(pVals.GetValueOrDefault("IsSubbedOff"))
                || TvToBool(pVals.GetValueOrDefault("SubbedOff"));

            double xg = LiveMatchHelper.ClampNonNegative(
                TvToStatDouble(pVals.GetValueOrDefault("Xg"))
                ?? TvToStatDouble(pVals.GetValueOrDefault("ExpectedGoals")));

            bool isInjured = TvToBool(pVals.GetValueOrDefault("IsInjured"))
                || !string.IsNullOrWhiteSpace(TvToStrOrDyn(pVals.GetValueOrDefault("CurrentInjury")));

            var sb = new StringBuilder(256);
            sb.Append('{');
            sb.Append("\"refKey\":").Append(MiniJson.Esc(refKey)).Append(',');
            sb.Append("\"uid\":").Append(MiniJson.Num(uid)).Append(',');
            sb.Append("\"name\":").Append(MiniJson.Esc(string.IsNullOrWhiteSpace(name) ? $"Cầu thủ #{MiniJson.Num(index + 1)}" : name)).Append(',');
            sb.Append("\"position\":").Append(MiniJson.Esc(position)).Append(',');
            sb.Append("\"side\":").Append(MiniJson.Esc(side)).Append(',');
            sb.Append("\"rating\":").Append(MiniJson.Num(rating)).Append(',');
            sb.Append("\"condition\":").Append(MiniJson.Num(condition)).Append(',');
            sb.Append("\"fatigue\":").Append(MiniJson.Num(fatigue)).Append(',');
            sb.Append("\"goals\":").Append(MiniJson.Num(goals)).Append(',');
            sb.Append("\"assists\":").Append(MiniJson.Num(assists)).Append(',');
            sb.Append("\"yellowCards\":").Append(MiniJson.Num(yellowCards)).Append(',');
            sb.Append("\"redCard\":").Append(redCard ? "true" : "false").Append(',');
            sb.Append("\"isSubbedOff\":").Append(isSubbedOff ? "true" : "false").Append(',');
            sb.Append("\"xg\":").Append(MiniJson.Num(xg)).Append(',');
            sb.Append("\"isInjured\":").Append(isInjured ? "true" : "false");
            sb.Append('}');
            return sb.ToString();
        }

        private string BuildLiveEventJson(Dictionary<string, TypedValue> eVals)
        {
            if (eVals == null || eVals.Count == 0) return null;

            int minute = LiveMatchHelper.ClampNonNegativeInt(
                TvToStatLong(eVals.GetValueOrDefault("Minute"))
                ?? TvToStatLong(eVals.GetValueOrDefault("Time")));

            string rawType = FirstNonEmptyText(
                TvToStrOrDyn(eVals.GetValueOrDefault("Type")),
                TvToStrOrDyn(eVals.GetValueOrDefault("EventType")),
                TvToStrOrDyn(eVals.GetValueOrDefault("Kind")));

            string text = FirstNonEmptyText(
                TvToStrOrDyn(eVals.GetValueOrDefault("Text")),
                TvToStrOrDyn(eVals.GetValueOrDefault("Description")),
                TvToStrOrDyn(eVals.GetValueOrDefault("Summary")),
                TvToStrOrDyn(eVals.GetValueOrDefault("PlayerName")));

            if (string.IsNullOrWhiteSpace(text) && string.IsNullOrWhiteSpace(rawType))
                return null;

            string eventType = LiveMatchHelper.NormalizeEventType(rawType, text);

            string rawSide = TvToStrOrDyn(eVals.GetValueOrDefault("Side")).ToLowerInvariant();
            string side = "home";
            if (rawSide.Contains("away") || rawSide == "a")
            {
                side = "away";
            }
            else if (rawSide.Contains("home") || rawSide == "h")
            {
                side = "home";
            }
            else
            {
                var isHomeTv = eVals.GetValueOrDefault("IsHome");
                if (isHomeTv != null && !isHomeTv.IsNull && !TvToBool(isHomeTv))
                    side = "away";
            }

            var sb = new StringBuilder(160);
            sb.Append('{');
            sb.Append("\"minute\":").Append(MiniJson.Num(minute)).Append(',');
            sb.Append("\"type\":").Append(MiniJson.Esc(eventType)).Append(',');
            sb.Append("\"side\":").Append(MiniJson.Esc(side)).Append(',');
            sb.Append("\"text\":").Append(MiniJson.Esc(string.IsNullOrWhiteSpace(text) ? rawType : text));
            sb.Append('}');
            return sb.ToString();
        }

        private List<string> ParseMomentumList(TypedValue listTv, bool invertSign)
        {
            var result = new List<string>();
            var list = TryGetTypedList(listTv);
            if (list == null || list.Count == 0) return result;

            int count = Math.Min(list.Count, LiveMatchHelper.MaxMomentumPoints);
            for (int i = 0; i < count; i++)
            {
                try
                {
                    var item = list[i];
                    if (item == null || item.IsNull) continue;

                    int minute = i + 1;
                    double? val = TvToDouble(item);
                    if (!val.HasValue)
                    {
                        var dyn = item.Get()?.TryCast<DynamicReference>();
                        if (dyn != null)
                        {
                            var minTv = ReadDynamicProp(dyn, "Minute") ?? ReadDynamicProp(dyn, "Time") ?? ReadDynamicProp(dyn, "X");
                            var valTv = ReadDynamicProp(dyn, "Value") ?? ReadDynamicProp(dyn, "Momentum") ?? ReadDynamicProp(dyn, "Score") ?? ReadDynamicProp(dyn, "Y");
                            long? parsedMin = TvToStatLong(minTv);
                            if (parsedMin.HasValue && parsedMin.Value >= 0)
                                minute = (int)parsedMin.Value;
                            val = TvToStatDouble(valTv);
                        }
                    }

                    if (!val.HasValue) continue;
                    double signedVal = invertSign ? -val.Value : val.Value;
                    int clamped = LiveMatchHelper.ClampMomentum(signedVal);
                    result.Add($"{{\"minute\":{MiniJson.Num(minute)},\"value\":{MiniJson.Num(clamped)}}}");
                }
                catch { }
            }
            return result;
        }

        private static Il2CppSystem.Collections.Generic.List<TypedValue> TryGetTypedList(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                return tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
            }
            catch
            {
                return null;
            }
        }

        private static string FirstNonEmptyText(params string[] candidates)
        {
            if (candidates == null) return "";
            for (int i = 0; i < candidates.Length; i++)
            {
                string c = MiniJson.CleanRichText(candidates[i] ?? "").Trim();
                if (!string.IsNullOrEmpty(c) && c != "-" && c != "--")
                    return c;
            }
            return "";
        }
    }
}
