using System;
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
    internal static class TrainingProHelper
    {
        public const int MaxSquadPlayers = 45;
        public const int MaxMentoringGroups = 10;
        public const int MaxMentoringMembers = 12;
        public const int MaxSuggestedPlayers = 8;
        public const double DefaultPraiseThreshold = 8.0;
        public const double DefaultWarnThreshold = 6.5;

        public static readonly string[] TeamRootProps = new[]
        {
            "Name",
            "TeamTraining",
            "MentoringGroups",
            "TeamSquad",
            "Players",
            "TrainingFacilitiesLongString"
        };

        public static readonly string[] TeamTrainingProps = new[]
        {
            "AverageTrainingRating",
            "AverageTrainingRating100",
            "LastWeekTrainingCategoryName",
            "LastWeekTrainingTemplateName",
            "TrainingPerformanceMonthlyString",
            "TrainingPerformanceStatus",
            "IndividualTrainingOverview",
            "CurrentWeekTraining",
            "AttackingUnit",
            "DefensiveUnit",
            "MidfieldUnit",
            "GoalkeepingUnit",
            "AttackingTacticalAttributesTooltip",
            "DefendingTacticalAttributesTooltip",
            "PossessionTacticalAttributesTooltip",
            "GoalkeepingAttributesTooltip",
            "TrainingSquad"
        };

        public static readonly string[] CalendarProps = new[]
        {
            "Title",
            "GeneralTrainingHumanControlled",
            "DaysOverview",
            "SmallDaysOverview",
            "IsTrainingCalendar"
        };

        public static readonly string[] CalendarWeekProps = new[]
        {
            "TrainingScheduleName",
            "ScheduleCategoryDisplayName",
            "ScheduleDescription",
            "WeekStartDate",
            "WeekOverrideText",
            "CanEditTrainingSchedule",
            "CanResetTrainingSchedule",
            "TrainingIntensitiesAverage",
            "ScheduleImpactAverage",
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday"
        };

        public static readonly string[] CalendarDayProps = new[]
        {
            "DayOfTheWeek",
            "DayOfTheMonth",
            "IsCurrentDay",
            "HasDayPassed",
            "TrainingIntensitiesAverage",
            "Events"
        };

        public static readonly string[] TrainingUnitProps = new[]
        {
            "Name",
            "Type",
            "InvolvementLevel",
            "NextWeekInvolvementLevel",
            "TopAttributes",
            "NextWeekTopAttributes"
        };

        public static readonly string[] IndividualOverviewProps = new[]
        {
            "NotableDevelopments",
            "PlayerImprovementCount",
            "PlayerRegressionCount"
        };

        public static readonly string[] MentoringGroupProps = new[]
        {
            "Name",
            "UniqueId",
            "IsValid",
            "Count",
            "MaxValue",
            "Players",
            "SuggestedPlayers",
            "CanAutoSelectMentoringGroup",
            "MentoringGroupPlayerOne",
            "MentoringGroupPlayerTwo",
            "MentoringGroupPlayerThree"
        };

        public static readonly string[] MentoringMemberProps = new[]
        {
            "Name",
            "FullName",
            "UniqueId",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "Position",
            "Personality",
            "SquadInfluence",
            "HierarchyTier",
            "MentoringEffect"
        };

        public static readonly string[] SquadPlayerLiteProps = new[]
        {
            "Name",
            "FullName",
            "UniqueId",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "Position",
            "IsGoalkeeper",
            "PlayerTraining",
            "HappinessTraining",
            "MatchLoadDescription",
            "MatchLoad",
            "MentoringEffect",
            "InjuryPreventingTraining",
            "Personality",
            "SocialGroup",
            "SquadInfluence",
            "HierarchyTier"
        };

        public static readonly string[] PlayerTrainingSubProps = new[]
        {
            "TrainingRating",
            "TrainingRatingAndColour",
            "TrainingPosition",
            "Workload",
            "LoadDetail"
        };

        public static string ClassifyTrainingPerformance(double rating)
        {
            if (double.IsNaN(rating) || double.IsInfinity(rating) || rating <= 0.0)
                return "normal";
            if (rating >= DefaultPraiseThreshold)
                return "praise";
            if (rating >= 7.25)
                return "good";
            if (rating > DefaultWarnThreshold)
                return "normal";
            return "warn";
        }

        public static string FormatMentoringEffect(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            switch (clean)
            {
                case "0": return "";
                case "1": return "Ít ảnh hưởng";
                case "2": return "Ảnh hưởng vừa";
                case "3": return "Ảnh hưởng lớn";
                case "4": return "Ảnh hưởng rất lớn";
                default:
                    if (int.TryParse(clean, NumberStyles.Integer, CultureInfo.InvariantCulture, out _))
                        return "";
                    return clean;
            }
        }

        public static string FormatUnitType(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            if (clean == "0" || clean == "1" || clean == "2" || clean == "3"
                || int.TryParse(clean, NumberStyles.Integer, CultureInfo.InvariantCulture, out _))
                return "";
            return clean;
        }

        public static List<string> ParseTooltipAttributes(string tooltip, int maxItems = 6)
        {
            var result = new List<string>();
            if (string.IsNullOrWhiteSpace(tooltip)) return result;
            string cleaned = MiniJson.CleanRichText(tooltip).Trim();
            if (string.IsNullOrEmpty(cleaned)) return result;
            // Strip leading category prefix if present (e.g., "Tấn công - Chiến thuật Bình tĩnh, Chạy chỗ")
            int commaIdx = cleaned.IndexOf(',');
            if (commaIdx > 0)
            {
                string[] parts = cleaned.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < parts.Length && result.Count < maxItems; i++)
                {
                    string item = parts[i].Trim();
                    if (i == 0)
                    {
                        int dashIdx = item.LastIndexOf(" - ", StringComparison.Ordinal);
                        if (dashIdx >= 0 && dashIdx + 3 < item.Length)
                        {
                            string tail = item.Substring(dashIdx + 3).Trim();
                            // e.g. "Chiến thuật Bình tĩnh" -> keep tail after "Chiến thuật "/"Kỹ thuật "/"Tổng thể "
                            string[] prefixes = new[] { "Chiến thuật ", "Kỹ thuật ", "Tổng thể ", "Tactical ", "Technical ", "Overall " };
                            for (int p = 0; p < prefixes.Length; p++)
                            {
                                if (tail.StartsWith(prefixes[p], StringComparison.OrdinalIgnoreCase))
                                {
                                    tail = tail.Substring(prefixes[p].Length).Trim();
                                    break;
                                }
                            }
                            item = tail;
                        }
                    }
                    if (!string.IsNullOrEmpty(item) && !result.Contains(item))
                        result.Add(item);
                }
            }
            else if (cleaned.Length <= 48)
            {
                result.Add(cleaned);
            }
            return result;
        }

        public static List<(string DayOfWeek, string Label)> ParseCurrentWeekStringGrid(IReadOnlyList<string> rawItems)
        {
            var result = new List<(string DayOfWeek, string Label)>();
            if (rawItems == null || rawItems.Count < 7) return result;
            int stride = rawItems.Count / 7;
            if (stride < 1 || rawItems.Count % 7 != 0) return result;
            for (int d = 0; d < 7; d++)
            {
                int baseIdx = d * stride;
                string dayName = MiniJson.CleanRichText(rawItems[baseIdx] ?? "").Trim();
                var sessions = new List<string>();
                for (int s = 1; s < stride; s++)
                {
                    string cell = MiniJson.CleanRichText(rawItems[baseIdx + s] ?? "").Trim();
                    if (!string.IsNullOrEmpty(cell) && cell != "-" && !sessions.Contains(cell))
                        sessions.Add(cell);
                }
                result.Add((dayName, string.Join(" · ", sessions)));
            }
            return result;
        }

        public static double NormalizeTrainingRating(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value))
                return 0.0;
            double v = raw.Value;
            if (v <= 0.0) return 0.0;
            if (v > 100.0 && v <= 1000.0) v = v / 100.0;
            else if (v > 10.0 && v <= 100.0) v = v / 10.0;
            if (v > 10.0) v = 10.0;
            return Math.Round(v, 2);
        }

        public static int NormalizeConditionPct(int raw)
        {
            if (raw <= 0) return 0;
            if (raw > 100)
            {
                int pct = (int)Math.Round(raw / 100.0);
                return pct < 0 ? 0 : (pct > 100 ? 100 : pct);
            }
            return raw > 100 ? 100 : raw;
        }

        public static (int Score, string Flag) ComputeMentoringScore(
            int age,
            int determination,
            int professionalism,
            int ambition,
            int pressure,
            int sportsmanship,
            int temperament)
        {
            int det = ClampAttr20(determination);
            int pro = ClampAttr20(professionalism);
            int amb = ClampAttr20(ambition);
            int pre = ClampAttr20(pressure);
            int spo = ClampAttr20(sportsmanship);
            int tem = ClampAttr20(temperament);

            double weighted =
                (pro / 20.0) * 35.0
                + (det / 20.0) * 20.0
                + (amb / 20.0) * 15.0
                + (pre / 20.0) * 12.0
                + (tem / 20.0) * 10.0
                + (spo / 20.0) * 8.0;

            if (age >= 28) weighted += 8.0;
            else if (age >= 24) weighted += 5.0;
            else if (age > 0 && age < 22) weighted -= 15.0;

            int score = (int)Math.Round(weighted);
            if (score < 0) score = 0;
            if (score > 100) score = 100;

            bool hasPersonalityData = pro > 0 || amb > 0 || tem > 0 || det > 0;
            if (hasPersonalityData && ((pro > 0 && pro < 8) || (amb > 0 && amb < 7) || (tem > 0 && tem < 7)))
                return (score, "toxic_warning");

            if (age >= 24 && pro >= 14 && det >= 13 && pre >= 11 && score >= 72)
                return (score, "model_mentor");

            if (age > 0 && age <= 21)
                return (score, "mentee_prospect");

            if (score >= 60)
                return (score, "solid_mentor");

            return (score, "neutral");
        }

        public static bool NormalizeTrainingProAction(
            string op,
            out string kind,
            out ActionID actionId,
            out InteropEventIDs eventId)
        {
            kind = "";
            actionId = ActionID.None;
            eventId = InteropEventIDs.None;

            string key = (op ?? "").Trim().ToLowerInvariant();
            switch (key)
            {
                // Player-scoped canonical ActionIDs
                case "praise_training":
                    kind = "player_action";
                    actionId = ActionID.PraisePlayerTrainingDevelopment;
                    return true;
                case "warn_training":
                    kind = "player_action";
                    actionId = ActionID.WarnPlayerTrainingDevelopment;
                    return true;
                case "rest_training":
                    kind = "player_action";
                    actionId = ActionID.PersonRestTrainingSchedule;
                    return true;
                case "cancel_rest_training":
                    kind = "player_action";
                    actionId = ActionID.PersonCancelRestTrainingSchedule;
                    return true;
                case "train_new_trait":
                    kind = "player_action";
                    actionId = ActionID.PersonTrainingNewPreferredMove;
                    return true;
                case "train_new_position":
                    kind = "player_action";
                    actionId = ActionID.PersonTrainingNewPosition;
                    return true;
                case "train_footedness":
                    kind = "player_action";
                    actionId = ActionID.PlayerFootednessTraitTraining;
                    return true;
                case "suggest_trait_training":
                    kind = "player_action";
                    actionId = ActionID.PlayerAskStaffToSuggestPlayerTraitTraining;
                    return true;

                // Team-scoped canonical ActionIDs
                case "set_recommended_intensity":
                    kind = "team_action";
                    actionId = ActionID.TeamSetRecommendedTrainingIntensity;
                    return true;
                case "set_recommended_mentoring":
                    kind = "team_action";
                    actionId = ActionID.TeamSetRecommendedMentoringGroups;
                    return true;

                // Training Week / Individual / Mentoring InteropEvents
                case "copy_week":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxCopyTrainingWeek;
                    return true;
                case "paste_week":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxPasteTrainingWeek;
                    return true;
                case "reset_week":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxResetTrainingWeek;
                    return true;
                case "assistant_assign_individual":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxAssistantAssignIndividualTraining;
                    return true;
                case "auto_select_focus":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxAutoSelectTrainingFocus;
                    return true;
                case "add_mentoring_group":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxAddMentoringGroup;
                    return true;
                case "delete_mentoring_group":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxDeleteMentoringGroup;
                    return true;
                case "auto_select_mentoring_players":
                    kind = "event";
                    eventId = InteropEventIDs.EventFmxAutoSelectMentoringGroupPlayers;
                    return true;

                default:
                    return false;
            }
        }

        public static List<string> ParseRefKeys(string raw)
        {
            var result = new List<string>();
            if (string.IsNullOrWhiteSpace(raw)) return result;
            string s = raw.Trim();
            if (s.StartsWith("[", StringComparison.Ordinal) && s.EndsWith("]", StringComparison.Ordinal))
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

        internal sealed class TrainingTalkOption
        {
            public string Text = "";
            public string GroupTitle = "";
            public uint EventId;
            public long ResponseId = -1;
            public long ResponseValue = -1;
            public bool IsExit;
            public TypedValue RawResponseIdTv;
            public TypedValue RawResponseValueTv;
            public TypedValue RawBuQpTv;
        }

        private static readonly string[] TalkTargetAvoidKeywords = new[]
        {
            "đề xuất mục tiêu", "de xuat muc tieu", "đặt một mục tiêu", "dat mot muc tieu",
            "đặt mục tiêu", "dat muc tieu", "mục tiêu", "muc tieu",
            "propose target", "set a target", "set target", "player target",
            "lời hứa", "loi hua", "promise"
        };

        private static readonly string[] TalkExitKeywords = new[]
        {
            "kết thúc trò chuyện", "ket thuc tro chuyen", "kết thúc cuộc trò chuyện",
            "end conversation", "end chat", "leave conversation", "finish conversation"
        };

        private static readonly string[] TalkFollowupPreferKeywords = new[]
        {
            "đồng ý", "dong y", "rất vui vì", "rat vui vi", "cậu hiểu", "cau hieu",
            "bạn hiểu", "ban hieu", "tiếp tục", "tiep tuc", "tốt lắm", "tot lam",
            "cảm ơn", "cam on", "được rồi", "duoc roi", "bỏ qua", "bo qua",
            "agree", "glad", "pleased", "keep working", "understood", "fair enough",
            "leave it", "move on", "alright", "fine", "great"
        };

        private static readonly string[] TalkPraiseOpenKeywords = new[]
        {
            "tập luyện rất tốt", "tap luyen rat tot", "hài lòng", "hai long",
            "tập luyện", "tap luyen", "làm tốt lắm", "lam tot lam",
            "training well", "pleased", "impressed", "delighted", "effort"
        };

        private static readonly string[] TalkWarnOpenKeywords = new[]
        {
            "thất vọng", "that vong", "phong độ tập luyện", "phong do tap luyen",
            "chưa phát triển", "chua phat trien", "không phát triển", "khong phat trien",
            "disappointed", "standards", "training", "effort", "improve"
        };

        private static bool TalkMatchesAny(string text, string[] keywords)
        {
            if (string.IsNullOrEmpty(text) || keywords == null) return false;
            string lower = text.ToLowerInvariant();
            for (int i = 0; i < keywords.Length; i++)
            {
                if (lower.IndexOf(keywords[i], StringComparison.Ordinal) >= 0)
                    return true;
            }
            return false;
        }

        public static bool IsTargetOrPromiseTalkOption(TrainingTalkOption opt)
        {
            if (opt == null) return false;
            if (opt.ResponseValue == 1686L) return true;
            string combined = ((opt.GroupTitle ?? "") + " " + (opt.Text ?? "")).Trim();
            return TalkMatchesAny(combined, TalkTargetAvoidKeywords);
        }

        public static bool IsExitTalkOption(TrainingTalkOption opt)
        {
            if (opt == null) return false;
            if (opt.IsExit || opt.EventId == (uint)InteropEventIDs.EventFmxClearChanges)
                return true;
            string combined = ((opt.GroupTitle ?? "") + " " + (opt.Text ?? "")).Trim();
            return TalkMatchesAny(combined, TalkExitKeywords);
        }

        /// <summary>
        /// Deterministically picks the safest native dialogue option for automated training praise/warn:
        /// - Turn 0: picks the primary training praise (1750/1751) or criticism (1250/1251) statement.
        /// - Turn >= 1: immediately picks Exit/End Conversation (event 31) if available; otherwise picks
        ///   a constructive closing/agreement follow-up (e.g. 1699) while strictly avoiding Target/Promise traps (1686).
        /// </summary>
        public static int SelectTrainingTalkOption(IReadOnlyList<TrainingTalkOption> options, int turnIndex, bool isPraise)
        {
            if (options == null || options.Count == 0) return -1;

            if (turnIndex <= 0)
            {
                long prefPrimary = isPraise ? 1750L : 1250L;
                long prefSecondary = isPraise ? 1751L : 1251L;
                for (int i = 0; i < options.Count; i++)
                {
                    if (!IsExitTalkOption(options[i]) && options[i].ResponseValue == prefPrimary)
                        return i;
                }
                for (int i = 0; i < options.Count; i++)
                {
                    if (!IsExitTalkOption(options[i]) && options[i].ResponseValue == prefSecondary)
                        return i;
                }

                string[] openKws = isPraise ? TalkPraiseOpenKeywords : TalkWarnOpenKeywords;
                for (int i = 0; i < options.Count; i++)
                {
                    var o = options[i];
                    if (IsExitTalkOption(o) || IsTargetOrPromiseTalkOption(o)) continue;
                    if (TalkMatchesAny((o.GroupTitle ?? "") + " " + (o.Text ?? ""), openKws))
                        return i;
                }

                for (int i = 0; i < options.Count; i++)
                {
                    var o = options[i];
                    if (!IsExitTalkOption(o) && !IsTargetOrPromiseTalkOption(o))
                        return i;
                }
                return -1;
            }

            // Turn >= 1: finish conversation cleanly if an exit action exists
            for (int i = 0; i < options.Count; i++)
            {
                if (IsExitTalkOption(options[i]))
                    return i;
            }

            // Prefer explicit "Agree / Keep working" follow-up (1699) and never pick Set Target / Promise (1686)
            for (int i = 0; i < options.Count; i++)
            {
                if (!IsTargetOrPromiseTalkOption(options[i]) && options[i].ResponseValue == 1699L)
                    return i;
            }
            for (int i = 0; i < options.Count; i++)
            {
                var o = options[i];
                if (IsTargetOrPromiseTalkOption(o)) continue;
                if (TalkMatchesAny((o.GroupTitle ?? "") + " " + (o.Text ?? ""), TalkFollowupPreferKeywords))
                    return i;
            }
            for (int i = 0; i < options.Count; i++)
            {
                if (!IsTargetOrPromiseTalkOption(options[i]))
                    return i;
            }
            return -1;
        }

        private static int ClampAttr20(int v)
        {
            if (v <= 0) return 0;
            if (v > 20) return 20;
            return v;
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class TrainingProPlayerRecord
        {
            public string Json;
            public double TrainingRating;
        }

        private sealed class TrainingProCalendarDayRecord
        {
            public string DayOfWeek;
            public string DayOfMonth;
            public string Label;
            public bool IsCurrent;
            public bool HasPassed;
            public double Intensity;
        }

        private sealed class TrainingProTeamTrainingData
        {
            public double AvgRating;
            public string StatusText = "";
            public string MonthlyText = "";
            public string LastWeekTemplate = "";
            public string LastWeekCategory = "";
            public int ImprovedCount;
            public int RegressedCount;
            public string NotableDevelopments = "";
            public string ScheduleName = "";
            public string ScheduleCategory = "";
            public string ScheduleDescription = "";
            public string WeekStartDate = "";
            public string WeekOverrideText = "";
            public bool CanEdit;
            public bool CanReset;
            public double IntensityAverage;
            public double ImpactAverage;
            public List<TrainingProCalendarDayRecord> WeekDays = new List<TrainingProCalendarDayRecord>();
            public List<string> UnitJsons = new List<string>();
            public Il2CppSystem.Collections.Generic.List<TypedValue> FallbackSquad;
        }

        private sealed class TrainingProCalendarData
        {
            public string Title = "";
            public bool HumanControlled;
            public string DaysOverviewText = "";
            public List<TrainingProCalendarDayRecord> Days = new List<TrainingProCalendarDayRecord>();
        }

        // ==================== GET /api/training/pro ====================
        private void HandleTrainingPro(Action<string> onDone)
        {
            var sw = Stopwatch.StartNew();
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish(TrainingProBuildEmptyJson(false, err, ""));
                return;
            }

            try
            {
                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        EnsureRamEngineReady();
                    }
                    catch { }

                    var teamRef = _cachedTeamRef;
                    var mgrRef = _cachedMgrRef;
                    var clubRef = _cachedClubRef;

                    if (teamRef == null)
                    {
                        finish(TrainingProBuildEmptyJson(false, "No active managed team found", ""));
                        return;
                    }

                    CaptureSaveGuid(teamRef);
                    if (clubRef != null) CaptureSaveGuid(clubRef);

                    var teamTrainingData = new TrainingProTeamTrainingData();
                    var calendarData = new TrainingProCalendarData();
                    var mentoringJsons = new List<string>();
                    TrainingProPlayerRecord[] playerRecords = new TrainingProPlayerRecord[0];
                    string clubName = "";
                    string facilities = "";
                    int ramHits = 0;

                    int topRemaining = 2; // Branch A (teamRef tree) + Branch B (mgrRef TrainingCalendar)

                    Action onTopDone = () =>
                    {
                        if (Interlocked.Decrement(ref topRemaining) != 0)
                            return;

                        try
                        {
                            sw.Stop();
                            var validPlayers = playerRecords.Where(p => p != null && !string.IsNullOrEmpty(p.Json)).ToList();
                            int praiseCount = 0;
                            int warnCount = 0;
                            double ratingSum = 0.0;
                            int ratedCount = 0;

                            for (int i = 0; i < validPlayers.Count; i++)
                            {
                                double r = validPlayers[i].TrainingRating;
                                if (r > 0.0)
                                {
                                    ratingSum += r;
                                    ratedCount++;
                                    if (r >= TrainingProHelper.DefaultPraiseThreshold)
                                        praiseCount++;
                                    else if (r <= TrainingProHelper.DefaultWarnThreshold)
                                        warnCount++;
                                }
                            }

                            double avgRating = teamTrainingData.AvgRating > 0.0
                                ? teamTrainingData.AvgRating
                                : (ratedCount > 0 ? Math.Round(ratingSum / ratedCount, 2) : 0.0);

                            var effectiveDays = TrainingProMergeCalendarDays(teamTrainingData.WeekDays, calendarData.Days);

                            var sb = new StringBuilder(6144);
                            sb.Append("{\"ok\":true,");
                            sb.Append($"\"ramTurbo\":{(Volatile.Read(ref ramHits) > 0 ? "true" : "false")},");
                            sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                            sb.Append($"\"facilities\":{MiniJson.Esc(facilities ?? "")},");

                            sb.Append("\"summary\":{");
                            sb.Append($"\"avgRating\":{MiniJson.Num(avgRating)},");
                            sb.Append($"\"statusText\":{MiniJson.Esc(teamTrainingData.StatusText ?? "")},");
                            sb.Append($"\"monthlyText\":{MiniJson.Esc(teamTrainingData.MonthlyText ?? "")},");
                            sb.Append($"\"lastWeekTemplate\":{MiniJson.Esc(teamTrainingData.LastWeekTemplate ?? "")},");
                            sb.Append($"\"lastWeekCategory\":{MiniJson.Esc(teamTrainingData.LastWeekCategory ?? "")},");
                            sb.Append($"\"improvedCount\":{MiniJson.Num(teamTrainingData.ImprovedCount)},");
                            sb.Append($"\"regressedCount\":{MiniJson.Num(teamTrainingData.RegressedCount)},");
                            sb.Append($"\"notableDevelopments\":{MiniJson.Esc(teamTrainingData.NotableDevelopments ?? "")},");
                            sb.Append($"\"praiseCount\":{MiniJson.Num(praiseCount)},");
                            sb.Append($"\"warnCount\":{MiniJson.Num(warnCount)}");
                            sb.Append("},");

                            sb.Append("\"calendar\":{");
                            sb.Append($"\"title\":{MiniJson.Esc(calendarData.Title ?? "")},");
                            sb.Append($"\"humanControlled\":{(calendarData.HumanControlled ? "true" : "false")},");
                            sb.Append($"\"scheduleName\":{MiniJson.Esc(teamTrainingData.ScheduleName ?? "")},");
                            sb.Append($"\"scheduleCategory\":{MiniJson.Esc(teamTrainingData.ScheduleCategory ?? "")},");
                            sb.Append($"\"scheduleDescription\":{MiniJson.Esc(teamTrainingData.ScheduleDescription ?? "")},");
                            sb.Append($"\"weekStartDate\":{MiniJson.Esc(teamTrainingData.WeekStartDate ?? "")},");
                            sb.Append($"\"weekOverrideText\":{MiniJson.Esc(teamTrainingData.WeekOverrideText ?? "")},");
                            sb.Append($"\"canEdit\":{(teamTrainingData.CanEdit ? "true" : "false")},");
                            sb.Append($"\"canReset\":{(teamTrainingData.CanReset ? "true" : "false")},");
                            sb.Append($"\"intensityAverage\":{MiniJson.Num(teamTrainingData.IntensityAverage)},");
                            sb.Append($"\"impactAverage\":{MiniJson.Num(teamTrainingData.ImpactAverage)},");
                            sb.Append($"\"daysOverviewText\":{MiniJson.Esc(calendarData.DaysOverviewText ?? "")},");
                            sb.Append("\"days\":[");
                            for (int d = 0; d < effectiveDays.Count; d++)
                            {
                                if (d > 0) sb.Append(',');
                                var day = effectiveDays[d];
                                sb.Append("{");
                                sb.Append($"\"dayOfWeek\":{MiniJson.Esc(day.DayOfWeek ?? "")},");
                                sb.Append($"\"dayOfMonth\":{MiniJson.Esc(day.DayOfMonth ?? "")},");
                                sb.Append($"\"label\":{MiniJson.Esc(day.Label ?? "")},");
                                sb.Append($"\"isCurrent\":{(day.IsCurrent ? "true" : "false")},");
                                sb.Append($"\"hasPassed\":{(day.HasPassed ? "true" : "false")},");
                                sb.Append($"\"intensity\":{MiniJson.Num(day.Intensity)}");
                                sb.Append("}");
                            }
                            sb.Append("]},");

                            sb.Append($"\"units\":[{string.Join(",", teamTrainingData.UnitJsons)}],");
                            sb.Append($"\"mentoringGroups\":[{string.Join(",", mentoringJsons)}],");
                            sb.Append($"\"players\":[{string.Join(",", validPlayers.Select(p => p.Json))}]");
                            sb.Append("}");

                            finish(sb.ToString());
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleTrainingPro finalize error: " + ex.Message);
                            finish(TrainingProBuildEmptyJson(false, "TrainingPro assembly failed: " + ex.Message, clubName));
                        }
                    };

                    // Branch B: Manager TrainingCalendar
                    if (mgrRef != null)
                    {
                        TrainingProReadCalendar(mgrRef, teamRef, clubRef, calendarData, onTopDone);
                    }
                    else
                    {
                        onTopDone();
                    }

                    // Branch A: TeamReference -> TeamTraining + MentoringGroups + TeamSquad
                    int branchADoneFlag = 0;
                    Action onBranchADone = () =>
                    {
                        if (Interlocked.Exchange(ref branchADoneFlag, 1) == 0)
                            onTopDone();
                    };

                    var teamProps = new List<string>(TrainingProHelper.TeamRootProps);
                    BindObjPropsWithContext(teamRef, teamProps, 1000, false, mgrRef, teamRef, clubRef, (teamVals, teamScope) =>
                    {
                        try
                        {
                            clubName = MiniJson.CleanRichText(TvToStrOrDyn(teamVals.GetValueOrDefault("Name")));
                            facilities = MiniJson.CleanRichText(TvToStrOrDyn(teamVals.GetValueOrDefault("TrainingFacilitiesLongString")));

                            var ttRef = AsLiveRef(teamVals.GetValueOrDefault("TeamTraining"));
                            var mentoringTv = teamVals.GetValueOrDefault("MentoringGroups");
                            var squadList = FirstNonEmptyTvList(
                                teamVals.GetValueOrDefault("TeamSquad"),
                                teamVals.GetValueOrDefault("Players"));

                            // Read TeamTraining first or in parallel with MentoringGroups; if squadList was null, fallback to TrainingSquad
                            int subRemaining = 2; // TeamTraining (+ fallback squad if needed) & MentoringGroups
                            bool squadStartedDirectly = squadList != null && squadList.Count > 0;
                            if (squadStartedDirectly)
                                subRemaining = 3;

                            Action onSubDone = () =>
                            {
                                if (Interlocked.Decrement(ref subRemaining) == 0)
                                    onBranchADone();
                            };

                            // Sub-branch A1: TeamTraining
                            TrainingProReadTeamTraining(ttRef, mgrRef, teamRef, clubRef, teamTrainingData, () =>
                            {
                                if (!squadStartedDirectly)
                                {
                                    var fbList = teamTrainingData.FallbackSquad;
                                    if (fbList != null && fbList.Count > 0)
                                    {
                                        TrainingProReadSquad(fbList, mgrRef, teamRef, clubRef,
                                            (records, hits) =>
                                            {
                                                playerRecords = records;
                                                if (hits > 0) Interlocked.Add(ref ramHits, hits);
                                                onSubDone();
                                            });
                                        return;
                                    }
                                    ResolveTeamPlayersListThen(teamRef, clubRef, directList =>
                                    {
                                        if (directList != null && directList.Count > 0)
                                        {
                                            TrainingProReadSquad(directList, mgrRef, teamRef, clubRef,
                                                (records, hits) =>
                                                {
                                                    playerRecords = records;
                                                    if (hits > 0) Interlocked.Add(ref ramHits, hits);
                                                    onSubDone();
                                                });
                                            return;
                                        }
                                        onSubDone();
                                    });
                                    return;
                                }
                                onSubDone();
                            });

                            // Sub-branch A2: MentoringGroups
                            TrainingProReadMentoringGroups(mentoringTv, mgrRef, teamRef, clubRef,
                                (groups, hits) =>
                                {
                                    mentoringJsons = groups;
                                    if (hits > 0) Interlocked.Add(ref ramHits, hits);
                                    onSubDone();
                                });

                            // Sub-branch A3: TeamSquad (when directly available on TeamReference)
                            if (squadStartedDirectly)
                            {
                                TrainingProReadSquad(squadList, mgrRef, teamRef, clubRef,
                                    (records, hits) =>
                                    {
                                        playerRecords = records;
                                        if (hits > 0) Interlocked.Add(ref ramHits, hits);
                                        onSubDone();
                                    });
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleTrainingPro team bind error: " + ex.Message);
                            onBranchADone();
                        }
                    });
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleTrainingPro outer error: " + ex.Message);
                finish(TrainingProBuildEmptyJson(false, ex.Message, ""));
            }
        }

        // ==================== POST /api/training/pro/action ====================
        private void HandleTrainingProAction(string body, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            try
            {
                var dict = MiniJson.ParseFlatObject(body);
                string rawOp = GetDictVal(dict, "op", "action").Trim();
                if (!TrainingProHelper.NormalizeTrainingProAction(rawOp, out string kind, out ActionID actionId, out InteropEventIDs eventId))
                {
                    finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":\"Unsupported training pro action op\"}}");
                    return;
                }

                string op = rawOp.ToLowerInvariant();
                string refKey = GetDictVal(dict, "refKey", "personRefKey", "groupRefKey").Trim();
                string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();
                string valStr = GetDictVal(dict, "value", "index", "name").Trim();
                var refKeys = TrainingProHelper.ParseRefKeys(GetDictVal(dict, "refKeys"));
                if (refKeys.Count == 0 && !string.IsNullOrEmpty(refKey))
                    refKeys.Add(refKey);

                if (kind == "player_action")
                {
                    if (refKeys.Count == 0)
                    {
                        finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":\"Missing target player refKey(s)\"}}");
                        return;
                    }
                    if (actionId == ActionID.PraisePlayerTrainingDevelopment || actionId == ActionID.WarnPlayerTrainingDevelopment)
                    {
                        TrainingProExecuteTalkBatch(actionId, op, refKeys, finish);
                        return;
                    }
                    DispatchCanonicalActionBatch(actionId, refKeys, finish);
                    return;
                }

                if (kind == "team_action")
                {
                    DispatchCanonicalAction(actionId, "team", teamRefKey, finish);
                    return;
                }

                // kind == "event"
                TypedValue payload = TypedValue.Null;
                if (!string.IsNullOrEmpty(valStr))
                {
                    if (int.TryParse(valStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int intVal))
                        payload = TypedValue.Create(intVal);
                    else
                        payload = TypedValue.Create(valStr);
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        // If a specific cached MentoringGroup refKey was provided, dispatch directly to it
                        if ((eventId == InteropEventIDs.EventFmxDeleteMentoringGroup
                             || eventId == InteropEventIDs.EventFmxAutoSelectMentoringGroupPlayers)
                            && !string.IsNullOrEmpty(refKey)
                            && _entityCache.TryGetValue(refKey, out var cachedGroupRef)
                            && cachedGroupRef != null)
                        {
                            SendTypedInteropEvent(eventId, cachedGroupRef, payload, op, finish);
                            return;
                        }

                        if (eventId == InteropEventIDs.EventFmxCopyTrainingWeek
                            || eventId == InteropEventIDs.EventFmxPasteTrainingWeek
                            || eventId == InteropEventIDs.EventFmxResetTrainingWeek)
                        {
                            var calBase = _cachedMgrRef ?? _cachedTeamRef ?? _cachedClubRef;
                            ResolveSubRefAndSendEvent(
                                calBase,
                                new[] { "TrainingCalendar", "Calendar", "TeamTraining" },
                                eventId,
                                payload,
                                op,
                                finish,
                                true);
                            return;
                        }

                        if (eventId == InteropEventIDs.EventFmxAddMentoringGroup
                            || eventId == InteropEventIDs.EventFmxDeleteMentoringGroup
                            || eventId == InteropEventIDs.EventFmxAutoSelectMentoringGroupPlayers)
                        {
                            var mBase = _cachedTeamRef ?? _cachedClubRef ?? _cachedMgrRef;
                            ResolveSubRefAndSendEvent(
                                mBase,
                                new[] { "TeamTraining", "MentoringGroups", "TrainingMentoring" },
                                eventId,
                                payload,
                                op,
                                finish,
                                false);
                            return;
                        }

                        // Assistant assign individual / auto-select training focus
                        var trainBase = _cachedTeamRef ?? _cachedClubRef ?? _cachedMgrRef;
                        ResolveSubRefAndSendEvent(
                            trainBase,
                            new[] { "TeamTraining", "PlayerTraining", "Training" },
                            eventId,
                            payload,
                            op,
                            finish,
                            false);
                    }
                    catch (Exception ex)
                    {
                        finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleTrainingProAction error: " + ex.Message);
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        private void TrainingProReadCalendar(
            InteropReference mgrRef,
            InteropReference teamRef,
            InteropReference clubRef,
            TrainingProCalendarData target,
            Action onDone)
        {
            int calDoneFlag = 0;
            Action finishCal = () =>
            {
                if (Interlocked.Exchange(ref calDoneFlag, 1) == 0)
                    onDone();
            };

            try
            {
                BindObjPropsWithContext(mgrRef, new List<string> { "TrainingCalendar" }, 400, false, mgrRef, teamRef, clubRef, (mgrVals, mgrScope) =>
                {
                    try
                    {
                        var calRef = AsLiveRef(mgrVals.GetValueOrDefault("TrainingCalendar"));
                        if (calRef == null)
                        {
                            finishCal();
                            return;
                        }

                        BindObjPropsWithContext(calRef, new List<string>(TrainingProHelper.CalendarProps), 400, false, mgrRef, teamRef, clubRef, (calVals, calScope) =>
                        {
                            try
                            {
                                target.Title = MiniJson.CleanRichText(TvToStrOrDyn(calVals.GetValueOrDefault("Title")));
                                var hcTv = calVals.GetValueOrDefault("GeneralTrainingHumanControlled");
                                DynamicReference hcDyn = null;
                                try { hcDyn = hcTv?.Get()?.TryCast<DynamicReference>(); } catch { }
                                target.HumanControlled = hcDyn != null
                                    ? TvToBool(ReadDynamicProp(hcDyn, "Value", Cc("valu")))
                                    : TvToBool(hcTv);

                                var daysTv = calVals.GetValueOrDefault("DaysOverview");
                                var dayList = TryGetTypedList(daysTv);
                                if (dayList == null || dayList.Count == 0)
                                    dayList = TryGetTypedList(calVals.GetValueOrDefault("SmallDaysOverview"));

                                if (dayList != null && dayList.Count > 0)
                                {
                                    int dayCount = Math.Min(dayList.Count, 7);
                                    var parsedDays = new TrainingProCalendarDayRecord[dayCount];
                                    var dayProps = new List<string>(TrainingProHelper.CalendarDayProps);

                                    BoundedAsyncWindow.Run(dayCount, BoundedAsyncWindow.DefaultBindWindow, (dayIdx, finishDay) =>
                                    {
                                        TypedValue rawDay = null;
                                        try { rawDay = dayList[dayIdx]; } catch { }

                                        if (rawDay == null || rawDay.IsNull)
                                        {
                                            finishDay();
                                            return;
                                        }

                                        DynamicReference dayDyn = null;
                                        InteropReference dayRef = null;
                                        try { dayDyn = rawDay.Get()?.TryCast<DynamicReference>(); } catch { }
                                        if (dayDyn == null)
                                        {
                                            try { dayRef = AsLiveRef(rawDay); } catch { }
                                        }

                                        if (dayDyn == null && dayRef == null)
                                        {
                                            string txt = MiniJson.CleanRichText(TvToStrOrDyn(rawDay));
                                            if (!string.IsNullOrEmpty(txt))
                                            {
                                                parsedDays[dayIdx] = new TrainingProCalendarDayRecord
                                                {
                                                    DayOfWeek = TrainingProWeekdayName(dayIdx),
                                                    Label = txt
                                                };
                                            }
                                            finishDay();
                                            return;
                                        }

                                        TrainingProReadDynamicOrInterop(rawDay, dayProps, 250, mgrRef, teamRef, clubRef, dayVals =>
                                        {
                                            try
                                            {
                                                string dow = MiniJson.CleanRichText(TvToStrOrDyn(dayVals.GetValueOrDefault("DayOfTheWeek")));
                                                string dom = MiniJson.CleanRichText(TvToStrOrDyn(dayVals.GetValueOrDefault("DayOfTheMonth")));
                                                string evSummary = string.Join(" · ", TrainingProExtractStringList(dayVals.GetValueOrDefault("Events")));
                                                parsedDays[dayIdx] = new TrainingProCalendarDayRecord
                                                {
                                                    DayOfWeek = string.IsNullOrEmpty(dow) ? TrainingProWeekdayName(dayIdx) : dow,
                                                    DayOfMonth = dom,
                                                    Label = evSummary,
                                                    IsCurrent = TvToBool(dayVals.GetValueOrDefault("IsCurrentDay")),
                                                    HasPassed = TvToBool(dayVals.GetValueOrDefault("HasDayPassed")),
                                                    Intensity = TvToDouble(dayVals.GetValueOrDefault("TrainingIntensitiesAverage")) ?? 0.0
                                                };
                                            }
                                            catch { }
                                            finishDay();
                                        });
                                    }, () =>
                                    {
                                        for (int j = 0; j < parsedDays.Length; j++)
                                        {
                                            if (parsedDays[j] != null)
                                                target.Days.Add(parsedDays[j]);
                                        }
                                        finishCal();
                                    });
                                    return;
                                }

                                target.DaysOverviewText = MiniJson.CleanRichText(FirstNonEmptyText(
                                    TvToStrOrDyn(daysTv),
                                    TvToStrOrDyn(calVals.GetValueOrDefault("SmallDaysOverview"))));
                            }
                            catch { }
                            finishCal();
                        });
                    }
                    catch
                    {
                        finishCal();
                    }
                });
            }
            catch
            {
                finishCal();
            }
        }

        private void TrainingProReadTeamTraining(
            InteropReference ttRef,
            InteropReference mgrRef,
            InteropReference teamRef,
            InteropReference clubRef,
            TrainingProTeamTrainingData target,
            Action onDone)
        {
            int ttDoneFlag = 0;
            Action finishTt = () =>
            {
                if (Interlocked.Exchange(ref ttDoneFlag, 1) == 0)
                    onDone();
            };

            if (ttRef == null)
            {
                finishTt();
                return;
            }

            try
            {
                BindObjPropsWithContext(ttRef, new List<string>(TrainingProHelper.TeamTrainingProps), 500, false, mgrRef, teamRef, clubRef, (ttVals, ttScope) =>
                {
                    try
                    {
                        double avg = TrainingProHelper.NormalizeTrainingRating(TvToDouble(ttVals.GetValueOrDefault("AverageTrainingRating")));
                        if (avg <= 0.0)
                            avg = TrainingProHelper.NormalizeTrainingRating(TvToDouble(ttVals.GetValueOrDefault("AverageTrainingRating100")));
                        target.AvgRating = avg;
                        target.LastWeekCategory = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("LastWeekTrainingCategoryName")));
                        target.LastWeekTemplate = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("LastWeekTrainingTemplateName")));
                        target.MonthlyText = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("TrainingPerformanceMonthlyString")));
                        target.StatusText = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("TrainingPerformanceStatus")));
                        target.FallbackSquad = TryGetTypedList(ttVals.GetValueOrDefault("TrainingSquad"));

                        var overviewTv = ttVals.GetValueOrDefault("IndividualTrainingOverview");
                        var weekTv = ttVals.GetValueOrDefault("CurrentWeekTraining");
                        string atkTip = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("AttackingTacticalAttributesTooltip")));
                        string midTip = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("PossessionTacticalAttributesTooltip")));
                        string defTip = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("DefendingTacticalAttributesTooltip")));
                        string gkTip = MiniJson.CleanRichText(TvToStrOrDyn(ttVals.GetValueOrDefault("GoalkeepingAttributesTooltip")));

                        var unitRefs = new (string Id, string FallbackName, string FallbackTooltip, TypedValue Tv)[]
                        {
                            ("attacking", "Tấn công", atkTip, ttVals.GetValueOrDefault("AttackingUnit")),
                            ("midfield", "Tiền vệ", midTip, ttVals.GetValueOrDefault("MidfieldUnit")),
                            ("defending", "Phòng ngự", defTip, ttVals.GetValueOrDefault("DefensiveUnit")),
                            ("goalkeeping", "Thủ môn", gkTip, ttVals.GetValueOrDefault("GoalkeepingUnit"))
                        };

                        var unitResults = new string[unitRefs.Length];
                        int pending = 3; // overview + current week + 4 units
                        Action onPartDone = () =>
                        {
                            if (Interlocked.Decrement(ref pending) == 0)
                            {
                                for (int u = 0; u < unitResults.Length; u++)
                                {
                                    if (!string.IsNullOrEmpty(unitResults[u]))
                                        target.UnitJsons.Add(unitResults[u]);
                                }
                                finishTt();
                            }
                        };

                        // Part 1: IndividualTrainingOverview (DynamicReference or InteropReference)
                        if (overviewTv != null && !overviewTv.IsNull)
                        {
                            try
                            {
                                TrainingProReadDynamicOrInterop(overviewTv, new List<string>(TrainingProHelper.IndividualOverviewProps), 350, mgrRef, teamRef, clubRef, ovVals =>
                                {
                                    try
                                    {
                                        target.ImprovedCount = (int)(TvToLongOrDyn(ovVals.GetValueOrDefault("PlayerImprovementCount")) ?? 0);
                                        target.RegressedCount = (int)(TvToLongOrDyn(ovVals.GetValueOrDefault("PlayerRegressionCount")) ?? 0);
                                        var notableTv = ovVals.GetValueOrDefault("NotableDevelopments");
                                        var notableList = TryGetTypedList(notableTv);
                                        if (notableList != null && notableList.Count > 0)
                                        {
                                            int nCap = Math.Min(notableList.Count, 5);
                                            var notableNames = new string[nCap];
                                            var nameProp = new List<string> { "Name", "FullName" };
                                            BoundedAsyncWindow.Run(nCap, 5, (nIdx, finishNot) =>
                                            {
                                                TypedValue item = null;
                                                try { item = notableList[nIdx]; } catch { }
                                                var nRef = AsLiveRef(item);
                                                if (nRef != null)
                                                {
                                                    BindObjPropsWithContext(nRef, nameProp, 220, false, mgrRef, teamRef, clubRef, (nVals, _) =>
                                                    {
                                                        try
                                                        {
                                                            notableNames[nIdx] = MiniJson.CleanRichText(FirstNonEmptyText(
                                                                TvToStr(nVals.GetValueOrDefault("Name")),
                                                                TvToStr(nVals.GetValueOrDefault("FullName"))));
                                                        }
                                                        catch { }
                                                        finishNot();
                                                    });
                                                }
                                                else
                                                {
                                                    string txt = MiniJson.CleanRichText(TvToStrOrDyn(item));
                                                    if (!TrainingProIsRawTypeLeak(txt)) notableNames[nIdx] = txt;
                                                    finishNot();
                                                }
                                            }, () =>
                                            {
                                                var cleanNames = notableNames.Where(x => !string.IsNullOrEmpty(x)).ToList();
                                                target.NotableDevelopments = cleanNames.Count > 0
                                                    ? string.Join(", ", cleanNames)
                                                    : $"{MiniJson.Num(notableList.Count)} cầu thủ tiến bộ nổi bật";
                                                onPartDone();
                                            });
                                            return;
                                        }
                                        else
                                        {
                                            string singleNot = MiniJson.CleanRichText(TvToStrOrDyn(notableTv));
                                            if (!TrainingProIsRawTypeLeak(singleNot))
                                                target.NotableDevelopments = singleNot;
                                        }
                                    }
                                    catch { }
                                    onPartDone();
                                });
                            }
                            catch
                            {
                                onPartDone();
                            }
                        }
                        else
                        {
                            onPartDone();
                        }

                        // Part 2: CurrentWeekTraining (either 28-string grid List<TypedValue> or CalendarWeekReference)
                        var weekStrList = TryGetTypedList(weekTv);
                        if (weekStrList != null && weekStrList.Count >= 7)
                        {
                            try
                            {
                                var rawCells = new List<string>(weekStrList.Count);
                                for (int wi = 0; wi < weekStrList.Count; wi++)
                                    rawCells.Add(TvToStrOrDyn(weekStrList[wi]));
                                var gridDays = TrainingProHelper.ParseCurrentWeekStringGrid(rawCells);
                                for (int gd = 0; gd < gridDays.Count; gd++)
                                {
                                    target.WeekDays.Add(new TrainingProCalendarDayRecord
                                    {
                                        DayOfWeek = string.IsNullOrEmpty(gridDays[gd].DayOfWeek) ? TrainingProWeekdayName(gd) : gridDays[gd].DayOfWeek,
                                        Label = gridDays[gd].Label
                                    });
                                }
                            }
                            catch { }
                            onPartDone();
                        }
                        else if (weekTv != null && !weekTv.IsNull)
                        {
                            try
                            {
                                TrainingProReadDynamicOrInterop(weekTv, new List<string>(TrainingProHelper.CalendarWeekProps), 400, mgrRef, teamRef, clubRef, wkVals =>
                                {
                                    try
                                    {
                                        target.ScheduleName = MiniJson.CleanRichText(TvToStrOrDyn(wkVals.GetValueOrDefault("TrainingScheduleName")));
                                        target.ScheduleCategory = MiniJson.CleanRichText(TvToStrOrDyn(wkVals.GetValueOrDefault("ScheduleCategoryDisplayName")));
                                        target.ScheduleDescription = MiniJson.CleanRichText(TvToStrOrDyn(wkVals.GetValueOrDefault("ScheduleDescription")));
                                        target.WeekStartDate = MiniJson.CleanRichText(FormatDateOrStr(wkVals.GetValueOrDefault("WeekStartDate")));
                                        target.WeekOverrideText = MiniJson.CleanRichText(TvToStrOrDyn(wkVals.GetValueOrDefault("WeekOverrideText")));
                                        target.CanEdit = TvToBool(wkVals.GetValueOrDefault("CanEditTrainingSchedule"));
                                        target.CanReset = TvToBool(wkVals.GetValueOrDefault("CanResetTrainingSchedule"));
                                        target.IntensityAverage = TvToDouble(wkVals.GetValueOrDefault("TrainingIntensitiesAverage")) ?? 0.0;
                                        target.ImpactAverage = TvToDouble(wkVals.GetValueOrDefault("ScheduleImpactAverage")) ?? 0.0;

                                        string[] weekdayKeys = new[] { "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday" };
                                        var dayRecords = new TrainingProCalendarDayRecord[7];
                                        var dayProps = new List<string>(TrainingProHelper.CalendarDayProps);

                                        BoundedAsyncWindow.Run(7, BoundedAsyncWindow.DefaultBindWindow, (wdIdx, finishWd) =>
                                        {
                                            TypedValue wdTv = wkVals.GetValueOrDefault(weekdayKeys[wdIdx]);
                                            if (wdTv == null || wdTv.IsNull)
                                            {
                                                dayRecords[wdIdx] = new TrainingProCalendarDayRecord
                                                {
                                                    DayOfWeek = TrainingProWeekdayName(wdIdx),
                                                    Label = ""
                                                };
                                                finishWd();
                                                return;
                                            }

                                            TrainingProReadDynamicOrInterop(wdTv, dayProps, 250, mgrRef, teamRef, clubRef, wdVals =>
                                            {
                                                try
                                                {
                                                    string dow = MiniJson.CleanRichText(TvToStrOrDyn(wdVals.GetValueOrDefault("DayOfTheWeek")));
                                                    string dom = MiniJson.CleanRichText(TvToStrOrDyn(wdVals.GetValueOrDefault("DayOfTheMonth")));
                                                    string evs = string.Join(" · ", TrainingProExtractStringList(wdVals.GetValueOrDefault("Events")));
                                                    dayRecords[wdIdx] = new TrainingProCalendarDayRecord
                                                    {
                                                        DayOfWeek = string.IsNullOrEmpty(dow) ? TrainingProWeekdayName(wdIdx) : dow,
                                                        DayOfMonth = dom,
                                                        Label = evs,
                                                        IsCurrent = TvToBool(wdVals.GetValueOrDefault("IsCurrentDay")),
                                                        HasPassed = TvToBool(wdVals.GetValueOrDefault("HasDayPassed")),
                                                        Intensity = TvToDouble(wdVals.GetValueOrDefault("TrainingIntensitiesAverage")) ?? 0.0
                                                    };
                                                }
                                                catch
                                                {
                                                    dayRecords[wdIdx] = new TrainingProCalendarDayRecord
                                                    {
                                                        DayOfWeek = TrainingProWeekdayName(wdIdx),
                                                        Label = ""
                                                    };
                                                }
                                                finishWd();
                                            });
                                        }, () =>
                                        {
                                            for (int d = 0; d < dayRecords.Length; d++)
                                            {
                                                if (dayRecords[d] != null)
                                                    target.WeekDays.Add(dayRecords[d]);
                                            }
                                            onPartDone();
                                        });
                                        return;
                                    }
                                    catch { }
                                    onPartDone();
                                });
                            }
                            catch
                            {
                                onPartDone();
                            }
                        }
                        else
                        {
                            onPartDone();
                        }

                        // Part 3: Training Units (Attacking, Midfield, Defending, Goalkeeping - DynamicReference!)
                        var unitProps = new List<string>(TrainingProHelper.TrainingUnitProps);
                        BoundedAsyncWindow.Run(unitRefs.Length, 4, (uIdx, finishUnit) =>
                        {
                            var uInfo = unitRefs[uIdx];
                            if (uInfo.Tv == null || uInfo.Tv.IsNull)
                            {
                                finishUnit();
                                return;
                            }

                            TrainingProReadDynamicOrInterop(uInfo.Tv, unitProps, 350, mgrRef, teamRef, clubRef, uVals =>
                            {
                                try
                                {
                                    string uName = MiniJson.CleanRichText(TvToStrOrDyn(uVals.GetValueOrDefault("Name")));
                                    if (string.IsNullOrEmpty(uName)) uName = uInfo.FallbackName;
                                    string uType = TrainingProHelper.FormatUnitType(TvToStrOrDyn(uVals.GetValueOrDefault("Type")));
                                    string inv = TrainingProFormatUnitInvolvement(TvToStrOrDyn(uVals.GetValueOrDefault("InvolvementLevel")));
                                    string nextInv = TrainingProFormatUnitInvolvement(TvToStrOrDyn(uVals.GetValueOrDefault("NextWeekInvolvementLevel")));
                                    var topAttrs = TrainingProExtractStringList(uVals.GetValueOrDefault("TopAttributes"));
                                    if (topAttrs.Count == 0 && !string.IsNullOrEmpty(uInfo.FallbackTooltip))
                                        topAttrs = TrainingProHelper.ParseTooltipAttributes(uInfo.FallbackTooltip, 6);
                                    var nextTopAttrs = TrainingProExtractStringList(uVals.GetValueOrDefault("NextWeekTopAttributes"));

                                    unitResults[uIdx] = TrainingProBuildUnitJson(uInfo.Id, uName, uType, inv, nextInv, topAttrs, nextTopAttrs);
                                }
                                catch { }
                                finishUnit();
                            });
                        }, onPartDone);
                    }
                    catch
                    {
                        finishTt();
                    }
                });
            }
            catch
            {
                finishTt();
            }
        }

        private void TrainingProReadMentoringGroups(
            TypedValue mentoringTv,
            InteropReference mgrRef,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<List<string>, int> onComplete)
        {
            var groupList = TryGetTypedList(mentoringTv);
            if (groupList == null || groupList.Count == 0)
            {
                onComplete(new List<string>(), 0);
                return;
            }

            int count = Math.Min(groupList.Count, TrainingProHelper.MaxMentoringGroups);
            var groupJsons = new string[count];
            int ramHits = 0;
            var groupProps = new List<string>(TrainingProHelper.MentoringGroupProps);

            BoundedAsyncWindow.Run(count, BoundedAsyncWindow.DefaultBindWindow, (gIdx, finishGroup) =>
            {
                InteropReference gRef = null;
                try { gRef = AsLiveRef(groupList[gIdx]); } catch { }
                if (gRef == null)
                {
                    finishGroup();
                    return;
                }

                BindObjPropsWithContext(gRef, groupProps, 400, false, mgrRef, teamRef, clubRef, (mgVals, mgScope) =>
                {
                    try
                    {
                        long gUid = TvToLongOrDyn(mgVals.GetValueOrDefault("UniqueId")) ?? 0;
                        string gRefKey = gUid > 0 ? $"mg_{MiniJson.Num(gUid)}" : $"mg_{MiniJson.Num(gIdx)}";
                        CacheEntity(gRefKey, gRef);

                        string gName = MiniJson.CleanRichText(TvToStrOrDyn(mgVals.GetValueOrDefault("Name")));
                        if (string.IsNullOrEmpty(gName)) gName = $"Nhóm Mentoring #{MiniJson.Num(gIdx + 1)}";

                        bool isValid = TvToBool(mgVals.GetValueOrDefault("IsValid"));
                        int maxCount = (int)(TvToLongOrDyn(mgVals.GetValueOrDefault("MaxValue")) ?? 6);
                        int explicitCount = (int)(TvToLongOrDyn(mgVals.GetValueOrDefault("Count")) ?? 0);
                        bool canAuto = TvToBool(mgVals.GetValueOrDefault("CanAutoSelectMentoringGroup"));

                        // Collect member references from Players list, or fallback to PlayerOne/Two/Three
                        var memberRefs = new List<InteropReference>();
                        var playersTvList = TryGetTypedList(mgVals.GetValueOrDefault("Players"));
                        if (playersTvList != null && playersTvList.Count > 0)
                        {
                            int mCap = Math.Min(playersTvList.Count, TrainingProHelper.MaxMentoringMembers);
                            for (int m = 0; m < mCap; m++)
                            {
                                var mr = AsLiveRef(playersTvList[m]);
                                if (mr != null) memberRefs.Add(mr);
                            }
                        }
                        else
                        {
                            var p1 = AsLiveRef(mgVals.GetValueOrDefault("MentoringGroupPlayerOne"));
                            var p2 = AsLiveRef(mgVals.GetValueOrDefault("MentoringGroupPlayerTwo"));
                            var p3 = AsLiveRef(mgVals.GetValueOrDefault("MentoringGroupPlayerThree"));
                            if (p1 != null) memberRefs.Add(p1);
                            if (p2 != null) memberRefs.Add(p2);
                            if (p3 != null) memberRefs.Add(p3);
                        }

                        var suggestedRefs = new List<InteropReference>();
                        var sugTvList = TryGetTypedList(mgVals.GetValueOrDefault("SuggestedPlayers"));
                        if (sugTvList != null && sugTvList.Count > 0)
                        {
                            int sCap = Math.Min(sugTvList.Count, TrainingProHelper.MaxSuggestedPlayers);
                            for (int s = 0; s < sCap; s++)
                            {
                                var sr = AsLiveRef(sugTvList[s]);
                                if (sr != null) suggestedRefs.Add(sr);
                            }
                        }

                        var memberJsons = new string[memberRefs.Count];
                        var suggestedJsons = new string[suggestedRefs.Count];
                        int groupSubPending = 2;

                        Action onGroupSubDone = () =>
                        {
                            if (Interlocked.Decrement(ref groupSubPending) != 0)
                                return;

                            var validMembers = memberJsons.Where(x => !string.IsNullOrEmpty(x)).ToList();
                            var validSuggested = suggestedJsons.Where(x => !string.IsNullOrEmpty(x)).ToList();
                            int finalCount = explicitCount > 0 ? explicitCount : validMembers.Count;

                            var gsb = new StringBuilder(512);
                            gsb.Append("{");
                            gsb.Append($"\"refKey\":{MiniJson.Esc(gRefKey)},");
                            gsb.Append($"\"uid\":{MiniJson.Num(gUid)},");
                            gsb.Append($"\"name\":{MiniJson.Esc(gName)},");
                            gsb.Append($"\"isValid\":{(isValid ? "true" : "false")},");
                            gsb.Append($"\"count\":{MiniJson.Num(finalCount)},");
                            gsb.Append($"\"maxCount\":{MiniJson.Num(maxCount > 0 ? maxCount : 6)},");
                            gsb.Append($"\"canAutoSelect\":{(canAuto ? "true" : "false")},");
                            gsb.Append($"\"members\":[{string.Join(",", validMembers)}],");
                            gsb.Append($"\"suggestedPlayers\":[{string.Join(",", validSuggested)}]");
                            gsb.Append("}");
                            groupJsons[gIdx] = gsb.ToString();
                            finishGroup();
                        };

                        var memProps = new List<string>(TrainingProHelper.MentoringMemberProps);
                        if (memberRefs.Count > 0)
                        {
                            BoundedAsyncWindow.Run(memberRefs.Count, BoundedAsyncWindow.DefaultBindWindow, (mIdx, finishMem) =>
                            {
                                var mRef = memberRefs[mIdx];
                                CaptureSaveGuid(mRef);
                                BindObjPropsWithContext(mRef, memProps, 300, false, mgrRef, teamRef, clubRef, (memVals, memScope) =>
                                {
                                    try
                                    {
                                        long mUid = TvToLong(memVals.GetValueOrDefault("UniqueId")) ?? 0;
                                        int mDbIdx = ExtractCategoryDbIndex(mRef, EntityCategory.Person);
                                        string mRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, mUid, mDbIdx, $"mgm_{MiniJson.Num(gIdx)}_{MiniJson.Num(mIdx)}");
                                        CacheEntity(mRefKey, mRef);
                                        if (mUid > 0) CacheEntity($"p_{MiniJson.Num(mUid)}", mRef);

                                        string mName = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStr(memVals.GetValueOrDefault("FullName")),
                                            TvToStr(memVals.GetValueOrDefault("Name"))));
                                        int mAge = (int)(TvToLong(memVals.GetValueOrDefault("Age")) ?? 0);
                                        string mPos = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStr(memVals.GetValueOrDefault("PositionCombinedString")),
                                            TvToStr(memVals.GetValueOrDefault("NaturalPositionShortString")),
                                            TvToStr(memVals.GetValueOrDefault("Position"))));
                                        string mPers = MiniJson.CleanRichText(TvToStrOrDyn(memVals.GetValueOrDefault("Personality")));
                                        string mTier = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStrOrDyn(memVals.GetValueOrDefault("HierarchyTier")),
                                            TvToStrOrDyn(memVals.GetValueOrDefault("SquadInfluence"))));
                                        string mEff = TrainingProHelper.FormatMentoringEffect(TvToStrOrDyn(memVals.GetValueOrDefault("MentoringEffect")));

                                        RamPlayerDynamicsSnapshot ramDyn = null;
                                        if (_ramEngine != null && _ramEngine.IsReady && mUid > 0
                                            && _ramEngine.TryReadPlayerDynamicsRam(mDbIdx, mUid, out var dynSnap))
                                        {
                                            ramDyn = dynSnap;
                                            Interlocked.Increment(ref ramHits);
                                        }

                                        int ca = ramDyn != null ? ramDyn.Ca : 0;
                                        int pa = ramDyn != null ? ramDyn.Pa : 0;
                                        int det = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Determination) : 0;
                                        int ldr = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Leadership) : 0;
                                        int pro = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Professionalism) : 0;
                                        int amb = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Ambition) : 0;
                                        int loy = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Loyalty) : 0;
                                        int pre = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Pressure) : 0;
                                        int spo = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Sportsmanship) : 0;
                                        int tem = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Temperament) : 0;
                                        int ada = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Adaptability) : 0;
                                        int con = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Controversy) : 0;

                                        var mScore = TrainingProHelper.ComputeMentoringScore(mAge, det, pro, amb, pre, spo, tem);

                                        var msb = new StringBuilder(384);
                                        msb.Append("{");
                                        msb.Append($"\"refKey\":{MiniJson.Esc(mRefKey)},");
                                        msb.Append($"\"uid\":{MiniJson.Num(mUid)},");
                                        msb.Append($"\"name\":{MiniJson.Esc(mName)},");
                                        msb.Append($"\"age\":{MiniJson.Num(mAge)},");
                                        msb.Append($"\"position\":{MiniJson.Esc(mPos)},");
                                        msb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                        msb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                        msb.Append($"\"determination\":{MiniJson.Num(det)},");
                                        msb.Append($"\"leadership\":{MiniJson.Num(ldr)},");
                                        msb.Append($"\"professionalism\":{MiniJson.Num(pro)},");
                                        msb.Append($"\"ambition\":{MiniJson.Num(amb)},");
                                        msb.Append($"\"loyalty\":{MiniJson.Num(loy)},");
                                        msb.Append($"\"pressure\":{MiniJson.Num(pre)},");
                                        msb.Append($"\"sportsmanship\":{MiniJson.Num(spo)},");
                                        msb.Append($"\"temperament\":{MiniJson.Num(tem)},");
                                        msb.Append($"\"adaptability\":{MiniJson.Num(ada)},");
                                        msb.Append($"\"controversy\":{MiniJson.Num(con)},");
                                        msb.Append($"\"personality\":{MiniJson.Esc(mPers)},");
                                        msb.Append($"\"hierarchyTier\":{MiniJson.Esc(mTier)},");
                                        msb.Append($"\"mentoringEffect\":{MiniJson.Esc(mEff)},");
                                        msb.Append($"\"mentoringScore\":{MiniJson.Num(mScore.Score)},");
                                        msb.Append($"\"mentoringFlag\":{MiniJson.Esc(mScore.Flag)}");
                                        msb.Append("}");
                                        memberJsons[mIdx] = msb.ToString();
                                    }
                                    catch { }
                                    finishMem();
                                });
                            }, onGroupSubDone);
                        }
                        else
                        {
                            onGroupSubDone();
                        }

                        if (suggestedRefs.Count > 0)
                        {
                            var sugProps = new List<string> { "Name", "FullName", "UniqueId", "Age", "PositionCombinedString", "NaturalPositionShortString" };
                            BoundedAsyncWindow.Run(suggestedRefs.Count, BoundedAsyncWindow.DefaultBindWindow, (sIdx, finishSug) =>
                            {
                                var sRef = suggestedRefs[sIdx];
                                CaptureSaveGuid(sRef);
                                BindObjPropsWithContext(sRef, sugProps, 250, false, mgrRef, teamRef, clubRef, (sugVals, sugScope) =>
                                {
                                    try
                                    {
                                        long sUid = TvToLong(sugVals.GetValueOrDefault("UniqueId")) ?? 0;
                                        int sDbIdx = ExtractCategoryDbIndex(sRef, EntityCategory.Person);
                                        string sRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, sUid, sDbIdx, $"mgs_{MiniJson.Num(gIdx)}_{MiniJson.Num(sIdx)}");
                                        CacheEntity(sRefKey, sRef);
                                        if (sUid > 0) CacheEntity($"p_{MiniJson.Num(sUid)}", sRef);

                                        string sName = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStr(sugVals.GetValueOrDefault("FullName")),
                                            TvToStr(sugVals.GetValueOrDefault("Name"))));
                                        int sAge = (int)(TvToLong(sugVals.GetValueOrDefault("Age")) ?? 0);
                                        string sPos = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStr(sugVals.GetValueOrDefault("PositionCombinedString")),
                                            TvToStr(sugVals.GetValueOrDefault("NaturalPositionShortString"))));

                                        int sPro = 0;
                                        int sDet = 0;
                                        if (_ramEngine != null && _ramEngine.IsReady && sUid > 0
                                            && _ramEngine.TryReadPlayerDynamicsRam(sDbIdx, sUid, out var sDyn))
                                        {
                                            sPro = CoachingAttrHelper.ClampAttr(sDyn.Professionalism);
                                            sDet = CoachingAttrHelper.ClampAttr(sDyn.Determination);
                                            Interlocked.Increment(ref ramHits);
                                        }

                                        suggestedJsons[sIdx] =
                                            $"{{\"refKey\":{MiniJson.Esc(sRefKey)},\"uid\":{MiniJson.Num(sUid)},\"name\":{MiniJson.Esc(sName)},\"age\":{MiniJson.Num(sAge)},\"position\":{MiniJson.Esc(sPos)},\"professionalism\":{MiniJson.Num(sPro)},\"determination\":{MiniJson.Num(sDet)}}}";
                                    }
                                    catch { }
                                    finishSug();
                                });
                            }, onGroupSubDone);
                        }
                        else
                        {
                            onGroupSubDone();
                        }
                    }
                    catch
                    {
                        finishGroup();
                    }
                });
            }, () =>
            {
                onComplete(groupJsons.Where(x => !string.IsNullOrEmpty(x)).ToList(), Volatile.Read(ref ramHits));
            });
        }

        private void TrainingProReadSquad(
            Il2CppSystem.Collections.Generic.List<TypedValue> squadList,
            InteropReference mgrRef,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<TrainingProPlayerRecord[], int> onComplete)
        {
            int count = squadList != null ? Math.Min(squadList.Count, TrainingProHelper.MaxSquadPlayers) : 0;
            if (count <= 0)
            {
                onComplete(new TrainingProPlayerRecord[0], 0);
                return;
            }

            var records = new TrainingProPlayerRecord[count];
            int ramHits = 0;
            var props = new List<string>(TrainingProHelper.SquadPlayerLiteProps);

            BoundedAsyncWindow.Run(count, BoundedAsyncWindow.DefaultBindWindow, (pIdx, finishPlayer) =>
            {
                InteropReference pRef = null;
                try { pRef = AsLiveRef(squadList[pIdx]); } catch { }
                if (pRef == null)
                {
                    finishPlayer();
                    return;
                }

                CaptureSaveGuid(pRef);
                BindObjPropsWithContext(pRef, props, 450, false, mgrRef, teamRef, clubRef, (plVals, plScope) =>
                {
                    try
                    {
                        long uid = TvToLong(plVals.GetValueOrDefault("UniqueId")) ?? 0;
                        int dbIdx = ExtractCategoryDbIndex(pRef, EntityCategory.Person);
                        string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"trp_{MiniJson.Num(pIdx)}");
                        CacheEntity(refKey, pRef);
                        if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pRef);

                        string name = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStr(plVals.GetValueOrDefault("FullName")),
                            TvToStr(plVals.GetValueOrDefault("Name"))));
                        int age = (int)(TvToLong(plVals.GetValueOrDefault("Age")) ?? 0);
                        string pos = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStr(plVals.GetValueOrDefault("PositionCombinedString")),
                            TvToStr(plVals.GetValueOrDefault("NaturalPositionShortString")),
                            TvToStr(plVals.GetValueOrDefault("Position"))));
                        bool isGk = TvToBool(plVals.GetValueOrDefault("IsGoalkeeper"));

                        string happinessTraining = TrainingProExtractHappiness(plVals.GetValueOrDefault("HappinessTraining"));
                        string matchLoad = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStrOrDyn(plVals.GetValueOrDefault("MatchLoadDescription")),
                            TvToStrOrDyn(plVals.GetValueOrDefault("MatchLoad"))));
                        string mentoringEffect = TrainingProHelper.FormatMentoringEffect(TvToStrOrDyn(plVals.GetValueOrDefault("MentoringEffect")));
                        bool injuryPrev = TvToBool(plVals.GetValueOrDefault("InjuryPreventingTraining"));
                        string personality = MiniJson.CleanRichText(TvToStrOrDyn(plVals.GetValueOrDefault("Personality")));
                        string socialGroup = MiniJson.CleanRichText(TvToStrOrDyn(plVals.GetValueOrDefault("SocialGroup")));
                        string hierarchyTier = MiniJson.CleanRichText(FirstNonEmptyText(
                            TvToStrOrDyn(plVals.GetValueOrDefault("HierarchyTier")),
                            TvToStrOrDyn(plVals.GetValueOrDefault("SquadInfluence"))));

                        RamPlayerDynamicsSnapshot ramDyn = null;
                        RamPlayerTacticsSnapshot ramTac = null;
                        if (_ramEngine != null && _ramEngine.IsReady && uid > 0)
                        {
                            if (_ramEngine.TryReadPlayerDynamicsRam(dbIdx, uid, out var dynSnap))
                                ramDyn = dynSnap;
                            if (_ramEngine.TryReadPlayerTacticsRam(dbIdx, uid, out var tacSnap))
                                ramTac = tacSnap;
                        }

                        bool ramEnriched = ramDyn != null || ramTac != null;
                        if (ramEnriched) Interlocked.Increment(ref ramHits);

                        int ca = ramDyn != null ? ramDyn.Ca : (ramTac != null ? ramTac.Ca : 0);
                        int pa = ramDyn != null ? ramDyn.Pa : (ramTac != null ? ramTac.Pa : 0);
                        int morale = ramDyn != null ? ramDyn.Morale : (ramTac != null ? ramTac.Morale : 0);

                        int condition = ramTac != null ? TrainingProHelper.NormalizeConditionPct(ramTac.Condition) : 0;
                        int sharpness = ramTac != null ? TrainingProHelper.NormalizeConditionPct(ramTac.Sharpness) : 0;
                        int fatigue = ramTac != null ? ramTac.Fatigue : 0;
                        int leftFoot = ramTac != null ? CoachingAttrHelper.ClampAttr(ramTac.LeftFoot) : 0;
                        int rightFoot = ramTac != null ? CoachingAttrHelper.ClampAttr(ramTac.RightFoot) : 0;

                        int det = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Determination) : 0;
                        int ldr = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Leadership) : 0;
                        int pro = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Professionalism) : 0;
                        int amb = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Ambition) : 0;
                        int loy = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Loyalty) : 0;
                        int pre = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Pressure) : 0;
                        int spo = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Sportsmanship) : 0;
                        int tem = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Temperament) : 0;
                        int ada = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Adaptability) : 0;
                        int con = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Controversy) : 0;
                        int cns = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.Consistency) : 0;
                        int imp = ramDyn != null ? CoachingAttrHelper.ClampAttr(ramDyn.ImportantMatches) : 0;

                        var mScore = TrainingProHelper.ComputeMentoringScore(age, det, pro, amb, pre, spo, tem);

                        Action<double, string> emitRecord = (trainingRating, extraLoad) =>
                        {
                            try
                            {
                                string perfTier = TrainingProHelper.ClassifyTrainingPerformance(trainingRating);
                                string effectiveLoad = !string.IsNullOrEmpty(matchLoad) ? matchLoad : (extraLoad ?? "");

                                var psb = new StringBuilder(640);
                                psb.Append("{");
                                psb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                psb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                psb.Append($"\"name\":{MiniJson.Esc(name)},");
                                psb.Append($"\"age\":{MiniJson.Num(age)},");
                                psb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                psb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                psb.Append($"\"trainingRating\":{MiniJson.Num(trainingRating)},");
                                psb.Append($"\"performanceTier\":{MiniJson.Esc(perfTier)},");
                                psb.Append($"\"happinessTraining\":{MiniJson.Esc(happinessTraining)},");
                                psb.Append($"\"matchLoad\":{MiniJson.Esc(effectiveLoad)},");
                                psb.Append($"\"mentoringEffect\":{MiniJson.Esc(mentoringEffect)},");
                                psb.Append($"\"injuryPreventingTraining\":{(injuryPrev ? "true" : "false")},");
                                psb.Append($"\"personality\":{MiniJson.Esc(personality)},");
                                psb.Append($"\"socialGroup\":{MiniJson.Esc(socialGroup)},");
                                psb.Append($"\"hierarchyTier\":{MiniJson.Esc(hierarchyTier)},");
                                psb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                psb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                psb.Append($"\"morale\":{MiniJson.Num(morale)},");
                                psb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                psb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                psb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                psb.Append($"\"leftFoot\":{MiniJson.Num(leftFoot)},");
                                psb.Append($"\"rightFoot\":{MiniJson.Num(rightFoot)},");
                                psb.Append($"\"determination\":{MiniJson.Num(det)},");
                                psb.Append($"\"leadership\":{MiniJson.Num(ldr)},");
                                psb.Append($"\"professionalism\":{MiniJson.Num(pro)},");
                                psb.Append($"\"ambition\":{MiniJson.Num(amb)},");
                                psb.Append($"\"loyalty\":{MiniJson.Num(loy)},");
                                psb.Append($"\"pressure\":{MiniJson.Num(pre)},");
                                psb.Append($"\"sportsmanship\":{MiniJson.Num(spo)},");
                                psb.Append($"\"temperament\":{MiniJson.Num(tem)},");
                                psb.Append($"\"adaptability\":{MiniJson.Num(ada)},");
                                psb.Append($"\"controversy\":{MiniJson.Num(con)},");
                                psb.Append($"\"consistency\":{MiniJson.Num(cns)},");
                                psb.Append($"\"importantMatches\":{MiniJson.Num(imp)},");
                                psb.Append($"\"mentoringScore\":{MiniJson.Num(mScore.Score)},");
                                psb.Append($"\"mentoringFlag\":{MiniJson.Esc(mScore.Flag)},");
                                psb.Append($"\"ramEnriched\":{(ramEnriched ? "true" : "false")}");
                                psb.Append("}");

                                records[pIdx] = new TrainingProPlayerRecord
                                {
                                    Json = psb.ToString(),
                                    TrainingRating = trainingRating
                                };
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("TrainingProReadSquad emit error: " + ex.Message);
                            }
                            finally
                            {
                                finishPlayer();
                            }
                        };

                        var ptTv = plVals.GetValueOrDefault("PlayerTraining");
                        if (ptTv != null && !ptTv.IsNull)
                        {
                            TrainingProReadDynamicOrInterop(
                                ptTv,
                                new List<string>(TrainingProHelper.PlayerTrainingSubProps),
                                320,
                                mgrRef,
                                teamRef,
                                clubRef,
                                ptVals =>
                                {
                                    double rating = 0.0;
                                    string extraLoad = "";
                                    try
                                    {
                                        double? rawR = TvToStatDouble(ptVals.GetValueOrDefault("TrainingRating"));
                                        if (!rawR.HasValue || rawR.Value <= 0.0)
                                            rawR = TvToStatDouble(ptVals.GetValueOrDefault("TrainingRatingAndColour"));
                                        rating = TrainingProHelper.NormalizeTrainingRating(rawR);
                                        extraLoad = MiniJson.CleanRichText(FirstNonEmptyText(
                                            TvToStrOrDyn(ptVals.GetValueOrDefault("LoadDetail")),
                                            TvToStrOrDyn(ptVals.GetValueOrDefault("Workload"))));
                                    }
                                    catch { }
                                    emitRecord(rating, extraLoad);
                                });
                            return;
                        }

                        emitRecord(0.0, "");
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("TrainingProReadSquad item error: " + ex.Message);
                        finishPlayer();
                    }
                });
            }, () =>
            {
                onComplete(records, Volatile.Read(ref ramHits));
            });
        }

        private void TrainingProReadDynamicOrInterop(
            TypedValue containerTv,
            List<string> propNames,
            int waitMs,
            InteropReference mgrRef,
            InteropReference teamRef,
            InteropReference clubRef,
            Action<Dictionary<string, TypedValue>> onDone)
        {
            if (containerTv == null || containerTv.IsNull || propNames == null || propNames.Count == 0)
            {
                onDone(new Dictionary<string, TypedValue>());
                return;
            }

            DynamicReference dynRef = null;
            try { dynRef = containerTv.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dynRef != null)
            {
                var dict = new Dictionary<string, TypedValue>(propNames.Count);
                for (int i = 0; i < propNames.Count; i++)
                {
                    string p = propNames[i];
                    var v = ReadDynamicProp(dynRef, p);
                    if (v != null && !v.IsNull) dict[p] = v;
                }
                onDone(dict);
                return;
            }

            var liveRef = AsLiveRef(containerTv);
            if (liveRef != null)
            {
                BindObjPropsWithContext(liveRef, propNames, waitMs, false, mgrRef, teamRef, clubRef, (vals, _) => onDone(vals));
                return;
            }

            ReadDynamicOrInteropProps(containerTv, propNames, waitMs, onDone);
        }

        private string TrainingProExtractHappiness(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dyn = tv.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    string desc = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "desc", Cc("desc"))));
                    if (!string.IsNullOrEmpty(desc) && desc != "-") return desc;
                    var detailList = TryGetTypedList(ReadDynamicProp(dyn, "6NmT", Cc("6NmT")));
                    if (detailList != null && detailList.Count > 0)
                    {
                        string detail = MiniJson.CleanRichText(TvToStrOrDyn(detailList[0]));
                        if (!string.IsNullOrEmpty(detail) && detail != "-") return detail;
                    }
                }
            }
            catch { }
            string fallback = MiniJson.CleanRichText(TvToStrOrDyn(tv));
            return TrainingProIsRawTypeLeak(fallback) ? "" : fallback;
        }

        private static bool TrainingProIsRawTypeLeak(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            return s.IndexOf("System.Collections.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("SI.Core.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("SI.Bindable.", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static string TrainingProFormatUnitInvolvement(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean) || clean == "0") return "";
            return clean;
        }

        private static List<TrainingProCalendarDayRecord> TrainingProMergeCalendarDays(
            List<TrainingProCalendarDayRecord> weekDays,
            List<TrainingProCalendarDayRecord> calendarDays)
        {
            if ((weekDays == null || weekDays.Count == 0) && (calendarDays == null || calendarDays.Count == 0))
                return new List<TrainingProCalendarDayRecord>();
            if (weekDays == null || weekDays.Count == 0) return calendarDays;
            if (calendarDays == null || calendarDays.Count == 0) return weekDays;

            int count = Math.Max(weekDays.Count, calendarDays.Count);
            var merged = new List<TrainingProCalendarDayRecord>(count);
            for (int i = 0; i < count; i++)
            {
                var w = i < weekDays.Count ? weekDays[i] : null;
                var c = i < calendarDays.Count ? calendarDays[i] : null;
                string dow = !string.IsNullOrEmpty(w?.DayOfWeek) ? w.DayOfWeek
                    : (!string.IsNullOrEmpty(c?.DayOfWeek) ? c.DayOfWeek : TrainingProWeekdayName(i));
                string dom = !string.IsNullOrEmpty(c?.DayOfMonth) ? c.DayOfMonth : (w?.DayOfMonth ?? "");
                string label = !string.IsNullOrEmpty(w?.Label) ? w.Label : (c?.Label ?? "");
                merged.Add(new TrainingProCalendarDayRecord
                {
                    DayOfWeek = dow,
                    DayOfMonth = dom,
                    Label = label,
                    IsCurrent = (c != null && c.IsCurrent) || (w != null && w.IsCurrent),
                    HasPassed = (c != null && c.HasPassed) || (w != null && w.HasPassed),
                    Intensity = (w != null && w.Intensity > 0) ? w.Intensity : (c?.Intensity ?? 0.0)
                });
            }
            return merged;
        }

        private List<string> TrainingProExtractStringList(TypedValue tv)
        {
            var result = new List<string>();
            if (tv == null || tv.IsNull) return result;

            var list = TryGetTypedList(tv);
            if (list != null && list.Count > 0)
            {
                int cap = Math.Min(list.Count, 12);
                for (int i = 0; i < cap; i++)
                {
                    try
                    {
                        string item = MiniJson.CleanRichText(TvToStrOrDyn(list[i]));
                        if (!string.IsNullOrEmpty(item) && !TrainingProIsRawTypeLeak(item) && !result.Contains(item))
                            result.Add(item);
                    }
                    catch { }
                }
                return result;
            }

            string scalar = MiniJson.CleanRichText(TvToStrOrDyn(tv));
            if (string.IsNullOrEmpty(scalar) || TrainingProIsRawTypeLeak(scalar)) return result;

            if (scalar.IndexOf(',') >= 0 || scalar.IndexOf(';') >= 0)
            {
                string[] parts = scalar.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < parts.Length && result.Count < 12; i++)
                {
                    string trimmed = parts[i].Trim();
                    if (!string.IsNullOrEmpty(trimmed) && !result.Contains(trimmed))
                        result.Add(trimmed);
                }
            }
            else
            {
                result.Add(scalar);
            }

            return result;
        }

        private static string TrainingProBuildUnitJson(
            string id,
            string name,
            string type,
            string involvement,
            string nextWeekInvolvement,
            List<string> topAttributes,
            List<string> nextWeekTopAttributes)
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"id\":{MiniJson.Esc(id ?? "")},");
            sb.Append($"\"name\":{MiniJson.Esc(name ?? "")},");
            sb.Append($"\"type\":{MiniJson.Esc(type ?? "")},");
            sb.Append($"\"involvement\":{MiniJson.Esc(involvement ?? "")},");
            sb.Append($"\"nextWeekInvolvement\":{MiniJson.Esc(nextWeekInvolvement ?? "")},");
            sb.Append("\"topAttributes\":[");
            for (int i = 0; i < topAttributes.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(MiniJson.Esc(topAttributes[i] ?? ""));
            }
            sb.Append("],\"nextWeekTopAttributes\":[");
            for (int i = 0; i < nextWeekTopAttributes.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(MiniJson.Esc(nextWeekTopAttributes[i] ?? ""));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static string TrainingProWeekdayName(int idx)
        {
            switch (idx)
            {
                case 0: return "Thứ Hai";
                case 1: return "Thứ Ba";
                case 2: return "Thứ Tư";
                case 3: return "Thứ Năm";
                case 4: return "Thứ Sáu";
                case 5: return "Thứ Bảy";
                case 6: return "Chủ Nhật";
                default: return $"Ngày #{MiniJson.Num(idx + 1)}";
            }
        }

        private sealed class TrainingTalkSingleResult
        {
            public string RefKey = "";
            public string Status = "failed"; // "ok" | "skipped" | "failed"
            public string Line = "";
            public string Reply = "";
            public string Reason = "";
        }

        private List<TrainingProHelper.TrainingTalkOption> TrainingProExtractTalkOptions(TypedValue actionsTv)
        {
            var result = new List<TrainingProHelper.TrainingTalkOption>();
            var actDyn = actionsTv?.Get()?.TryCast<DynamicReference>();
            if (actDyn == null) return result;

            var seen = new HashSet<string>(StringComparer.Ordinal);
            uint ccTitle = Cc("9hWl");
            uint ccEnabled = Cc("0xDm");
            uint ccEven = Cc("even");
            uint ccRespId = Cc("zcpV");
            uint ccRespVal = Cc("sf3p");
            uint ccBuQp = Cc("BuQp");
            uint ccExitFlag = Cc("ZDXC");
            uint cc4E3T = Cc("4E3T");
            uint cc5CDl = Cc("5CDl");

            Action<DynamicReference, string, bool> tryAddLeaf = (rawItem, groupTitle, forceExit) =>
            {
                if (rawItem == null) return;
                var row = UnwrapActionRow(rawItem) ?? rawItem;
                var enTv = ReadDynamicProp(row, "0xDm", ccEnabled);
                if (enTv != null && !enTv.IsNull && !TvToBool(enTv))
                    return;

                uint evId = (uint)(TvToLong(ReadDynamicProp(row, "even", ccEven)) ?? 0L);
                if (evId == 0u) return;

                string text = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(row, "9hWl", ccTitle)));
                var respIdTv = ReadDynamicProp(row, "zcpV", ccRespId);
                var respValTv = ReadDynamicProp(row, "sf3p", ccRespVal);
                var buqpTv = ReadDynamicProp(row, "BuQp", ccBuQp);
                long respId = TvToLong(respIdTv) ?? -1L;
                long respVal = TvToLong(respValTv) ?? -1L;
                bool isExit = forceExit
                    || evId == (uint)InteropEventIDs.EventFmxClearChanges
                    || TvToBool(ReadDynamicProp(row, "ZDXC", ccExitFlag));

                if (!isExit && (respValTv == null || respValTv.IsNull))
                    return;

                string key = $"{evId}:{respVal}:{text}";
                if (!seen.Add(key)) return;

                result.Add(new TrainingProHelper.TrainingTalkOption
                {
                    Text = text,
                    GroupTitle = groupTitle ?? "",
                    EventId = evId,
                    ResponseId = respId,
                    ResponseValue = respVal,
                    IsExit = isExit,
                    RawResponseIdTv = respIdTv,
                    RawResponseValueTv = respValTv,
                    RawBuQpTv = buqpTv
                });
            };

            Action<TypedValue, string, bool> scanList = null;
            scanList = (listTv, parentGroup, forceExit) =>
            {
                if (listTv == null || listTv.IsNull) return;
                var singleDyn = listTv.Get()?.TryCast<DynamicReference>();
                if (singleDyn != null)
                {
                    tryAddLeaf(singleDyn, parentGroup, forceExit);
                    return;
                }
                var list = TryGetTypedList(listTv);
                if (list == null || list.Count == 0) return;

                for (int i = 0; i < list.Count; i++)
                {
                    var itemDyn = list[i]?.Get()?.TryCast<DynamicReference>();
                    if (itemDyn == null) continue;
                    var row = UnwrapActionRow(itemDyn) ?? itemDyn;
                    string grpName = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(row, "9hWl", ccTitle)));
                    string effectiveGroup = !string.IsNullOrEmpty(grpName) ? grpName : parentGroup;

                    var children4E3T = ReadDynamicProp(itemDyn, "4E3T", cc4E3T);
                    var children5CDl = ReadDynamicProp(row, "5CDl", cc5CDl);
                    bool hasChildren = false;
                    var c1 = TryGetTypedList(children4E3T);
                    if (c1 != null && c1.Count > 0)
                    {
                        hasChildren = true;
                        scanList(children4E3T, effectiveGroup, forceExit);
                    }
                    var c2 = TryGetTypedList(children5CDl);
                    if (c2 != null && c2.Count > 0)
                    {
                        hasChildren = true;
                        scanList(children5CDl, effectiveGroup, forceExit);
                    }
                    if (!hasChildren)
                    {
                        tryAddLeaf(row, parentGroup, forceExit);
                    }
                }
            };

            // 1) NPC exit actions (eD5C) first so exit options are always discovered
            var npcs = TryGetTypedList(ReadDynamicProp(actDyn, " J1j", Cc(" J1j")));
            if (npcs != null)
            {
                for (int i = 0; i < npcs.Count; i++)
                {
                    var npcDyn = npcs[i]?.Get()?.TryCast<DynamicReference>();
                    var npcActi = npcDyn != null ? ReadDynamicProp(npcDyn, "acti", Cc("acti"))?.Get()?.TryCast<DynamicReference>() : null;
                    if (npcActi != null)
                        scanList(ReadDynamicProp(npcActi, "eD5C", Cc("eD5C")), "", true);
                }
            }

            // 2) Dropdown groups (4w2N) and direct buttons (NB2n)
            scanList(ReadDynamicProp(actDyn, "4w2N", Cc("4w2N")), "", false);
            scanList(ReadDynamicProp(actDyn, "NB2n", Cc("NB2n")), "", false);
            return result;
        }

        private string TrainingProExtractLatestReplyBubble(TypedValue actionsTv)
        {
            var actDyn = actionsTv?.Get()?.TryCast<DynamicReference>();
            if (actDyn == null) return "";

            var npcs = TryGetTypedList(ReadDynamicProp(actDyn, " J1j", Cc(" J1j")));
            if (npcs == null || npcs.Count == 0) return "";

            var npcDyn = npcs[0]?.Get()?.TryCast<DynamicReference>();
            if (npcDyn == null) return "";

            var bubblesTv = ReadDynamicProp(npcDyn, "90jx", Cc("90jx"));
            if (bubblesTv == null || bubblesTv.IsNull) return "";

            var singleBubble = bubblesTv.Get()?.TryCast<DynamicReference>();
            if (singleBubble != null)
                return MiniJson.CleanRichText(TvToStr(ReadDynamicProp(singleBubble, "Strn", Cc("Strn"))));

            var bubbleList = TryGetTypedList(bubblesTv);
            if (bubbleList == null || bubbleList.Count == 0) return "";

            var parts = new List<string>(bubbleList.Count);
            for (int i = 0; i < bubbleList.Count; i++)
            {
                var bDyn = bubbleList[i]?.Get()?.TryCast<DynamicReference>();
                if (bDyn == null) continue;
                string txt = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(bDyn, "Strn", Cc("Strn"))));
                if (!string.IsNullOrEmpty(txt))
                    parts.Add(txt);
            }
            return parts.Count > 0 ? parts[0] : "";
        }

        private void TrainingProExecuteTalkBatch(ActionID actionId, string op, List<string> refKeys, Action<string> finish)
        {
            if (_readOnlyMode)
            {
                finish(ReadOnlyModeErrorJson);
                return;
            }

            int maxCount = Math.Min(refKeys.Count, 40);
            var results = new List<TrainingTalkSingleResult>(maxCount);

            Action<int> runNext = null;
            runNext = idx =>
            {
                if (idx >= maxCount)
                {
                    int succeeded = 0, skipped = 0, failed = 0;
                    var sb = new StringBuilder(256 + results.Count * 160);
                    for (int i = 0; i < results.Count; i++)
                    {
                        if (results[i].Status == "ok") succeeded++;
                        else if (results[i].Status == "skipped") skipped++;
                        else failed++;
                    }
                    bool ok = succeeded > 0;
                    string topErr = "";
                    if (!ok && results.Count == 1)
                        topErr = !string.IsNullOrEmpty(results[0].Reason) ? results[0].Reason : "FM27 chưa mở hội thoại tập luyện cho cầu thủ này lúc này.";
                    else if (!ok && skipped > 0)
                        topErr = $"Tất cả {skipped} cầu thủ đều vừa trao đổi tập luyện gần đây (FM27 đang tạm khóa hội thoại).";
                    else if (!ok)
                        topErr = "Không thể thực hiện hội thoại tập luyện lúc này.";

                    sb.Append($"{{\"ok\":{(ok ? "true" : "false")},\"op\":{MiniJson.Esc(op)},\"dispatched\":{MiniJson.Num(succeeded)},\"succeeded\":{MiniJson.Num(succeeded)},\"skipped\":{MiniJson.Num(skipped)},\"failed\":{MiniJson.Num(failed)},");
                    if (!string.IsNullOrEmpty(topErr))
                        sb.Append($"\"error\":{MiniJson.Esc(topErr)},");
                    sb.Append("\"results\":[");
                    for (int i = 0; i < results.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        var r = results[i];
                        sb.Append('{');
                        sb.Append($"\"refKey\":{MiniJson.Esc(r.RefKey)},");
                        sb.Append($"\"status\":{MiniJson.Esc(r.Status)},");
                        sb.Append($"\"line\":{MiniJson.Esc(r.Line)},");
                        sb.Append($"\"reply\":{MiniJson.Esc(r.Reply)},");
                        sb.Append($"\"reason\":{MiniJson.Esc(r.Reason)}");
                        sb.Append('}');
                    }
                    sb.Append("]}");
                    finish(sb.ToString());
                    return;
                }

                TrainingProExecuteTalkSingle(actionId, refKeys[idx], singleRes =>
                {
                    results.Add(singleRes);
                    if (idx + 1 < maxCount)
                        RunDelayed(140, () => runNext(idx + 1));
                    else
                        runNext(idx + 1);
                });
            };

            EnsureContextRefsThen(() => runNext(0));
        }

        private void TrainingProExecuteTalkSingle(ActionID actionId, string refKey, Action<TrainingTalkSingleResult> onDone)
        {
            int doneFlag = 0;
            bool isPraise = actionId == ActionID.PraisePlayerTrainingDevelopment;
            Action<TrainingTalkSingleResult> finishOne = r =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(r);
            };

            ResolveEntity("person", refKey, (targetRef, rErr) =>
            {
                if (targetRef == null)
                {
                    finishOne(new TrainingTalkSingleResult { RefKey = refKey, Status = "failed", Reason = rErr ?? "Không tìm thấy cầu thủ." });
                    return;
                }

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null || _cachedMgrRef == null)
                {
                    finishOne(new TrainingTalkSingleResult { RefKey = refKey, Status = "failed", Reason = "Ngữ cảnh FM27 chưa sẵn sàng." });
                    return;
                }

                var scope = new BindingScope();
                Action<TrainingTalkSingleResult> doneAndDispose = res =>
                {
                    try { scope.Dispose(_bindings); } catch { }
                    finishOne(res);
                };

                try
                {
                    var recordsList = new Il2CppSystem.Collections.Generic.List<TypedValue>();
                    recordsList.Add(TypedValue.Create(targetRef));
                    var recordsTv = TypedValue.Create(recordsList);

                    BindObjPropsWithContextCore(
                        gameRef,
                        new List<string> { "Action" },
                        450,
                        true,
                        _cachedMgrRef,
                        _cachedTeamRef,
                        _cachedClubRef,
                        new Dictionary<string, TypedValue> { ["Records"] = recordsTv, ["ID"] = TypedValue.Create((uint)actionId) },
                        scope,
                        SettleDebounceMs,
                        (actVals, _, __) =>
                        {
                            var actionRef = AsLiveRef(actVals.GetValueOrDefault("Action"));
                            if (actionRef == null)
                            {
                                doneAndDispose(new TrainingTalkSingleResult
                                {
                                    RefKey = refKey,
                                    Status = "skipped",
                                    Reason = "Đã khen/nhắc gần đây hoặc FM27 chưa mở hội thoại cho cầu thủ này."
                                });
                                return;
                            }

                            BindObjPropsWithContextCore(
                                actionRef,
                                new List<string> { "Items" },
                                450,
                                true,
                                _cachedMgrRef,
                                _cachedTeamRef,
                                _cachedClubRef,
                                new Dictionary<string, TypedValue> { ["Records"] = recordsTv },
                                scope,
                                SettleDebounceMs,
                                (itemVals, ___, ____) =>
                                {
                                    try
                                    {
                                        var items = TryGetTypedList(itemVals.GetValueOrDefault("Items"));
                                        var dyn = (items != null && items.Count > 0) ? items[0]?.Get()?.TryCast<DynamicReference>() : null;
                                        if (dyn == null)
                                        {
                                            doneAndDispose(new TrainingTalkSingleResult
                                            {
                                                RefKey = refKey,
                                                Status = "skipped",
                                                Reason = "Đã khen/nhắc gần đây hoặc FM27 chưa mở hội thoại."
                                            });
                                            return;
                                        }

                                        bool disabled = TvToBool(ReadDynamicProp(dyn, "Disabled", 0x3732366Au));
                                        if (disabled)
                                        {
                                            string hint = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "Hint", 0x68696E74u)));
                                            doneAndDispose(new TrainingTalkSingleResult
                                            {
                                                RefKey = refKey,
                                                Status = "skipped",
                                                Reason = !string.IsNullOrEmpty(hint) ? hint : "FM27 đang tạm khóa hội thoại cho cầu thủ này."
                                            });
                                            return;
                                        }

                                        var acdt = ReadDynamicProp(dyn, "ActionData", 0x61636474u)?.Get()?.TryCast<DynamicReference>();
                                        var potcTv = acdt != null ? ReadDynamicProp(acdt, "PotC", Cc("PotC")) : null;
                                        if (potcTv == null || potcTv.IsNull)
                                        {
                                            doneAndDispose(new TrainingTalkSingleResult
                                            {
                                                RefKey = refKey,
                                                Status = "failed",
                                                Reason = "FM27 không trả về phiên hội thoại hợp lệ."
                                            });
                                            return;
                                        }

                                        BindObjPropsWithContextCore(
                                            targetRef,
                                            new List<string> { "ConversationEditSession" },
                                            600,
                                            true,
                                            _cachedMgrRef,
                                            _cachedTeamRef,
                                            _cachedClubRef,
                                            new Dictionary<string, TypedValue> { ["PotentialConversation"] = potcTv },
                                            scope,
                                            SettleDebounceMs,
                                            (cvVals, _____, ______) =>
                                            {
                                                var convRef = AsLiveRef(cvVals.GetValueOrDefault("ConversationEditSession"));
                                                if (convRef == null)
                                                {
                                                    doneAndDispose(new TrainingTalkSingleResult
                                                    {
                                                        RefKey = refKey,
                                                        Status = "skipped",
                                                        Reason = "Không thể khởi tạo phiên hội thoại trong FM27 lúc này."
                                                    });
                                                    return;
                                                }

                                                BindObjPropsWithContextCore(
                                                    convRef,
                                                    new List<string> { "SpeakTo" },
                                                    550,
                                                    true,
                                                    _cachedMgrRef,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    null,
                                                    scope,
                                                    SettleDebounceMs,
                                                    (cVals, a1, a2) =>
                                                    {
                                                        var speakRef = AsLiveRef(cVals.GetValueOrDefault("SpeakTo"));
                                                        if (speakRef == null)
                                                        {
                                                            doneAndDispose(new TrainingTalkSingleResult
                                                            {
                                                                RefKey = refKey,
                                                                Status = "failed",
                                                                Reason = "Không tìm thấy SpeakTo trong phiên hội thoại."
                                                            });
                                                            return;
                                                        }

                                                        string openingLine = "";
                                                        string latestReply = "";
                                                        bool sentOpening = false;

                                                        Action<int> runTurn = null;
                                                        runTurn = turn =>
                                                        {
                                                            if (turn > 3)
                                                            {
                                                                doneAndDispose(new TrainingTalkSingleResult
                                                                {
                                                                    RefKey = refKey,
                                                                    Status = sentOpening ? "ok" : "failed",
                                                                    Line = openingLine,
                                                                    Reply = latestReply
                                                                });
                                                                return;
                                                            }

                                                            BindObjPropsWithContextCore(
                                                                speakRef,
                                                                new List<string> { "Actions", "HasActions" },
                                                                550,
                                                                true,
                                                                _cachedMgrRef,
                                                                _cachedTeamRef,
                                                                _cachedClubRef,
                                                                null,
                                                                scope,
                                                                SettleDebounceMs,
                                                                (sVals, b1, b2) =>
                                                                {
                                                                    try
                                                                    {
                                                                        var actionsTv = sVals.GetValueOrDefault("Actions");
                                                                        if (turn > 0)
                                                                        {
                                                                            string b = TrainingProExtractLatestReplyBubble(actionsTv);
                                                                            if (!string.IsNullOrEmpty(b))
                                                                                latestReply = b;
                                                                        }

                                                                        var opts = TrainingProExtractTalkOptions(actionsTv);
                                                                        int pickIdx = TrainingProHelper.SelectTrainingTalkOption(opts, turn, isPraise);
                                                                        if (pickIdx < 0 || pickIdx >= opts.Count)
                                                                        {
                                                                            doneAndDispose(new TrainingTalkSingleResult
                                                                            {
                                                                                RefKey = refKey,
                                                                                Status = sentOpening ? "ok" : "skipped",
                                                                                Line = openingLine,
                                                                                Reply = latestReply,
                                                                                Reason = sentOpening ? "" : "Không có câu thoại tập luyện khả dụng."
                                                                            });
                                                                            return;
                                                                        }

                                                                        var chosen = opts[pickIdx];
                                                                        if (turn == 0 && !string.IsNullOrEmpty(chosen.Text))
                                                                            openingLine = chosen.Text;

                                                                        bool isExit = TrainingProHelper.IsExitTalkOption(chosen);
                                                                        var pDyn = new DynamicReference();
                                                                        if (chosen.RawResponseIdTv != null && !chosen.RawResponseIdTv.IsNull)
                                                                            pDyn[Cc("zcpV")] = chosen.RawResponseIdTv;
                                                                        if (chosen.RawResponseValueTv != null && !chosen.RawResponseValueTv.IsNull)
                                                                            pDyn[Cc("sf3p")] = chosen.RawResponseValueTv;
                                                                        if (chosen.RawBuQpTv != null && !chosen.RawBuQpTv.IsNull)
                                                                            pDyn[Cc("BuQp")] = chosen.RawBuQpTv;

                                                                        _interop.SendEvent(chosen.EventId, speakRef, isExit ? TypedValue.Null : TypedValue.Create(pDyn));
                                                                        Plugin.WriteLog($"[TrainingTalk] {refKey} turn={turn} ev={chosen.EventId} sf3p={chosen.ResponseValue} exit={isExit} '{chosen.Text}'");

                                                                        if (isExit)
                                                                        {
                                                                            RunDelayed(160, () =>
                                                                            {
                                                                                doneAndDispose(new TrainingTalkSingleResult
                                                                                {
                                                                                    RefKey = refKey,
                                                                                    Status = "ok",
                                                                                    Line = openingLine,
                                                                                    Reply = latestReply
                                                                                });
                                                                            });
                                                                            return;
                                                                        }

                                                                        sentOpening = true;
                                                                        RunDelayed(320, () => runTurn(turn + 1));
                                                                    }
                                                                    catch (Exception ex)
                                                                    {
                                                                        doneAndDispose(new TrainingTalkSingleResult
                                                                        {
                                                                            RefKey = refKey,
                                                                            Status = sentOpening ? "ok" : "failed",
                                                                            Line = openingLine,
                                                                            Reply = latestReply,
                                                                            Reason = sentOpening ? "" : ex.Message
                                                                        });
                                                                    }
                                                                });
                                                        };

                                                        runTurn(0);
                                                    });
                                            });
                                    }
                                    catch (Exception ex)
                                    {
                                        doneAndDispose(new TrainingTalkSingleResult { RefKey = refKey, Status = "failed", Reason = ex.Message });
                                    }
                                });
                        });
                }
                catch (Exception ex)
                {
                    doneAndDispose(new TrainingTalkSingleResult { RefKey = refKey, Status = "failed", Reason = ex.Message });
                }
            });
        }

        private static string TrainingProBuildEmptyJson(bool ok, string error, string clubName)
        {
            var sb = new StringBuilder(384);
            sb.Append($"{{\"ok\":{(ok ? "true" : "false")},\"ramTurbo\":false,\"elapsedMs\":0,");
            if (!string.IsNullOrEmpty(error))
                sb.Append($"\"error\":{MiniJson.Esc(error)},");
            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},\"facilities\":\"\",");
            sb.Append("\"summary\":{\"avgRating\":0,\"statusText\":\"\",\"monthlyText\":\"\",\"lastWeekTemplate\":\"\",\"lastWeekCategory\":\"\",\"improvedCount\":0,\"regressedCount\":0,\"notableDevelopments\":\"\",\"praiseCount\":0,\"warnCount\":0},");
            sb.Append("\"calendar\":{\"title\":\"\",\"humanControlled\":false,\"scheduleName\":\"\",\"scheduleCategory\":\"\",\"scheduleDescription\":\"\",\"weekStartDate\":\"\",\"weekOverrideText\":\"\",\"canEdit\":false,\"canReset\":false,\"intensityAverage\":0,\"impactAverage\":0,\"daysOverviewText\":\"\",\"days\":[]},");
            sb.Append("\"units\":[],\"mentoringGroups\":[],\"players\":[]}");
            return sb.ToString();
        }
    }
}
