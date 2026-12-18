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
using UnityEngine;

namespace FM27StudioBridge
{
    internal sealed class AutoSimConfig
    {
        public string Mode = "autopilot"; // autopilot | holiday
        public string StopMode = "days";  // date | days | matches | next_match_before | next_match_after | transfer_window | end_of_season | indefinite
        public string TargetDate = "";
        public int TargetDays = 7;
        public int TargetMatches = 1;

        // Matchday & Instant Result
        public bool InstantResultEnabled = true;
        public string LineupStrategy = "fix_unavailable"; // keep | fix_unavailable | best_xi | rotated_slight | rotated_more | rotated_full | youngsters | smart_opponent
        public int MatchPlanIndex = -1;
        public bool ApplyOppInstructions = true;
        public bool HandOverTeamTalk = true;
        public bool AutoSkipPostMatch = true;

        // Must-Respond Policies
        public string PressPolicy = "assistant";          // assistant | no_comment | early_exit | pause
        public string SquadNumbersPolicy = "auto_number"; // auto_number | pause
        public string RegistrationPolicy = "auto_select"; // auto_select | pause
        public string CupDrawPolicy = "draw_all";         // draw_all | pause
        public string AdvicePolicy = "acknowledge";       // apply_all | acknowledge | ignore
        public string TransferOfferPolicy = "pause";      // pause | delay_week | reject_all
        public string ExpiringContractPolicy = "ignore";  // ignore | dof_negotiate | pause
        public string CaptainPolicy = "quick_pick";       // quick_pick | pause
        public string BonusPolicy = "normal";             // high | normal | low | pause
        public string InjuryTreatmentPolicy = "physio";   // physio | specialist | injection | pause
        public bool DismissForcedScreens = true;
        public bool MarkInboxRead = false;
        public string UnknownTaskFallback = "pause";      // pause | holiday_1day

        // Smart Stop Triggers
        public bool StopBeforeBigMatch = false;
        public bool StopOnKeyInjury = false;
        public int KeyPlayerMinCa = 140;
        public int StopOnLosingStreak = 0; // 0 = disabled, 2..5
        public bool StopOnTransferOffer = false;
        public bool StopOnYouthIntake = false;
        public bool StopOnPivotalMoment = false;

        // Pre-Match Studio Buffs (ALL OFF by default!)
        public bool BuffHealTeam = false;
        public bool BuffMaxFitness = false;
        public bool BuffRemoveBans = false;
        public bool BuffMaxMorale = false;
        public bool BuffOnlyCongested = false;

        // Speed & Safety
        public bool TurboDetailLevels = false;
        public bool AutoSaveBeforeStart = false;
        public int AutoSaveEveryMatches = 0;

        // Holiday-specific options (when Mode == "holiday")
        public bool HolidayUseCurrentTactics = true;
        public bool HolidayUseTeamSelection = true;
        public bool HolidayOnlySellListed = false;
        public int HolidayTransferOffersType = -1;
        public bool HolidayApplyForJobs = false;
        public int HolidayApplyForJobsOption = 0;
    }

    internal sealed class AutoSimLogEntry
    {
        public long Seq;
        public string Timestamp;
        public string GameDate;
        public string Kind;   // info | action | match | task | warn | stop | buff | error
        public string Title;
        public string Detail;
    }

    internal static class AutoSimHelper
    {
        public const int MaxLogEntries = 100;
        public const int MaxResolveRetriesPerState = 3;
        public const int MaxSubmitTeamRetries = 2;
        public const int MaxStuckContinueTicks = 20;
        public const int MaxDisabledWaitTicks = 24;
        public const long StepWatchdogTimeoutMs = 15000L;

        public static string NormalizeChoice(string raw, string fallback, params string[] allowed)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(s)) return fallback;
            for (int i = 0; i < allowed.Length; i++)
            {
                if (string.Equals(s, allowed[i], StringComparison.Ordinal))
                    return allowed[i];
            }
            return fallback;
        }

        public static bool ParseBool(Dictionary<string, string> dict, string key, bool fallback)
        {
            if (dict == null || !dict.TryGetValue(key, out string raw) || string.IsNullOrWhiteSpace(raw))
                return fallback;
            string s = raw.Trim().ToLowerInvariant();
            if (s == "true" || s == "1" || s == "yes" || s == "on") return true;
            if (s == "false" || s == "0" || s == "no" || s == "off") return false;
            return fallback;
        }

        public static int ParseInt(Dictionary<string, string> dict, string key, int fallback, int min, int max)
        {
            if (dict == null || !dict.TryGetValue(key, out string raw) || string.IsNullOrWhiteSpace(raw))
                return fallback;
            if (!int.TryParse(raw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int v))
                return fallback;
            if (v < min) return min;
            if (v > max) return max;
            return v;
        }

        public static string AddDaysIso(string baseIso, int days)
        {
            if (!DateWriteHelper.TryParseIsoDate(baseIso ?? "", out int y, out int m, out int d, out _))
                return "";
            try
            {
                var dt = new System.DateTime(y, m, d, 0, 0, 0, DateTimeKind.Utc).AddDays(days);
                return dt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            }
            catch
            {
                return "";
            }
        }

        public static string ComputeMilestoneDateIso(string currentIso, string stopMode)
        {
            if (!DateWriteHelper.TryParseIsoDate(currentIso ?? "", out int y, out int m, out int d, out _))
                return "";
            string sm = (stopMode ?? "").Trim().ToLowerInvariant();
            if (sm == "transfer_window")
            {
                if (m == 1) return $"{y:0000}-02-01";
                if (m >= 2 && m <= 8) return $"{y:0000}-09-01";
                return $"{(y + 1):0000}-02-01";
            }
            if (sm == "end_of_season")
            {
                if (m <= 5) return $"{y:0000}-06-01";
                return $"{(y + 1):0000}-06-01";
            }
            return "";
        }

        public static bool IsDateAtOrPast(string currentIso, string targetIso)
        {
            if (string.IsNullOrWhiteSpace(currentIso) || string.IsNullOrWhiteSpace(targetIso))
                return false;
            if (!DateWriteHelper.TryParseIsoDate(currentIso.Trim(), out int cy, out int cm, out int cd, out _))
                return false;
            if (!DateWriteHelper.TryParseIsoDate(targetIso.Trim(), out int ty, out int tm, out int td, out _))
                return false;
            int curKey = cy * 10000 + cm * 100 + cd;
            int tgtKey = ty * 10000 + tm * 100 + td;
            return curKey >= tgtKey;
        }

        public static int DaysBetweenIso(string fromIso, string toIso)
        {
            if (!DateWriteHelper.TryParseIsoDate(fromIso ?? "", out int fy, out int fm, out int fd, out _))
                return 0;
            if (!DateWriteHelper.TryParseIsoDate(toIso ?? "", out int ty, out int tm, out int td, out _))
                return 0;
            try
            {
                var a = new System.DateTime(fy, fm, fd, 0, 0, 0, DateTimeKind.Utc);
                var b = new System.DateTime(ty, tm, td, 0, 0, 0, DateTimeKind.Utc);
                return (int)Math.Round((b - a).TotalDays);
            }
            catch
            {
                return 0;
            }
        }

        /// <summary>
        /// Strictly derives TargetDate based on StopMode so a stale saved targetDate can NEVER
        /// override "days", "end_of_season", "transfer_window", "matches", or "next_match_*".
        /// </summary>
        public static AutoSimConfig ParseConfig(Dictionary<string, string> dict, string currentGameIso)
        {
            var cfg = new AutoSimConfig();
            if (dict == null) return cfg;

            cfg.Mode = NormalizeChoice(dict.GetValueOrDefault("mode"), "autopilot", "autopilot", "holiday");
            cfg.StopMode = NormalizeChoice(
                dict.GetValueOrDefault("stopMode"),
                "days",
                "date", "days", "matches", "next_match_before", "next_match_after", "transfer_window", "end_of_season", "indefinite");

            if (cfg.Mode == "holiday" && cfg.StopMode == "matches")
                cfg.StopMode = "days";

            cfg.TargetDays = ParseInt(dict, "targetDays", 7, 1, 1825);
            cfg.TargetMatches = ParseInt(dict, "targetMatches", 1, 1, 100);

            string rawDate = (dict.GetValueOrDefault("targetDate") ?? "").Trim();
            switch (cfg.StopMode)
            {
                case "date":
                    if (DateWriteHelper.TryParseIsoDate(rawDate, out int ty, out int tm, out int td, out _))
                        cfg.TargetDate = $"{ty:0000}-{tm:00}-{td:00}";
                    else
                        cfg.TargetDate = "";
                    break;
                case "days":
                    cfg.TargetDate = !string.IsNullOrEmpty(currentGameIso)
                        ? AddDaysIso(currentGameIso, cfg.TargetDays)
                        : "";
                    break;
                case "transfer_window":
                case "end_of_season":
                    cfg.TargetDate = !string.IsNullOrEmpty(currentGameIso)
                        ? ComputeMilestoneDateIso(currentGameIso, cfg.StopMode)
                        : "";
                    break;
                default:
                    cfg.TargetDate = "";
                    break;
            }

            cfg.InstantResultEnabled = ParseBool(dict, "instantResultEnabled", true);
            cfg.LineupStrategy = NormalizeChoice(
                dict.GetValueOrDefault("lineupStrategy"),
                "fix_unavailable",
                "keep", "fix_unavailable", "best_xi", "rotated_slight", "rotated_more", "rotated_full", "youngsters", "smart_opponent");
            cfg.MatchPlanIndex = ParseInt(dict, "matchPlanIndex", -1, -1, 100000);
            cfg.ApplyOppInstructions = ParseBool(dict, "applyOppInstructions", true);
            cfg.HandOverTeamTalk = ParseBool(dict, "handOverTeamTalk", true);
            cfg.AutoSkipPostMatch = ParseBool(dict, "autoSkipPostMatch", true);

            cfg.PressPolicy = NormalizeChoice(dict.GetValueOrDefault("pressPolicy"), "assistant", "assistant", "no_comment", "early_exit", "pause");
            cfg.SquadNumbersPolicy = NormalizeChoice(dict.GetValueOrDefault("squadNumbersPolicy"), "auto_number", "auto_number", "pause");
            cfg.RegistrationPolicy = NormalizeChoice(dict.GetValueOrDefault("registrationPolicy"), "auto_select", "auto_select", "pause");
            cfg.CupDrawPolicy = NormalizeChoice(dict.GetValueOrDefault("cupDrawPolicy"), "draw_all", "draw_all", "pause");
            cfg.AdvicePolicy = NormalizeChoice(dict.GetValueOrDefault("advicePolicy"), "acknowledge", "apply_all", "acknowledge", "ignore");
            cfg.TransferOfferPolicy = NormalizeChoice(dict.GetValueOrDefault("transferOfferPolicy"), "pause", "pause", "delay_week", "reject_all");
            cfg.ExpiringContractPolicy = NormalizeChoice(dict.GetValueOrDefault("expiringContractPolicy"), "ignore", "ignore", "dof_negotiate", "pause");
            cfg.CaptainPolicy = NormalizeChoice(dict.GetValueOrDefault("captainPolicy"), "quick_pick", "quick_pick", "pause");
            cfg.BonusPolicy = NormalizeChoice(dict.GetValueOrDefault("bonusPolicy"), "normal", "high", "normal", "low", "pause");
            cfg.InjuryTreatmentPolicy = NormalizeChoice(dict.GetValueOrDefault("injuryTreatmentPolicy"), "physio", "physio", "specialist", "injection", "pause");
            cfg.DismissForcedScreens = ParseBool(dict, "dismissForcedScreens", true);
            cfg.MarkInboxRead = ParseBool(dict, "markInboxRead", false);
            cfg.UnknownTaskFallback = NormalizeChoice(dict.GetValueOrDefault("unknownTaskFallback"), "pause", "pause", "holiday_1day");

            cfg.StopBeforeBigMatch = ParseBool(dict, "stopBeforeBigMatch", false);
            cfg.StopOnKeyInjury = ParseBool(dict, "stopOnKeyInjury", false);
            cfg.KeyPlayerMinCa = ParseInt(dict, "keyPlayerMinCa", 140, 80, 200);
            cfg.StopOnLosingStreak = ParseInt(dict, "stopOnLosingStreak", 0, 0, 10);
            cfg.StopOnTransferOffer = ParseBool(dict, "stopOnTransferOffer", false);
            cfg.StopOnYouthIntake = ParseBool(dict, "stopOnYouthIntake", false);
            cfg.StopOnPivotalMoment = ParseBool(dict, "stopOnPivotalMoment", false);

            cfg.BuffHealTeam = ParseBool(dict, "buffHealTeam", false);
            cfg.BuffMaxFitness = ParseBool(dict, "buffMaxFitness", false);
            cfg.BuffRemoveBans = ParseBool(dict, "buffRemoveBans", false);
            cfg.BuffMaxMorale = ParseBool(dict, "buffMaxMorale", false);
            cfg.BuffOnlyCongested = ParseBool(dict, "buffOnlyCongested", false);

            cfg.TurboDetailLevels = ParseBool(dict, "turboDetailLevels", false);
            cfg.AutoSaveBeforeStart = ParseBool(dict, "autoSaveBeforeStart", false);
            cfg.AutoSaveEveryMatches = ParseInt(dict, "autoSaveEveryMatches", 0, 0, 50);

            cfg.HolidayUseCurrentTactics = ParseBool(dict, "holidayUseCurrentTactics", true);
            cfg.HolidayUseTeamSelection = ParseBool(dict, "holidayUseTeamSelection", true);
            cfg.HolidayOnlySellListed = ParseBool(dict, "holidayOnlySellListed", false);
            cfg.HolidayTransferOffersType = ParseInt(dict, "holidayTransferOffersType", -1, -1, 10);
            cfg.HolidayApplyForJobs = ParseBool(dict, "holidayApplyForJobs", false);
            cfg.HolidayApplyForJobsOption = ParseInt(dict, "holidayApplyForJobsOption", 0, 0, 12);

            return cfg;
        }

        public static string MapFormCode(long rawVal)
        {
            if (rawVal == 3) return "W";
            if (rawVal == 1) return "D";
            if (rawVal == 0) return "L";
            return "";
        }

        public static int CountTrailingLosses(IReadOnlyList<string> formCodes)
        {
            if (formCodes == null || formCodes.Count == 0) return 0;
            int streak = 0;
            for (int i = formCodes.Count - 1; i >= 0; i--)
            {
                if (formCodes[i] == "L") streak++;
                else break;
            }
            return streak;
        }

        public static string ClassifyFlowState(
            string continueState,
            string buttonText,
            string taskTitle,
            bool hasImmediateTask,
            bool hasTeamSelectionTask,
            bool isProcessing,
            bool isDuringMatch,
            bool isOnHoliday,
            bool registrationWindowOpen,
            int playersNeedNumbers,
            bool canConfirmTeamSelection = false)
        {
            string st = (continueState ?? "").Trim();
            string textLower = ((buttonText ?? "") + " " + (taskTitle ?? "")).ToLowerInvariant();

            if (string.Equals(st, "NeedHumanManager", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "AddingHumanManager", StringComparison.OrdinalIgnoreCase))
                return "no_human_manager";

            if (string.Equals(st, "Disabled", StringComparison.OrdinalIgnoreCase))
                return "disabled";

            if (isOnHoliday || string.Equals(st, "OnHoliday", StringComparison.OrdinalIgnoreCase))
                return "holiday";
            if (isProcessing
                || string.Equals(st, "Processing", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Saving", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "NeedHumanManagerAndSaving", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Waiting", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "MatchLoading", StringComparison.OrdinalIgnoreCase))
                return "processing";

            if (string.Equals(st, "PressConference", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "TunnelInterview", StringComparison.OrdinalIgnoreCase))
                return "press_conference";

            if (string.Equals(st, "SquadNumbers", StringComparison.OrdinalIgnoreCase))
                return "squad_numbers";

            if (string.Equals(st, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                || ((hasTeamSelectionTask || canConfirmTeamSelection) && (string.Equals(st, "Tactics", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(st, "TeamNews", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(st, "NeedAction", StringComparison.OrdinalIgnoreCase))))
                return "submit_team";

            if (string.Equals(st, "TeamTalk", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "FullTimeTeamTalk", StringComparison.OrdinalIgnoreCase))
                return "team_talk";

            if (string.Equals(st, "PostMatchReaction", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "FullTimeMatchReport", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "LeaveMatch", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Results", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "LatestScores", StringComparison.OrdinalIgnoreCase))
                return "post_match";

            if (string.Equals(st, "PenaltyTakers", StringComparison.OrdinalIgnoreCase))
                return "penalty_takers";

            if (isDuringMatch
                || string.Equals(st, "Match", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "StepOntoThePitch", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "WarmUp", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "SecondHalf", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "ExtraTime", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Penalties", StringComparison.OrdinalIgnoreCase))
                return "live_match";

            if (TryGetForcedScreenEvent(st, out _)
                || string.Equals(st, "AttendMatch", StringComparison.OrdinalIgnoreCase))
                return "forced_screen";

            if (hasImmediateTask || string.Equals(st, "NeedAction", StringComparison.OrdinalIgnoreCase))
            {
                if (textLower.Contains("treat injury") || textLower.Contains("injury treatment")
                    || textLower.Contains("xử lý chấn thương") || textLower.Contains("điều trị chấn thương")
                    || (textLower.Contains("chấn thương") && (textLower.Contains("vật lý trị liệu") || textLower.Contains("tiêm thuốc") || textLower.Contains("chuyên gia") || textLower.Contains("căng cơ") || textLower.Contains("nghỉ")))
                    || (textLower.Contains("injur") && (textLower.Contains("physio") || textLower.Contains("specialist") || textLower.Contains("injection"))))
                    return "injury_treatment";
                if (textLower.Contains("press conference") || textLower.Contains("họp báo")
                    || textLower.Contains("tunnel interview") || textLower.Contains("phỏng vấn")
                    || textLower.Contains("cử trợ lý") || textLower.Contains("send assistant"))
                    return "press_conference";
                if (textLower.Contains("squad number") || textLower.Contains("shirt number") || textLower.Contains("số áo"))
                    return "squad_numbers";
                if (textLower.Contains("registration") || textLower.Contains("register") || textLower.Contains("đăng ký đội hình") || textLower.Contains("đăng ký cầu thủ"))
                    return "squad_registration";
                if (textLower.Contains("submit team") || textLower.Contains("team selection") || textLower.Contains("nộp đội hình") || textLower.Contains("chọn đội hình") || textLower.Contains("xác nhận đội hình"))
                    return "submit_team";
                if (textLower.Contains("cup draw") || textLower.Contains("group draw") || textLower.Contains("bốc thăm"))
                    return "cup_draw";
                if (textLower.Contains("youth intake") || textLower.Contains("youth candidate") || textLower.Contains("lò đào tạo") || textLower.Contains("ứng viên trẻ"))
                    return "youth_intake";
                if (textLower.Contains("transfer offer") || textLower.Contains("loan offer") || textLower.Contains("bid for")
                    || textLower.Contains("đề nghị chuyển nhượng") || textLower.Contains("đề nghị cho mượn")
                    || textLower.Contains("hỏi mua") || textLower.Contains("lời đề nghị"))
                    return "transfer_offer";
                if (textLower.Contains("contract expir") || textLower.Contains("hết hạn hợp đồng") || textLower.Contains("sắp hết hợp đồng"))
                    return "contract_expiring";
                if (textLower.Contains("captain") || textLower.Contains("đội trưởng"))
                    return "captain_selection";
                if (textLower.Contains("win bonus") || textLower.Contains("collective bonus") || textLower.Contains("tiền thưởng") || textLower.Contains("thưởng tập thể"))
                    return "win_bonus";
                if (textLower.Contains("advice") || textLower.Contains("cố vấn") || textLower.Contains("backroom"))
                    return "advice";
                if (playersNeedNumbers > 0 && (textLower.Contains("number") || textLower.Contains("áo")))
                    return "squad_numbers";
                if (registrationWindowOpen && (textLower.Contains("squad") || textLower.Contains("đăng ký")))
                    return "squad_registration";
                return "unknown_must_respond";
            }

            return "can_continue";
        }

        public static bool TryGetForcedScreenEvent(string continueState, out InteropEventIDs evId)
        {
            evId = InteropEventIDs.None;
            if (string.IsNullOrWhiteSpace(continueState)) return false;
            switch (continueState.Trim())
            {
                case "NewsAggregator": evId = InteropEventIDs.EventFmxRemoveNewsAggregatorForcedScreen; return true;
                case "CompetitionHub": evId = InteropEventIDs.EventFmxRemoveCompetitionHubForcedScreen; return true;
                case "TransferHub": evId = InteropEventIDs.EventFmxRemoveTransfersForcedScreen; return true;
                case "Training": evId = InteropEventIDs.EventFmxRemoveTrainingForcedScreen; return true;
                case "Fixtures": evId = InteropEventIDs.EventFmxRemoveFixturesForcedScreen; return true;
                case "AroundTheWorld": evId = InteropEventIDs.EventFmxRemoveAroundTheWorldForcedScreen; return true;
                case "ManagerVacancies": evId = InteropEventIDs.EventFmxRemoveManagerVacanciesForcedScreen; return true;
                case "NewsForYou": evId = InteropEventIDs.EventFmxRemoveNewsForYouForcedScreen; return true;
                case "CompetitionOverview": evId = InteropEventIDs.EventFmxRemoveCompetitionOverviewForcedScreen; return true;
                case "DataHub": evId = InteropEventIDs.EventFmxRemoveDataHubForcedScreen; return true;
                case "YouthSetup": evId = InteropEventIDs.EventFmxRemoveYouthSetupForcedScreen; return true;
                default: return false;
            }
        }

        public static string FormatForcedScreenLabel(string continueState)
        {
            switch ((continueState ?? "").Trim())
            {
                case "Fixtures": return "Lịch thi đấu Hôm nay";
                case "NewsAggregator": return "Tổng hợp Tin tức";
                case "CompetitionHub": return "Trung tâm Giải đấu";
                case "TransferHub": return "Trung tâm Chuyển nhượng";
                case "Training": return "Tập luyện";
                case "AroundTheWorld": return "Bóng đá Thế giới";
                case "ManagerVacancies": return "Ghế HLV trống";
                case "NewsForYou": return "Tin dành cho bạn";
                case "CompetitionOverview": return "Tổng quan Giải đấu";
                case "DataHub": return "Data Hub";
                case "YouthSetup": return "Đào tạo trẻ";
                case "AttendMatch": return "Dự khán Trận đấu";
                default: return string.IsNullOrWhiteSpace(continueState) ? "Thông báo" : continueState.Trim();
            }
        }

        public static bool IsBigMatch(string competitionName, string opponentName)
        {
            string comp = (competitionName ?? "").ToLowerInvariant();
            string opp = (opponentName ?? "").ToLowerInvariant();
            if (comp.Contains("champions league") || comp.Contains("uefa champions") || comp.Contains("cúp c1")
                || comp.Contains("final") || comp.Contains("chung kết")
                || comp.Contains("semi-final") || comp.Contains("bán kết")
                || comp.Contains("quarter-final") || comp.Contains("tứ kết")
                || comp.Contains("world cup") || comp.Contains("europa league")
                || comp.Contains("copa libertadores") || comp.Contains("super cup") || comp.Contains("siêu cúp"))
                return true;

            if (opp.Contains("real madrid") || opp.Contains("barcelona") || opp.Contains("bayern")
                || opp.Contains("man city") || opp.Contains("manchester city") || opp.Contains("man utd") || opp.Contains("manchester united")
                || opp.Contains("liverpool") || opp.Contains("arsenal") || opp.Contains("chelsea") || opp.Contains("tottenham")
                || opp.Contains("paris") || opp.Contains("psg") || opp.Contains("juventus") || opp.Contains("inter") || opp.Contains("ac milan")
                || opp.Contains("atletico") || opp.Contains("dortmund"))
                return true;

            return false;
        }

        public static InteropEventIDs[] ResolveLineupEvents(string strategy, bool isBigMatch)
        {
            string st = (strategy ?? "fix_unavailable").Trim().ToLowerInvariant();
            if (st == "smart_opponent")
                st = isBigMatch ? "best_xi" : "rotated_slight";

            switch (st)
            {
                case "keep":
                    return Array.Empty<InteropEventIDs>();
                case "fix_unavailable":
                    return new[] { InteropEventIDs.EventFmxClearUnavailable, InteropEventIDs.EventFmxQuickPickUnpickedOnly };
                case "best_xi":
                    // Verified in game_plugin.dll (0x67f7bc vs 0x67fc3e):
                    // EventFmxQuickPickBestXI uses flag 0x0102 (ignores injury/suspension!),
                    // whereas EventFmxQuickPickEntireTeam uses flag 0x0002 (Best Available XI respecting bans & injuries!).
                    return new[] { InteropEventIDs.EventFmxQuickPickEntireTeam };
                case "rotated_slight":
                    return new[] { InteropEventIDs.EventFmxQuickPickRotatedSlight };
                case "rotated_more":
                    return new[] { InteropEventIDs.EventFmxQuickPickRotatedMore };
                case "rotated_full":
                    return new[] { InteropEventIDs.EventFmxQuickPickRotatedFull };
                case "youngsters":
                    return new[] { InteropEventIDs.EventFmxQuickPickYoungsters };
                default:
                    return new[] { InteropEventIDs.EventFmxClearUnavailable, InteropEventIDs.EventFmxQuickPickUnpickedOnly };
            }
        }

        public static int ClampDetailLevel(int raw)
        {
            if (raw < 1) return 1;
            if (raw > 5) return 5;
            return raw;
        }

        public static bool TryMapHolidayReturnType(string raw, out int returnDateType)
        {
            returnDateType = 2; // ReturnNextMatch
            string s = (raw ?? "").Trim().ToLowerInvariant();
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int num) && num >= 0 && num <= 6)
            {
                returnDateType = num;
                return true;
            }
            switch (s)
            {
                case "next_week":
                case "returnnextweek": returnDateType = 0; return true;
                case "next_month":
                case "returnnextmonth": returnDateType = 1; return true;
                case "next_match":
                case "returnnextmatch": returnDateType = 2; return true;
                case "after_days":
                case "days":
                case "returnafterdays": returnDateType = 3; return true;
                case "on_date":
                case "date":
                case "returnondate": returnDateType = 4; return true;
                case "next_match_squad":
                case "next_match_selection":
                case "returnnextmatchsquadselection": returnDateType = 5; return true;
                case "indefinitely":
                case "indefinite": returnDateType = 6; return true;
                default: return false;
            }
        }

        public static bool IsGenericMustRespondText(string text)
        {
            string s = (text ?? "").Trim().ToLowerInvariant();
            return string.IsNullOrEmpty(s)
                || s == "must respond"
                || s == "cần phản hồi"
                || s == "needaction"
                || s == "need action";
        }

        public static bool IsContinueBlockedByActionableTask(
            string continueState,
            string classifiedKind,
            bool hasImmediateTask,
            bool hasTeamSelectionTask)
        {
            if (hasImmediateTask || hasTeamSelectionTask)
                return true;

            string st = (continueState ?? "").Trim();
            if (string.Equals(st, "NeedAction", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Tactics", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Registration", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "SquadRegistration", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "SquadNumbers", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "PressConference", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "TunnelInterview", StringComparison.OrdinalIgnoreCase))
                return true;

            string kind = (classifiedKind ?? "").Trim().ToLowerInvariant();
            switch (kind)
            {
                case "injury_treatment":
                case "press_conference":
                case "squad_numbers":
                case "squad_registration":
                case "submit_team":
                case "cup_draw":
                case "youth_intake":
                case "transfer_offer":
                case "contract_expiring":
                case "captain_selection":
                case "win_bonus":
                case "advice":
                case "unknown_must_respond":
                    return true;
                default:
                    return false;
            }
        }

        public static string ResolveBlockedWaitingKind(string continueState, string classifiedKind)
        {
            string kind = (classifiedKind ?? "").Trim().ToLowerInvariant();
            if (!string.IsNullOrEmpty(kind) && kind != "can_continue")
                return kind;

            string st = (continueState ?? "").Trim();
            if (string.Equals(st, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "Tactics", StringComparison.OrdinalIgnoreCase))
                return "submit_team";
            if (string.Equals(st, "Registration", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "SquadRegistration", StringComparison.OrdinalIgnoreCase))
                return "squad_registration";
            if (string.Equals(st, "SquadNumbers", StringComparison.OrdinalIgnoreCase))
                return "squad_numbers";
            if (string.Equals(st, "PressConference", StringComparison.OrdinalIgnoreCase)
                || string.Equals(st, "TunnelInterview", StringComparison.OrdinalIgnoreCase))
                return "press_conference";
            return "unknown_must_respond";
        }

        public static string PickBestWaitingTitle(string taskTitle, string continueBtn, string immBtn, string continueState)
        {
            if (!string.IsNullOrWhiteSpace(taskTitle)) return taskTitle.Trim();
            if (!IsGenericMustRespondText(continueBtn)) return continueBtn.Trim();
            if (!IsGenericMustRespondText(immBtn)) return immBtn.Trim();
            if (!string.IsNullOrWhiteSpace(continueBtn)) return continueBtn.Trim();
            if (!string.IsNullOrWhiteSpace(immBtn)) return immBtn.Trim();
            return string.IsNullOrWhiteSpace(continueState) ? "Mục cần phản hồi trong FM27" : continueState.Trim();
        }

        /// <summary>
        /// Determines whether FM27 truly has a blocking Immediate User Required Task right now.
        /// Proven live on FM27 (2026-11-27 Marcus Rashford injury): after EventFmxNewsResponseAction resolves a priority
        /// news item, FM27 keeps HasTask (9RiR)=True on the last card while setting IsValid (6wOB)=False,
        /// ContinueState="CanContinue", MustRespondGrouping=0, HumanPortalNextPriorityMessage=null, and Actions=[].
        /// </summary>
        public static bool ComputeEffectiveHasImmediateTask(
            bool rawHasTask,
            bool? taskIsValid,
            string continueState,
            int mustRespondGrouping,
            bool hasPriorityMessage,
            bool newsHasResponded,
            int responseButtonCount)
        {
            if (!rawHasTask) return false;
            if (taskIsValid.HasValue && !taskIsValid.Value) return false;

            string st = (continueState ?? "").Trim();
            bool isNeedAction = string.Equals(st, "NeedAction", StringComparison.OrdinalIgnoreCase);

            if (newsHasResponded && responseButtonCount <= 0 && !isNeedAction)
                return false;

            if (string.Equals(st, "CanContinue", StringComparison.OrdinalIgnoreCase)
                && mustRespondGrouping <= 0
                && !hasPriorityMessage
                && responseButtonCount <= 0)
                return false;

            return true;
        }

        /// <summary>
        /// Selects the best matching native FM27 Injury Treatment response button index according to policy
        /// ("physio" | "specialist" | "injection" | "pause"). Never selects an injection unless policy == "injection".
        /// </summary>
        public static int SelectInjuryTreatmentButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "physio", "physio", "specialist", "injection", "pause");
            if (pol == "pause" || buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int physioIdx = -1;
            int specialistIdx = -1;
            int injectionIdx = -1;
            int safeFallbackIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(t)) continue;

                bool isInj = t.Contains("tiêm") || t.Contains("inject") || t.Contains("giảm đau") || t.Contains("painkiller");
                bool isSpec = t.Contains("chuyên gia") || t.Contains("specialist") || t.Contains("chuyên khoa") || t.Contains("phẫu thuật") || t.Contains("surgery");
                bool isPhys = t.Contains("vật lý trị liệu") || t.Contains("physio") || t.Contains("bác sĩ clb") || t.Contains("bác sĩ câu lạc bộ")
                    || t.Contains("club doctor") || t.Contains("at club") || t.Contains("tại câu lạc bộ") || t.Contains("leave with") || t.Contains("rehab") || t.Contains("phục hồi");

                if (isInj && injectionIdx < 0) injectionIdx = i;
                if (isSpec && !isInj && specialistIdx < 0) specialistIdx = i;
                if (isPhys && !isInj && physioIdx < 0) physioIdx = i;
                if (!isInj && safeFallbackIdx < 0) safeFallbackIdx = i;
            }

            switch (pol)
            {
                case "specialist":
                    if (specialistIdx >= 0) return specialistIdx;
                    if (physioIdx >= 0) return physioIdx;
                    return safeFallbackIdx;
                case "injection":
                    if (injectionIdx >= 0) return injectionIdx;
                    if (physioIdx >= 0) return physioIdx;
                    if (specialistIdx >= 0) return specialistIdx;
                    return safeFallbackIdx;
                default: // physio
                    if (physioIdx >= 0) return physioIdx;
                    if (specialistIdx >= 0) return specialistIdx;
                    return safeFallbackIdx;
            }
        }

        /// <summary>
        /// Selects the matching native FM27 Priority News response button for Press Conference / Tunnel Interview invitations
        /// (e.g. "Cử trợ lý" / "Send Assistant" / "Từ chối" / "Decline"). Never clicks "Tham dự" / "Attend".
        /// </summary>
        public static int SelectPressConferenceButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "assistant", "assistant", "no_comment", "early_exit", "pause");
            if (pol == "pause" || buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int assistantIdx = -1;
            int declineIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(t)) continue;

                bool isAssistant = t.Contains("cử trợ lý") || t.Contains("gửi trợ lý") || t.Contains("trợ lý")
                    || t.Contains("send assistant") || t.Contains("assistant") || t.Contains("delegate")
                    || t.Contains("ủy quyền") || t.Contains("uỷ quyền") || t.Contains("hand over");
                bool isDecline = t.Contains("từ chối") || t.Contains("không tham dự") || t.Contains("bỏ qua")
                    || t.Contains("decline") || t.Contains("refuse") || t.Contains("skip")
                    || t.Contains("storm out") || t.Contains("rời sớm") || t.Contains("rời khỏi")
                    || t.Contains("no comment") || t.Contains("miễn bình luận");
                bool isAttend = (t.Contains("tham dự") && !t.Contains("không tham dự"))
                    || (t.Contains("attend") && !t.Contains("assistant"))
                    || t.Contains("take press") || t.Contains("tự trả lời");

                if (isAssistant && !isAttend && assistantIdx < 0) assistantIdx = i;
                if (isDecline && !isAttend && declineIdx < 0) declineIdx = i;
            }

            if (pol == "assistant")
            {
                if (assistantIdx >= 0) return assistantIdx;
                return declineIdx;
            }

            // no_comment / early_exit on an invitation news item: prefer decline/skip, fallback to assistant so it never enters the room
            if (declineIdx >= 0) return declineIdx;
            return assistantIdx;
        }

        /// <summary>
        /// Selects the matching Priority News response button for transfer / loan offers ("reject_all" | "delay_week").
        /// Strictly excludes any accept/agree button.
        /// </summary>
        public static int SelectTransferOfferButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "pause", "pause", "delay_week", "reject_all");
            if (pol == "pause" || buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int rejectIdx = -1;
            int delayIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(t)) continue;

                bool isAccept = t.Contains("chấp nhận") || t.Contains("accept") || t.Contains("đồng ý") || t.Contains("agree");
                if (isAccept) continue;

                bool isDelay = t.Contains("hoãn") || t.Contains("delay") || t.Contains("trì hoãn")
                    || t.Contains("1 tuần") || t.Contains("one week") || t.Contains("a week");
                bool isReject = t.Contains("từ chối") || t.Contains("reject") || t.Contains("hủy") || t.Contains("cancel") || t.Contains("walk away");

                if (isDelay && delayIdx < 0) delayIdx = i;
                if (isReject && rejectIdx < 0) rejectIdx = i;
            }

            return pol == "delay_week" ? delayIdx : rejectIdx;
        }

        /// <summary>
        /// Selects the matching Priority News response button for expiring contract reminders ("dof_negotiate" | "ignore").
        /// </summary>
        public static int SelectContractExpiringButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "ignore", "ignore", "dof_negotiate", "pause");
            if (pol == "pause" || buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int dofIdx = -1;
            int ignoreIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(t)) continue;

                bool isDof = t.Contains("giám đốc thể thao") || t.Contains("director of football")
                    || t.Contains("dof") || t.Contains("technical director") || t.Contains("giao việc") || t.Contains("delegate");
                bool isIgnore = t.Contains("bỏ qua") || t.Contains("ignore") || t.Contains("không làm gì")
                    || t.Contains("để sau") || t.Contains("dismiss") || t.Contains("xác nhận") || t.Contains("acknowledge");

                if (isDof && dofIdx < 0) dofIdx = i;
                if (isIgnore && ignoreIdx < 0) ignoreIdx = i;
            }

            return pol == "dof_negotiate" ? dofIdx : ignoreIdx;
        }

        /// <summary>
        /// Selects the matching Priority News response button for Backroom Advice items ("apply_all" | "acknowledge" | "ignore").
        /// </summary>
        public static int SelectAdviceButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "acknowledge", "apply_all", "acknowledge", "ignore");
            if (buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int applyIdx = -1;
            int ackIdx = -1;
            int ignoreIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(t)) continue;

                bool isApply = t.Contains("áp dụng tất cả") || t.Contains("áp dụng hết") || t.Contains("apply all")
                    || t.Contains("chấp nhận tất cả") || t.Contains("accept all");
                bool isIgnore = t.Contains("bỏ qua") || t.Contains("ignore") || t.Contains("từ chối") || t.Contains("dismiss");
                bool isAck = t.Contains("xác nhận") || t.Contains("acknowledge") || t.Contains("đã hiểu") || t.Contains("confirm");

                if (isApply && applyIdx < 0) applyIdx = i;
                if (isAck && ackIdx < 0) ackIdx = i;
                if (isIgnore && ignoreIdx < 0) ignoreIdx = i;
            }

            if (pol == "apply_all") return applyIdx >= 0 ? applyIdx : ackIdx;
            if (pol == "ignore") return ignoreIdx >= 0 ? ignoreIdx : ackIdx;
            return ackIdx >= 0 ? ackIdx : ignoreIdx;
        }

        /// <summary>
        /// Selects the matching Priority News response button for Captain / Vice-Captain selection ("quick_pick").
        /// </summary>
        public static int SelectCaptainButtonIndex(IReadOnlyList<string> buttonTexts, string policy)
        {
            string pol = NormalizeChoice(policy, "quick_pick", "quick_pick", "pause");
            if (pol == "pause" || buttonTexts == null || buttonTexts.Count == 0)
                return -1;

            int quickIdx = -1;
            int confirmIdx = -1;

            for (int i = 0; i < buttonTexts.Count; i++)
            {
                string t = (buttonTexts[i] ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrEmpty(t)) continue;

                bool isQuick = t.Contains("chọn nhanh") || t.Contains("quick pick") || t.Contains("trợ lý") || t.Contains("assistant") || t.Contains("tự động");
                bool isConfirm = t.Contains("xác nhận") || t.Contains("confirm");

                if (isQuick && quickIdx < 0) quickIdx = i;
                if (isConfirm && confirmIdx < 0) confirmIdx = i;
            }

            return quickIdx >= 0 ? quickIdx : confirmIdx;
        }

        public static string BuildConfigJson(AutoSimConfig c)
        {
            if (c == null) return "{}";
            var sb = new StringBuilder(512);
            sb.Append('{');
            sb.Append($"\"mode\":{MiniJson.Esc(c.Mode)},");
            sb.Append($"\"stopMode\":{MiniJson.Esc(c.StopMode)},");
            sb.Append($"\"targetDate\":{MiniJson.Esc(c.TargetDate)},");
            sb.Append($"\"targetDays\":{MiniJson.Num(c.TargetDays)},");
            sb.Append($"\"targetMatches\":{MiniJson.Num(c.TargetMatches)},");
            sb.Append($"\"instantResultEnabled\":{(c.InstantResultEnabled ? "true" : "false")},");
            sb.Append($"\"lineupStrategy\":{MiniJson.Esc(c.LineupStrategy)},");
            sb.Append($"\"matchPlanIndex\":{MiniJson.Num(c.MatchPlanIndex)},");
            sb.Append($"\"applyOppInstructions\":{(c.ApplyOppInstructions ? "true" : "false")},");
            sb.Append($"\"handOverTeamTalk\":{(c.HandOverTeamTalk ? "true" : "false")},");
            sb.Append($"\"autoSkipPostMatch\":{(c.AutoSkipPostMatch ? "true" : "false")},");
            sb.Append($"\"pressPolicy\":{MiniJson.Esc(c.PressPolicy)},");
            sb.Append($"\"squadNumbersPolicy\":{MiniJson.Esc(c.SquadNumbersPolicy)},");
            sb.Append($"\"registrationPolicy\":{MiniJson.Esc(c.RegistrationPolicy)},");
            sb.Append($"\"cupDrawPolicy\":{MiniJson.Esc(c.CupDrawPolicy)},");
            sb.Append($"\"advicePolicy\":{MiniJson.Esc(c.AdvicePolicy)},");
            sb.Append($"\"transferOfferPolicy\":{MiniJson.Esc(c.TransferOfferPolicy)},");
            sb.Append($"\"expiringContractPolicy\":{MiniJson.Esc(c.ExpiringContractPolicy)},");
            sb.Append($"\"captainPolicy\":{MiniJson.Esc(c.CaptainPolicy)},");
            sb.Append($"\"bonusPolicy\":{MiniJson.Esc(c.BonusPolicy)},");
            sb.Append($"\"injuryTreatmentPolicy\":{MiniJson.Esc(c.InjuryTreatmentPolicy)},");
            sb.Append($"\"dismissForcedScreens\":{(c.DismissForcedScreens ? "true" : "false")},");
            sb.Append($"\"markInboxRead\":{(c.MarkInboxRead ? "true" : "false")},");
            sb.Append($"\"unknownTaskFallback\":{MiniJson.Esc(c.UnknownTaskFallback)},");
            sb.Append($"\"stopBeforeBigMatch\":{(c.StopBeforeBigMatch ? "true" : "false")},");
            sb.Append($"\"stopOnKeyInjury\":{(c.StopOnKeyInjury ? "true" : "false")},");
            sb.Append($"\"keyPlayerMinCa\":{MiniJson.Num(c.KeyPlayerMinCa)},");
            sb.Append($"\"stopOnLosingStreak\":{MiniJson.Num(c.StopOnLosingStreak)},");
            sb.Append($"\"stopOnTransferOffer\":{(c.StopOnTransferOffer ? "true" : "false")},");
            sb.Append($"\"stopOnYouthIntake\":{(c.StopOnYouthIntake ? "true" : "false")},");
            sb.Append($"\"stopOnPivotalMoment\":{(c.StopOnPivotalMoment ? "true" : "false")},");
            sb.Append($"\"buffHealTeam\":{(c.BuffHealTeam ? "true" : "false")},");
            sb.Append($"\"buffMaxFitness\":{(c.BuffMaxFitness ? "true" : "false")},");
            sb.Append($"\"buffRemoveBans\":{(c.BuffRemoveBans ? "true" : "false")},");
            sb.Append($"\"buffMaxMorale\":{(c.BuffMaxMorale ? "true" : "false")},");
            sb.Append($"\"buffOnlyCongested\":{(c.BuffOnlyCongested ? "true" : "false")},");
            sb.Append($"\"turboDetailLevels\":{(c.TurboDetailLevels ? "true" : "false")},");
            sb.Append($"\"autoSaveBeforeStart\":{(c.AutoSaveBeforeStart ? "true" : "false")},");
            sb.Append($"\"autoSaveEveryMatches\":{MiniJson.Num(c.AutoSaveEveryMatches)},");
            sb.Append($"\"holidayUseCurrentTactics\":{(c.HolidayUseCurrentTactics ? "true" : "false")},");
            sb.Append($"\"holidayUseTeamSelection\":{(c.HolidayUseTeamSelection ? "true" : "false")},");
            sb.Append($"\"holidayOnlySellListed\":{(c.HolidayOnlySellListed ? "true" : "false")},");
            sb.Append($"\"holidayTransferOffersType\":{MiniJson.Num(c.HolidayTransferOffersType)},");
            sb.Append($"\"holidayApplyForJobs\":{(c.HolidayApplyForJobs ? "true" : "false")},");
            sb.Append($"\"holidayApplyForJobsOption\":{MiniJson.Num(c.HolidayApplyForJobsOption)}");
            sb.Append('}');
            return sb.ToString();
        }

        public static bool CanSaveGameNow(
            bool isSaving,
            bool isProcessing,
            bool isDuringMatch,
            bool? canSaveProp,
            out string reason)
        {
            reason = "";
            if (isSaving)
            {
                reason = "FM27 đang lưu game — vui lòng chờ hoàn tất.";
                return false;
            }
            if (isDuringMatch)
            {
                reason = "Không thể lưu game khi đang trong trận đấu.";
                return false;
            }
            if (isProcessing)
            {
                reason = "Không thể lưu khi FM27 đang xử lý chuyển ngày — hãy chờ xử lý xong.";
                return false;
            }
            if (canSaveProp.HasValue && !canSaveProp.Value)
            {
                reason = "FM27 hiện chưa cho phép lưu ở màn hình này.";
                return false;
            }
            return true;
        }

        public static void ParseQuitOptions(
            Dictionary<string, string> dict,
            out bool saveBeforeQuit,
            out bool toStartScreen)
        {
            saveBeforeQuit = ParseBool(dict, "saveBeforeQuit", false);
            string mode = (dict != null && dict.TryGetValue("mode", out var m) ? (m ?? "").Trim().ToLowerInvariant() : "exit");
            toStartScreen = mode == "start_screen" || mode == "main_menu" || mode == "start";
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== Auto-Sim Runtime State ====================
        private ContinueManagerModule _cachedContinueMgr;
        private int _autoPilotRunGen = 0;
        private bool _autoPilotRunning = false;
        private bool _autoPilotPaused = false;
        private bool _autoPilotStepInFlight = false;
        private long _autoPilotStepStartedMs = 0L;
        private long _autoPilotLastTickMs = 0L;
        private long _autoPilotStartTickMs = 0L;
        private int _autoPilotStartSaveGuid = 0;
        private int _autoPilotDisabledWaitCount = 0;
        private LiveSimSnapshot _lastSimSnapshot;
        private long _lastSimSnapshotMs = 0L;
        private InteropReference _lastMustRespondNewsRef;
        private List<NewsResponseButton> _lastMustRespondNewsButtons = new List<NewsResponseButton>();
        private string _autoPilotStatus = "idle"; // idle | running | paused | waiting_user | completed | stopped | error
        private string _autoPilotStopReason = "";
        private string _autoPilotStartDate = "";
        private string _autoPilotLastDate = "";
        private string _autoPilotLastMatchDate = "";
        private int _autoPilotDaysAdvanced = 0;
        private int _autoPilotMatchesSimulated = 0;
        private int _autoPilotTasksResolved = 0;
        private int _autoPilotMatchesSinceSave = 0;
        private bool _autoPilotPendingMatch = false;
        private string _autoPilotPendingMatchOpponent = "";
        private string _autoPilotPendingMatchComp = "";
        private int _autoPilotSubmitRetryCount = 0;
        private string _autoPilotSubmitRetrySig = "";
        private int _autoPilotStuckContinueCount = 0;
        private long _autoPilotSaveCooldownUntilMs = 0L;
        private volatile bool _manualSaveInFlight = false;
        private long _manualSaveInFlightUntilMs = 0L;
        private volatile bool _quitInFlight = false;
        private string _autoPilotWaitingKind = "";
        private string _autoPilotWaitingTitle = "";
        private string _autoPilotLastBlockedSignature = "";
        private int _autoPilotSameBlockCount = 0;
        private bool _autoPilotHolidayBypassActive = false;
        private bool _autoPilotStartedHoliday = false;
        private bool _autoPilotSawHolidayTrue = false;
        private bool _autoPilotTurboActive = false;
        private int _savedClubDetailLevel = -1;
        private int _savedIntlDetailLevel = -1;
        private AutoSimConfig _autoPilotConfig = new AutoSimConfig();
        private long _autoSimLogSeq = 0L;
        private readonly List<AutoSimLogEntry> _autoSimLogs = new List<AutoSimLogEntry>(AutoSimHelper.MaxLogEntries + 4);
        private readonly object _autoSimLogLock = new object();
        private readonly HashSet<long> _autoPilotKnownInjuredUids = new HashSet<long>();
        private readonly List<BindingScope> _autoSimActiveScopes = new List<BindingScope>(4);
        private readonly object _autoSimScopeLock = new object();

        // Cached static/slow dropdown metadata per saveGuid so /api/sim/state stays ultra-fast (<80ms)
        private int _simDropdownCacheSaveGuid = 0;
        private string _simMatchPlansJson = "[]";
        private string _simHolidayReturnOptsJson = "[]";
        private string _simHolidayJobOptsJson = "[]";

        private BindingScope RegisterAutoSimScope()
        {
            var s = new BindingScope();
            lock (_autoSimScopeLock) { _autoSimActiveScopes.Add(s); }
            return s;
        }

        private void DisposeAutoSimScope(BindingScope s)
        {
            if (s == null) return;
            lock (_autoSimScopeLock) { _autoSimActiveScopes.Remove(s); }
            try { s.Dispose(_bindings); } catch { }
        }

        private void DisposeAllAutoSimScopes()
        {
            List<BindingScope> copy;
            lock (_autoSimScopeLock)
            {
                copy = new List<BindingScope>(_autoSimActiveScopes);
                _autoSimActiveScopes.Clear();
            }
            for (int i = 0; i < copy.Count; i++)
            {
                try { copy[i]?.Dispose(_bindings); } catch { }
            }
        }

        private void AppendAutoSimLog(string kind, string title, string detail = "", string gameDateOverride = null)
        {
            long seq = Interlocked.Increment(ref _autoSimLogSeq);
            var entry = new AutoSimLogEntry
            {
                Seq = seq,
                Timestamp = System.DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                GameDate = !string.IsNullOrEmpty(gameDateOverride) ? gameDateOverride : (_cachedGameDateIso ?? ""),
                Kind = kind ?? "info",
                Title = title ?? "",
                Detail = detail ?? ""
            };
            lock (_autoSimLogLock)
            {
                _autoSimLogs.Add(entry);
                if (_autoSimLogs.Count > AutoSimHelper.MaxLogEntries)
                    _autoSimLogs.RemoveAt(0);
            }
            Plugin.WriteLog($"[AutoSim/{entry.Kind}] {entry.Title}" + (string.IsNullOrEmpty(entry.Detail) ? "" : " — " + entry.Detail));
        }

        private string BuildAutoSimLogsJson(int maxItems = 50)
        {
            List<AutoSimLogEntry> snap;
            lock (_autoSimLogLock)
            {
                int start = Math.Max(0, _autoSimLogs.Count - maxItems);
                snap = _autoSimLogs.GetRange(start, _autoSimLogs.Count - start);
            }
            var sb = new StringBuilder(128 + snap.Count * 110);
            sb.Append('[');
            for (int i = 0; i < snap.Count; i++)
            {
                if (i > 0) sb.Append(',');
                var e = snap[i];
                sb.Append('{');
                sb.Append($"\"seq\":{MiniJson.Num(e.Seq)},");
                sb.Append($"\"time\":{MiniJson.Esc(e.Timestamp)},");
                sb.Append($"\"gameDate\":{MiniJson.Esc(e.GameDate)},");
                sb.Append($"\"kind\":{MiniJson.Esc(e.Kind)},");
                sb.Append($"\"title\":{MiniJson.Esc(e.Title)},");
                sb.Append($"\"detail\":{MiniJson.Esc(e.Detail)}");
                sb.Append('}');
            }
            sb.Append(']');
            return sb.ToString();
        }

        /// <summary>Zero-bind compact fragment embedded into /api/status so App.tsx always stays synced across every tab.</summary>
        private string BuildAutoSimStatusFragmentJson()
        {
            bool canInstant = false;
            bool isSaving = _manualSaveInFlight && Environment.TickCount64 <= _manualSaveInFlightUntilMs;
            if (!isSaving && _manualSaveInFlight)
                _manualSaveInFlight = false;
            try
            {
                var cm = TryFindContinueManager();
                string st = ReadContinueFlowStateName(cm);
                if (string.Equals(st, "Saving", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(st, "NeedHumanManagerAndSaving", StringComparison.OrdinalIgnoreCase))
                {
                    isSaving = true;
                }
                bool onHol = string.Equals(st, "OnHoliday", StringComparison.OrdinalIgnoreCase)
                    || (_lastSimSnapshot != null && _lastSimSnapshot.IsOnHoliday);
                if (!onHol)
                {
                    if (string.Equals(st, "SubmitTeam", StringComparison.OrdinalIgnoreCase))
                        canInstant = true;
                    else if (_lastSimSnapshot != null
                        && (_lastSimSnapshot.ClassifiedKind == "submit_team"
                            || _lastSimSnapshot.HasTeamSelectionTask
                            || _lastSimSnapshot.CanConfirmTeamSelection))
                        canInstant = true;
                }
            }
            catch { }
            return $"{{\"running\":{(_autoPilotRunning ? "true" : "false")},\"paused\":{(_autoPilotPaused ? "true" : "false")},\"status\":{MiniJson.Esc(_autoPilotStatus)},\"stopReason\":{MiniJson.Esc(_autoPilotStopReason)},\"waitingKind\":{MiniJson.Esc(_autoPilotWaitingKind)},\"waitingTitle\":{MiniJson.Esc(_autoPilotWaitingTitle)},\"daysAdvanced\":{MiniJson.Num(_autoPilotDaysAdvanced)},\"matchesSimulated\":{MiniJson.Num(_autoPilotMatchesSimulated)},\"tasksResolved\":{MiniJson.Num(_autoPilotTasksResolved)},\"turboActive\":{(_autoPilotTurboActive ? "true" : "false")},\"canInstantResult\":{(canInstant ? "true" : "false")},\"isSaving\":{(isSaving ? "true" : "false")}}}";
        }

        private string BuildAutoPilotSnapshotJson()
        {
            var sb = new StringBuilder(640);
            sb.Append('{');
            sb.Append($"\"running\":{(_autoPilotRunning ? "true" : "false")},");
            sb.Append($"\"paused\":{(_autoPilotPaused ? "true" : "false")},");
            sb.Append($"\"status\":{MiniJson.Esc(_autoPilotStatus)},");
            sb.Append($"\"stopReason\":{MiniJson.Esc(_autoPilotStopReason)},");
            sb.Append($"\"startDate\":{MiniJson.Esc(_autoPilotStartDate)},");
            sb.Append($"\"lastDate\":{MiniJson.Esc(_autoPilotLastDate)},");
            sb.Append($"\"daysAdvanced\":{MiniJson.Num(_autoPilotDaysAdvanced)},");
            sb.Append($"\"matchesSimulated\":{MiniJson.Num(_autoPilotMatchesSimulated)},");
            sb.Append($"\"tasksResolved\":{MiniJson.Num(_autoPilotTasksResolved)},");
            sb.Append($"\"waitingKind\":{MiniJson.Esc(_autoPilotWaitingKind)},");
            sb.Append($"\"waitingTitle\":{MiniJson.Esc(_autoPilotWaitingTitle)},");
            sb.Append($"\"turboActive\":{(_autoPilotTurboActive ? "true" : "false")},");
            sb.Append($"\"holidayBypassActive\":{(_autoPilotHolidayBypassActive ? "true" : "false")},");
            sb.Append($"\"config\":{AutoSimHelper.BuildConfigJson(_autoPilotConfig)},");
            sb.Append($"\"logs\":{BuildAutoSimLogsJson(50)}");
            sb.Append('}');
            return sb.ToString();
        }

        private void ResetAutoSimOnSaveChange()
        {
            Interlocked.Increment(ref _autoPilotRunGen);
            DisposeAllAutoSimScopes();
            if (_autoPilotRunning || _autoPilotPaused)
            {
                _autoPilotRunning = false;
                _autoPilotPaused = false;
                _autoPilotStepInFlight = false;
                _autoPilotStatus = "stopped";
                _autoPilotStopReason = "Save game đã thay đổi hoặc quay về Main Menu.";
                _autoPilotTurboActive = false;
                _autoPilotHolidayBypassActive = false;
                _autoPilotStartedHoliday = false;
                _autoPilotSawHolidayTrue = false;
                _autoPilotPendingMatch = false;
            }
            _autoPilotKnownInjuredUids.Clear();
            _cachedContinueMgr = null;
            _simDropdownCacheSaveGuid = 0;
            _simMatchPlansJson = "[]";
            _simHolidayReturnOptsJson = "[]";
            _simHolidayJobOptsJson = "[]";
            _lastSimSnapshot = null;
            _lastSimSnapshotMs = 0L;
            _lastMustRespondNewsRef = null;
            _lastMustRespondNewsButtons = new List<NewsResponseButton>();
            _autoPilotDisabledWaitCount = 0;
            _autoPilotStepStartedMs = 0L;
        }

        private ContinueManagerModule TryFindContinueManager()
        {
            try
            {
                if (_cachedContinueMgr != null && _cachedContinueMgr.Pointer != IntPtr.Zero && _cachedContinueMgr.isActiveAndEnabled)
                    return _cachedContinueMgr;
            }
            catch { _cachedContinueMgr = null; }

            try
            {
                _cachedContinueMgr = UnityEngine.Object.FindObjectOfType<ContinueManagerModule>();
                return _cachedContinueMgr;
            }
            catch
            {
                _cachedContinueMgr = null;
                return null;
            }
        }

        /// <summary>Writes a scalar or DynamicReference property safely, falling back to 'ptvl' FourCC and matching existing numeric kind.</summary>
        private bool WriteDynamicScalarProp(
            Dictionary<string, Bindings.Key> keys,
            Dictionary<string, TypedValue> vals,
            string propName,
            TypedValue rawVal,
            long? numericFallback,
            Bindings.SetFlags writeFlags)
        {
            if (keys == null || !keys.TryGetValue(propName, out var propKey)) return false;
            uint pvId = GetCachedPropertyId("PropertyValue");
            if (pvId == 0) pvId = Cc("ptvl");

            var k = propKey;
            var curTv = vals?.GetValueOrDefault(propName);
            DynamicReference dyn = null;
            try { dyn = curTv?.Get()?.TryCast<DynamicReference>(); } catch { }

            if (dyn != null)
            {
                TypedValue innerVal = rawVal;
                if (numericFallback.HasValue && dyn.TryGetValue(pvId, out var existingInner))
                    innerVal = CreateFeeTypedValue(numericFallback.Value, existingInner);
                var upd = new DynamicReference(dyn);
                upd[pvId] = innerVal;
                _bindings.Set(ref k, TypedValue.Create(upd), writeFlags);
                return true;
            }
            else
            {
                TypedValue valToSet = numericFallback.HasValue ? CreateFeeTypedValue(numericFallback.Value, curTv) : rawVal;
                _bindings.Set(ref k, valToSet, writeFlags);
                return true;
            }
        }

        private static bool IsLiveTypedValue(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return false;
            try
            {
                var obj = tv.Get();
                if (obj == null) return false;
                string tn = "";
                try { tn = obj.GetIl2CppType()?.Name ?? ""; } catch { }
                if (tn == "NullReference") return false;
                return true;
            }
            catch { return false; }
        }

        private sealed class NewsResponseButton
        {
            public int Index;
            public string Title = "";
            public string SubTitle = "";
            public int ResponseId;
            public long ResponseValue;
            public int ActionId;
            public bool Checked;
            public TypedValue RawResponseIdTv;
            public TypedValue RawResponseValueTv;
        }

        private sealed class LiveSimSnapshot
        {
            public string GameDate = "";
            public string ContinueState = "";
            public string ContinueButtonText = "";
            public int MustRespondGrouping = 0;
            public bool IsProcessing = false;
            public bool IsWaiting = false;
            public bool IsDuringMatch = false;
            public bool IsViewingMatch = false;
            public bool IsOnHoliday = false;
            public bool IsProcessingInstantResult = false;
            public bool HasTeamSelectionTask = false;
            public bool HasImmediateTask = false;
            public string ImmediateTaskButtonText = "";
            public long ImmediateTaskNewsId = 0;
            public long ImmediateTaskNewsAction = 0;
            public string ImmediateTaskTitle = "";
            public string ImmediateTaskBody = "";
            public List<NewsResponseButton> ImmediateTaskButtons = new List<NewsResponseButton>();
            public bool HasPivotalMoment = false;
            public int UnreadMessages = 0;
            public int AgendaTaskCount = 0;
            public int PlayersNeedNumbers = 0;
            public bool RegistrationWindowOpen = false;
            public bool RegistrationCanConfirm = false;
            public bool RegistrationMeetsRule = true;
            public string RegistrationDeadline = "";
            public string RegistrationRuleText = "";
            public string NextOpponent = "";
            public string NextCompetition = "";
            public string NextMatchDaysText = "";
            public string NextMatchLocation = "";
            public int ClubDetailLevel = 2;
            public string ClubDetailLevelName = "";
            public int IntlDetailLevel = 2;
            public string IntlDetailLevelName = "";
            public string AutosaveText = "";
            public string ReturnHolidayDateText = "";
            public bool HolidayCanConfirm = false;
            public bool HolidayUseCurrentTactics = false;
            public bool HolidayUseTeamSelection = false;
            public bool HolidayOnlySellListed = false;
            public bool HolidayApplyForJobs = false;
            public int HolidayReturnDateType = 0;
            public int HolidayReturnDays = 1;
            public string HolidayEarliestDate = "";
            public string HolidayLatestDate = "";
            public bool CanConfirmTeamSelection = false;
            public bool IsTeamSelectionValid = false;
            public bool AllTacticPositionsFilled = false;
            public List<string> RecentForm = new List<string>(5);
            public string ClassifiedKind = "can_continue";
        }

        private static string ReadContinueFlowStateName(ContinueManagerModule cm)
        {
            if (cm == null) return "";
            try
            {
                // m_continueState is SI.Core.ValueWithChangeNotify<ContinueFlowState>, so read .Value!
                var box = cm.m_continueState;
                if (box == null) return "";
                return box.Value.ToString();
            }
            catch { return ""; }
        }

        private void CaptureLiveSimSnapshot(bool includeDropdowns, Action<LiveSimSnapshot, string> onDone, bool lightweightTick = false)
        {
            if (!EnsureSubsystems(out var subErr)) { onDone(null, subErr); return; }

            EnsureContextRefsThen(() =>
            {
                var snap = new LiveSimSnapshot();
                snap.GameDate = _cachedGameDateIso ?? "";

                // Seed static/cached UI fields from previous snapshot when running lightweight Auto-Pilot ticks
                // so /api/sim/state fast-path never loses Club/Intl DetailLevel or Holiday dates!
                var prevSnap = _lastSimSnapshot;
                if (lightweightTick && prevSnap != null)
                {
                    snap.ClubDetailLevel = prevSnap.ClubDetailLevel;
                    snap.ClubDetailLevelName = prevSnap.ClubDetailLevelName;
                    snap.IntlDetailLevel = prevSnap.IntlDetailLevel;
                    snap.IntlDetailLevelName = prevSnap.IntlDetailLevelName;
                    snap.AutosaveText = prevSnap.AutosaveText;
                    snap.HolidayEarliestDate = prevSnap.HolidayEarliestDate;
                    snap.HolidayLatestDate = prevSnap.HolidayLatestDate;
                    snap.HolidayCanConfirm = prevSnap.HolidayCanConfirm;
                    snap.HolidayReturnDateType = prevSnap.HolidayReturnDateType;
                    snap.HolidayReturnDays = prevSnap.HolidayReturnDays;
                    snap.HolidayUseCurrentTactics = prevSnap.HolidayUseCurrentTactics;
                    snap.HolidayUseTeamSelection = prevSnap.HolidayUseTeamSelection;
                    snap.HolidayOnlySellListed = prevSnap.HolidayOnlySellListed;
                    snap.HolidayApplyForJobs = prevSnap.HolidayApplyForJobs;
                    snap.RegistrationDeadline = prevSnap.RegistrationDeadline;
                    snap.RegistrationRuleText = prevSnap.RegistrationRuleText;
                    snap.RegistrationMeetsRule = prevSnap.RegistrationMeetsRule;
                    snap.NextOpponent = prevSnap.NextOpponent;
                    snap.NextCompetition = prevSnap.NextCompetition;
                    snap.NextMatchDaysText = prevSnap.NextMatchDaysText;
                    snap.NextMatchLocation = prevSnap.NextMatchLocation;
                }

                var cm = TryFindContinueManager();
                if (cm != null)
                {
                    try { snap.IsProcessing = cm.IsProcessing; } catch { }
                    try { snap.IsProcessingInstantResult = cm.m_isProcessingInstantResult; } catch { }
                    snap.ContinueState = ReadContinueFlowStateName(cm);
                    // Note: Do NOT read cm.m_messagesResponseRequiredMainString into snap.ContinueButtonText,
                    // because FM27 caches "Must Respond" / "Cần phản hồi" there even on normal/forced-screen states!
                    try
                    {
                        if (cm.m_mustRespondGrouping != null)
                            snap.MustRespondGrouping = cm.m_mustRespondGrouping.Value;
                    }
                    catch { }
                }

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null) { onDone(snap, "GameReference not available"); return; }

                Il2CppSystem.Object contRef = null;
                try { contRef = ContinueReference.Instance; } catch { }

                bool needDropdowns = !lightweightTick && (includeDropdowns || _simDropdownCacheSaveGuid != _saveGuid || _simDropdownCacheSaveGuid == 0);
                bool needMatchInfo = !lightweightTick
                    || string.Equals(snap.ContinueState, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(snap.ContinueState, "Tactics", StringComparison.OrdinalIgnoreCase)
                    || _autoPilotPendingMatch;

                int pending = 1; // game
                if (contRef != null) pending++;
                if (_cachedMgrRef != null) pending++;
                if (_cachedTeamRef != null && (needMatchInfo || !lightweightTick || _autoPilotConfig.StopOnLosingStreak > 0)) pending++;

                InteropReference holidayRef = null;
                InteropReference nextRegRef = null;
                InteropReference oppTeamRef = null;
                InteropReference compRef = null;
                InteropReference immNewsRef = null;
                InteropReference agendaNewsRef = null;
                InteropReference priorityNewsRef = null;
                InteropReference selectedNewsRef = null;
                bool rawImmHasTask = false;
                bool? immTaskIsValid = null;
                bool immNewsHasResponded = false;

                Action finishStage1 = () =>
                {
                    if (Interlocked.Decrement(ref pending) != 0) return;

                    snap.HasImmediateTask = AutoSimHelper.ComputeEffectiveHasImmediateTask(
                        rawImmHasTask,
                        immTaskIsValid,
                        snap.ContinueState,
                        snap.MustRespondGrouping,
                        priorityNewsRef != null,
                        false,
                        0);

                    bool needActionNow = snap.HasImmediateTask
                        || string.Equals(snap.ContinueState, "NeedAction", StringComparison.OrdinalIgnoreCase)
                        || snap.MustRespondGrouping > 0;
                    if (!needActionNow)
                    {
                        immNewsRef = null;
                        snap.ImmediateTaskNewsId = 0;
                        snap.ImmediateTaskTitle = "";
                        snap.ImmediateTaskBody = "";
                        _lastMustRespondNewsRef = null;
                        _lastMustRespondNewsButtons = null;
                    }
                    else if (immNewsRef == null)
                    {
                        immNewsRef = priorityNewsRef ?? agendaNewsRef ?? selectedNewsRef;
                    }

                    bool isMatchdayState = snap.HasTeamSelectionTask
                        || string.Equals(snap.ContinueState, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(snap.ContinueState, "Tactics", StringComparison.OrdinalIgnoreCase)
                        || string.Equals(snap.ContinueState, "TeamNews", StringComparison.OrdinalIgnoreCase);
                    bool needTactic = _cachedTeamRef != null && (isMatchdayState || (!lightweightTick && (includeDropdowns || needDropdowns || _simMatchPlansJson == "[]")));
                    int s2 = 0;
                    if (oppTeamRef != null && needMatchInfo) s2++;
                    if (compRef != null && needMatchInfo) s2++;
                    if (nextRegRef != null && !lightweightTick) s2++;
                    if (holidayRef != null && !lightweightTick) s2++;
                    if (immNewsRef != null) s2++;
                    if (needTactic) s2++;

                    Action finishStage2 = () =>
                    {
                        // Re-evaluate HasImmediateTask now that NewsHasResponded and SpeakTo.Actions button count are known
                        snap.HasImmediateTask = AutoSimHelper.ComputeEffectiveHasImmediateTask(
                            rawImmHasTask,
                            immTaskIsValid,
                            snap.ContinueState,
                            snap.MustRespondGrouping,
                            priorityNewsRef != null,
                            immNewsHasResponded,
                            snap.ImmediateTaskButtons.Count);
                        if (!snap.HasImmediateTask
                            && !string.Equals(snap.ContinueState, "NeedAction", StringComparison.OrdinalIgnoreCase)
                            && snap.MustRespondGrouping <= 0)
                        {
                            snap.ImmediateTaskTitle = "";
                            snap.ImmediateTaskBody = "";
                            snap.ImmediateTaskNewsId = 0;
                            snap.ImmediateTaskButtons.Clear();
                            _lastMustRespondNewsRef = null;
                            _lastMustRespondNewsButtons = null;
                        }

                        string combinedBtn = string.IsNullOrEmpty(snap.ContinueButtonText)
                            ? snap.ImmediateTaskButtonText
                            : (string.IsNullOrEmpty(snap.ImmediateTaskButtonText)
                                ? snap.ContinueButtonText
                                : (snap.ContinueButtonText + " " + snap.ImmediateTaskButtonText));
                        string combinedTitle = snap.ImmediateTaskTitle;
                        if (!string.IsNullOrEmpty(snap.ImmediateTaskBody) || snap.ImmediateTaskButtons.Count > 0)
                        {
                            var bsb = new StringBuilder(combinedTitle.Length + snap.ImmediateTaskBody.Length + 128);
                            bsb.Append(combinedTitle);
                            if (!string.IsNullOrEmpty(snap.ImmediateTaskBody))
                                bsb.Append(' ').Append(snap.ImmediateTaskBody);
                            for (int bi = 0; bi < snap.ImmediateTaskButtons.Count; bi++)
                            {
                                bsb.Append(' ').Append(snap.ImmediateTaskButtons[bi].Title);
                                if (!string.IsNullOrEmpty(snap.ImmediateTaskButtons[bi].SubTitle))
                                    bsb.Append(' ').Append(snap.ImmediateTaskButtons[bi].SubTitle);
                            }
                            combinedTitle = bsb.ToString();
                        }
                        snap.ClassifiedKind = AutoSimHelper.ClassifyFlowState(
                            snap.ContinueState,
                            combinedBtn,
                            combinedTitle,
                            snap.HasImmediateTask,
                            snap.HasTeamSelectionTask,
                            snap.IsProcessing || snap.IsWaiting || snap.IsProcessingInstantResult,
                            snap.IsDuringMatch,
                            snap.IsOnHoliday,
                            snap.RegistrationWindowOpen,
                            snap.PlayersNeedNumbers,
                            snap.CanConfirmTeamSelection);
                        _lastSimSnapshot = snap;
                        _lastSimSnapshotMs = Environment.TickCount64;
                        onDone(snap, null);
                    };

                    if (s2 == 0) { finishStage2(); return; }

                    Action doneOne = () =>
                    {
                        if (Interlocked.Decrement(ref s2) == 0) finishStage2();
                    };

                    if (oppTeamRef != null && needMatchInfo)
                    {
                        BindObjProps(oppTeamRef, new List<string> { "Name" }, 220, false, (ov, _) =>
                        {
                            try { snap.NextOpponent = MiniJson.CleanRichText(TvToStr(ov.GetValueOrDefault("Name"))); } catch { }
                            doneOne();
                        });
                    }
                    if (compRef != null && needMatchInfo)
                    {
                        BindObjProps(compRef, new List<string> { "Name" }, 220, false, (cv, _) =>
                        {
                            try { snap.NextCompetition = MiniJson.CleanRichText(TvToStr(cv.GetValueOrDefault("Name"))); } catch { }
                            doneOne();
                        });
                    }
                    if (immNewsRef != null)
                    {
                        var newsProps = new List<string>
                        {
                            "NewsTitleString", "NewsBodyString", "NewsHasResponded", "UniqueId", "CanRespond", "SpeakTo"
                        };
                        BindObjPropsWithContext(immNewsRef, newsProps, 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (nv, _) =>
                        {
                            InteropReference speakToRef = null;
                            bool shouldReadButtons = false;
                            try
                            {
                                snap.ImmediateTaskTitle = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("NewsTitleString")));
                                string rawBody = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("NewsBodyString")));
                                if (!string.IsNullOrEmpty(rawBody))
                                {
                                    rawBody = rawBody.Replace("\r\n", " ").Replace("\n", " ").Trim();
                                    snap.ImmediateTaskBody = rawBody.Length > 260 ? rawBody.Substring(0, 260).TrimEnd() + "..." : rawBody;
                                }
                                if (snap.ImmediateTaskNewsId == 0)
                                    snap.ImmediateTaskNewsId = TvToLong(nv.GetValueOrDefault("UniqueId")) ?? 0;

                                bool hasResponded = TvToBool(nv.GetValueOrDefault("NewsHasResponded"));
                                immNewsHasResponded = hasResponded;
                                bool canRespond = TvToBool(nv.GetValueOrDefault("CanRespond"));
                                speakToRef = AsLiveRef(nv.GetValueOrDefault("SpeakTo"));
                                shouldReadButtons = speakToRef != null && (needActionNow || canRespond || !hasResponded);
                            }
                            catch { }

                            if (!shouldReadButtons)
                            {
                                doneOne();
                                return;
                            }

                            BindObjPropsWithContext(speakToRef, new List<string> { "Actions", "HasActions" }, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (sv, __) =>
                            {
                                try
                                {
                                    var btns = ExtractNewsResponseButtonsFromSpeakTo(sv.GetValueOrDefault("Actions"));
                                    if (btns.Count > 0)
                                    {
                                        snap.ImmediateTaskButtons = btns;
                                        _lastMustRespondNewsRef = immNewsRef;
                                        _lastMustRespondNewsButtons = btns;
                                    }
                                }
                                catch { }
                                doneOne();
                            });
                        });
                    }
                    if (nextRegRef != null && !lightweightTick)
                    {
                        var rProps = new List<string> { "IsWindowOpen", "DeadlineDate", "CurrentlyMeetsRule", "CanConfirmChanges", "RuleWarningStrings" };
                        BindObjPropsWithContext(nextRegRef, rProps, 250, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (rv, _) =>
                        {
                            try
                            {
                                snap.RegistrationWindowOpen = TvToBool(rv.GetValueOrDefault("IsWindowOpen"));
                                snap.RegistrationCanConfirm = TvToBool(rv.GetValueOrDefault("CanConfirmChanges"));
                                snap.RegistrationMeetsRule = TvToBool(rv.GetValueOrDefault("CurrentlyMeetsRule"));
                                snap.RegistrationRuleText = MiniJson.CleanRichText(TvToStr(rv.GetValueOrDefault("RuleWarningStrings")));
                                string dl = FormatDateOrStr(rv.GetValueOrDefault("DeadlineDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(dl, out string dlIso)) snap.RegistrationDeadline = dlIso;
                                else snap.RegistrationDeadline = dl;
                            }
                            catch { }
                            doneOne();
                        });
                    }
                    if (holidayRef != null && !lightweightTick)
                    {
                        var hProps = new List<string>
                        {
                            "CanConfirm", "ReturnDateType", "ReturnNumberDays", "UseCurrentTactics", "UseTeamSelection",
                            "OnlySellTransferListedPlayers", "ApplyForJobs", "EarliestReturnDate", "LatestReturnDate"
                        };
                        if (needDropdowns)
                        {
                            hProps.Add("ReturnDateDropdown");
                            hProps.Add("ApplyForJobsDropdown");
                        }
                        BindObjProps(holidayRef, hProps, 280, false, (hv, _) =>
                        {
                            try
                            {
                                snap.HolidayCanConfirm = TvToBool(hv.GetValueOrDefault("CanConfirm"));
                                snap.HolidayReturnDateType = (int)(TvToLong(hv.GetValueOrDefault("ReturnDateType")) ?? 0);
                                snap.HolidayReturnDays = (int)(TvToLong(hv.GetValueOrDefault("ReturnNumberDays")) ?? 1);
                                snap.HolidayUseCurrentTactics = TvToBool(hv.GetValueOrDefault("UseCurrentTactics"));
                                snap.HolidayUseTeamSelection = TvToBool(hv.GetValueOrDefault("UseTeamSelection"));
                                snap.HolidayOnlySellListed = TvToBool(hv.GetValueOrDefault("OnlySellTransferListedPlayers"));
                                snap.HolidayApplyForJobs = TvToBool(hv.GetValueOrDefault("ApplyForJobs"));
                                string ed = FormatDateOrStr(hv.GetValueOrDefault("EarliestReturnDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(ed, out string edIso)) snap.HolidayEarliestDate = edIso;
                                string ld = FormatDateOrStr(hv.GetValueOrDefault("LatestReturnDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(ld, out string ldIso)) snap.HolidayLatestDate = ldIso;

                                if (needDropdowns)
                                {
                                    _simHolidayReturnOptsJson = SerializeDropdownOptionsList(hv.GetValueOrDefault("ReturnDateDropdown"));
                                    _simHolidayJobOptsJson = SerializeDropdownOptionsList(hv.GetValueOrDefault("ApplyForJobsDropdown"));
                                    _simDropdownCacheSaveGuid = _saveGuid;
                                }
                            }
                            catch { }
                            doneOne();
                        });
                    }
                    if (needTactic)
                    {
                        ResolveMatchDayTeamTactic(tacticObj =>
                        {
                            if (tacticObj == null) { doneOne(); return; }
                            var tProps = new List<string>
                            {
                                "CanConfirmTeamSelection", "IsTeamSelectionValid", "AllTacticPositionsFilled", "MatchPlanPresetDropDownValues"
                            };
                            BindObjPropsWithContext(tacticObj, tProps, 300, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tv, _) =>
                            {
                                try
                                {
                                    snap.CanConfirmTeamSelection = TvToBool(tv.GetValueOrDefault("CanConfirmTeamSelection"));
                                    snap.IsTeamSelectionValid = TvToBool(tv.GetValueOrDefault("IsTeamSelectionValid"));
                                    snap.AllTacticPositionsFilled = TvToBool(tv.GetValueOrDefault("AllTacticPositionsFilled"));
                                    string mpJson = SerializeDropdownOptionsList(tv.GetValueOrDefault("MatchPlanPresetDropDownValues"));
                                    if (mpJson != "[]") _simMatchPlansJson = mpJson;
                                }
                                catch { }
                                doneOne();
                            });
                        });
                    }
                };

                // 1) GameReference properties (lightweight tick skips static DetailLevels & AutosaveText!)
                var gameProps = lightweightTick
                    ? new List<string>
                    {
                        "CurrentGameDate", "GameProcessing", "GameSaving", "GameWaiting", "IsDuringMatch",
                        "HasTeamSelectionRequiredTask", "ImmediateUserRequiredTask"
                    }
                    : new List<string>
                    {
                        "CurrentGameDate", "GameProcessing", "GameSaving", "GameWaiting", "IsDuringMatch", "IsViewingMatch",
                        "HasTeamSelectionRequiredTask", "ImmediateUserRequiredTask",
                        "DetailLevelClub", "DetailLevelInternational", "AutosaveModeAndIntervalString"
                    };
                BindObjProps(gameRef, gameProps, 260, false, (gv, _) =>
                {
                    try
                    {
                        string gdStr = FormatDateOrStr(gv.GetValueOrDefault("CurrentGameDate"));
                        if (GameDateFormatHelper.TryParseToIsoDate(gdStr, out string gdIso))
                        {
                            snap.GameDate = gdIso;
                            SetCachedGameDateIso(gdIso);
                        }
                        snap.IsProcessing = snap.IsProcessing
                            || TvToBool(gv.GetValueOrDefault("GameProcessing"))
                            || TvToBool(gv.GetValueOrDefault("GameSaving"));
                        snap.IsWaiting = TvToBool(gv.GetValueOrDefault("GameWaiting"));
                        snap.IsDuringMatch = TvToBool(gv.GetValueOrDefault("IsDuringMatch"));
                        if (!lightweightTick)
                        {
                            snap.IsViewingMatch = TvToBool(gv.GetValueOrDefault("IsViewingMatch"));
                            snap.AutosaveText = MiniJson.CleanRichText(TvToStr(gv.GetValueOrDefault("AutosaveModeAndIntervalString")));
                            ExtractDetailLevelDyn(gv.GetValueOrDefault("DetailLevelClub"), out snap.ClubDetailLevel, out snap.ClubDetailLevelName);
                            ExtractDetailLevelDyn(gv.GetValueOrDefault("DetailLevelInternational"), out snap.IntlDetailLevel, out snap.IntlDetailLevelName);
                        }
                        snap.HasTeamSelectionTask = TvToBool(gv.GetValueOrDefault("HasTeamSelectionRequiredTask"));

                        var immDyn = gv.GetValueOrDefault("ImmediateUserRequiredTask")?.Get()?.TryCast<DynamicReference>();
                        if (immDyn != null)
                        {
                            rawImmHasTask = TvToBool(ReadDynamicProp(immDyn, "HasTask", Cc("9RiR")));
                            var isValidTv = ReadDynamicProp(immDyn, "IsValid", Cc("6wOB"));
                            if (isValidTv != null && !isValidTv.IsNull)
                                immTaskIsValid = TvToBool(isValidTv);
                            snap.HasImmediateTask = rawImmHasTask && (!immTaskIsValid.HasValue || immTaskIsValid.Value);
                            snap.ImmediateTaskButtonText = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(immDyn, "ContinueButtonMainString", Cc("5yYr"))));
                            long? immGrp = TvToLong(ReadDynamicProp(immDyn, "ContinueButtonMustRespondGrouping", Cc("6Lep")));
                            if (immGrp.HasValue && immGrp.Value > 0 && snap.MustRespondGrouping == 0)
                                snap.MustRespondGrouping = (int)immGrp.Value;
                            snap.ImmediateTaskNewsId = TvToLong(ReadDynamicProp(immDyn, "NewsItemId", Cc("LiNI"))) ?? 0;
                            snap.ImmediateTaskNewsAction = TvToLong(ReadDynamicProp(immDyn, "NewsAction", Cc("7uRG"))) ?? 0;
                            var uiRec = AsLiveRef(ReadDynamicProp(immDyn, "UIRecordID", Cc("110 ")));
                            if (uiRec != null && snap.HasImmediateTask)
                            {
                                string tn = "";
                                try { tn = uiRec.GetIl2CppType()?.Name ?? ""; } catch { }
                                if (tn.IndexOf("NewsItem", StringComparison.OrdinalIgnoreCase) >= 0)
                                    immNewsRef = uiRec;
                            }
                        }
                    }
                    catch { }
                    finishStage1();
                });

                // 2) ContinueReference properties
                if (contRef != null)
                {
                    BindObjProps(contRef, new List<string> { "State", "ContinueButtonMainString", "ContinueButtonMustRespondGrouping" }, 220, false, (cv, _) =>
                    {
                        try
                        {
                            string cs = TvToStr(cv.GetValueOrDefault("State"));
                            if (!string.IsNullOrEmpty(cs)) snap.ContinueState = cs;
                            string bt = MiniJson.CleanRichText(TvToStr(cv.GetValueOrDefault("ContinueButtonMainString")));
                            if (!string.IsNullOrEmpty(bt)) snap.ContinueButtonText = bt;
                            long? grp = TvToLong(cv.GetValueOrDefault("ContinueButtonMustRespondGrouping"));
                            if (grp.HasValue) snap.MustRespondGrouping = (int)grp.Value;
                        }
                        catch { }
                        finishStage1();
                    });
                }

                // 3) Manager properties (lightweight tick skips Holiday & Agenda counts unless needed)
                if (_cachedMgrRef != null)
                {
                    bool mgrNeedNews = !lightweightTick
                        || string.Equals(snap.ContinueState, "NeedAction", StringComparison.OrdinalIgnoreCase)
                        || snap.MustRespondGrouping > 0;
                    var mProps = lightweightTick
                        ? (mgrNeedNews
                            ? new List<string>
                            {
                                "IsOnHoliday", "NumberUnreadMessages", "HumanCurrentPivotalMoment",
                                "HumanPortalNextPriorityMessage", "HumanPortalCurrentMessageToOpen", "HumanPortalLastSelectedMessageReference"
                            }
                            : new List<string>
                            {
                                "IsOnHoliday", "NumberUnreadMessages", "HumanCurrentPivotalMoment",
                                "HumanPortalNextPriorityMessage"
                            })
                        : new List<string>
                        {
                            "IsOnHoliday", "ReturnFromHolidayDateText", "NumberUnreadMessages",
                            "HumanPortalAgendaTaskCount", "HumanCurrentPivotalMoment", "GoOnHoliday",
                            "HumanPortalNextPriorityMessage", "HumanPortalCurrentMessageToOpen", "HumanPortalLastSelectedMessageReference"
                        };
                    BindObjPropsWithContext(_cachedMgrRef, mProps, 240, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (mv, _) =>
                    {
                        try
                        {
                            snap.IsOnHoliday = TvToBool(mv.GetValueOrDefault("IsOnHoliday"));
                            snap.UnreadMessages = (int)(TvToLong(mv.GetValueOrDefault("NumberUnreadMessages")) ?? 0);
                            snap.HasPivotalMoment = IsLiveTypedValue(mv.GetValueOrDefault("HumanCurrentPivotalMoment"));
                            priorityNewsRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalNextPriorityMessage"));
                            agendaNewsRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalCurrentMessageToOpen"));
                            selectedNewsRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalLastSelectedMessageReference"));
                            if (!lightweightTick)
                            {
                                snap.ReturnHolidayDateText = MiniJson.CleanRichText(TvToStr(mv.GetValueOrDefault("ReturnFromHolidayDateText")));
                                snap.AgendaTaskCount = (int)(TvToLong(mv.GetValueOrDefault("HumanPortalAgendaTaskCount")) ?? 0);
                                holidayRef = AsLiveRef(mv.GetValueOrDefault("GoOnHoliday"));
                            }
                        }
                        catch { }
                        finishStage1();
                    });
                }

                // 4) Team properties (skipped on normal non-matchday lightweight ticks to eliminate bind churn!)
                if (_cachedTeamRef != null && (needMatchInfo || !lightweightTick || _autoPilotConfig.StopOnLosingStreak > 0))
                {
                    var tProps = lightweightTick
                        ? new List<string> { "NextMatchOpponent", "NextMatchCompetition", "RecentFormValuesAllComps" }
                        : new List<string>
                        {
                            "NextMatchOpponent", "NextMatchCompetition", "NextMatchDaysText",
                            "NextMatchLocationString", "PlayersThatNeedSquadNumbers", "NextSquadRegistration",
                            "RecentFormValuesAllComps"
                        };
                    BindObjPropsWithContext(_cachedTeamRef, tProps, 240, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tv, _) =>
                    {
                        try
                        {
                            oppTeamRef = AsLiveRef(tv.GetValueOrDefault("NextMatchOpponent"));
                            compRef = AsLiveRef(tv.GetValueOrDefault("NextMatchCompetition"));
                            if (!lightweightTick)
                            {
                                snap.NextMatchDaysText = MiniJson.CleanRichText(TvToStr(tv.GetValueOrDefault("NextMatchDaysText")));
                                snap.NextMatchLocation = MiniJson.CleanRichText(TvToStr(tv.GetValueOrDefault("NextMatchLocationString")));
                                var needList = TryGetTypedList(tv.GetValueOrDefault("PlayersThatNeedSquadNumbers"));
                                snap.PlayersNeedNumbers = needList != null ? needList.Count : 0;
                                nextRegRef = AsLiveRef(tv.GetValueOrDefault("NextSquadRegistration"));
                            }

                            var formList = TryGetTypedList(tv.GetValueOrDefault("RecentFormValuesAllComps"));
                            if (formList != null && formList.Count > 0)
                            {
                                for (int fi = 0; fi < formList.Count && fi < 8; fi++)
                                {
                                    long? fv = TvToLong(formList[fi]);
                                    if (fv.HasValue)
                                    {
                                        string fc = AutoSimHelper.MapFormCode(fv.Value);
                                        if (!string.IsNullOrEmpty(fc))
                                            snap.RecentForm.Add(fc);
                                    }
                                }
                            }
                        }
                        catch { }
                        finishStage1();
                    });
                }
            });
        }

        private void ExtractDetailLevelDyn(TypedValue tv, out int level, out string label)
        {
            level = 2;
            label = "Mặc định";
            try
            {
                var dyn = tv?.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    long? v = TvToLong(ReadDynamicProp(dyn, "PropertyValue", Cc("ptvl")));
                    if (v.HasValue && v.Value >= 1 && v.Value <= 5) level = (int)v.Value;
                    string s = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "DisplayValue", Cc("qvJ6"))));
                    if (!string.IsNullOrEmpty(s)) label = s;
                }
                else
                {
                    long? v = TvToLong(tv);
                    if (v.HasValue && v.Value >= 1 && v.Value <= 5) level = (int)v.Value;
                }
            }
            catch { }
        }

        private string SerializeDropdownOptionsList(TypedValue tv)
        {
            var list = TryGetTypedList(tv);
            if (list == null || list.Count == 0) return "[]";
            var sb = new StringBuilder(128 + list.Count * 48);
            sb.Append('[');
            int emitted = 0;
            for (int i = 0; i < list.Count && i < 24; i++)
            {
                var itemTv = list[i];
                if (itemTv == null || itemTv.IsNull) continue;
                string label = "";
                long val = i;
                var dyn = itemTv.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    var unwrapped = UnwrapActionRow(dyn) ?? dyn;
                    label = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(unwrapped, "DisplayValue", Cc("qvJ6"))));
                    if (string.IsNullOrEmpty(label))
                        label = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(unwrapped, "Name", Cc("name"))));
                    if (string.IsNullOrEmpty(label))
                        label = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(unwrapped, "Text", Cc("text"))));
                    if (string.IsNullOrEmpty(label))
                        label = MiniJson.CleanRichText(TvToStr(itemTv));
                    long? pv = TvToLong(ReadDynamicProp(unwrapped, "PropertyValue", Cc("ptvl")));
                    if (pv.HasValue) val = pv.Value;
                }
                else
                {
                    label = MiniJson.CleanRichText(TvToStr(itemTv));
                }
                if (emitted > 0) sb.Append(',');
                sb.Append($"{{\"index\":{MiniJson.Num(i)},\"value\":{MiniJson.Num(val)},\"label\":{MiniJson.Esc(label)}}}");
                emitted++;
            }
            sb.Append(']');
            return sb.ToString();
        }

        /// <summary>
        /// Extracts live FM27 Inbox Must-Respond buttons from NewsItemReference.SpeakTo.Actions.
        /// Verified live on FM27: SpeakTo.Actions contains NB2n (ActionsForButtonsList), 4w2N (ActionsForDropdown),
        /// Tfzn (PrimaryNpcWithActions.acti.BuQo/Wqt6) and ' J1j' (NpcActionsList[i].acti.BuQo/Wqt6),
        /// where each button item (optionally wrapped in RowD) has:
        ///   9hWl = ActionTitle, Io0D = ActionSubTitle, 0xDm = IsEnabled, even = 27 (EventFmxNewsResponseAction),
        ///   zcpV = ActionResponseId, sf3p = ActionResponseValue, BuQp = ActionID, Rckt/tick = state.
        /// </summary>
        private List<NewsResponseButton> ExtractNewsResponseButtonsFromSpeakTo(TypedValue actionsTv)
        {
            var result = new List<NewsResponseButton>();
            var actDyn = actionsTv?.Get()?.TryCast<DynamicReference>();
            if (actDyn == null) return result;

            uint ccButtons = Cc("NB2n");
            uint ccDropdown = Cc("4w2N");
            uint ccPrimary = Cc("Tfzn");
            uint ccNpcList = Cc(" J1j");
            uint ccActi = Cc("acti");
            uint ccReq = Cc("BuQo");
            uint ccAll = Cc("Wqt6");
            uint ccTitle = Cc("9hWl");
            uint ccSub = Cc("Io0D");
            uint ccEnabled = Cc("0xDm");
            uint ccEven = Cc("even");
            uint ccRespId = Cc("zcpV");
            uint ccRespVal = Cc("sf3p");
            uint ccActId = Cc("BuQp");
            uint ccHint = Cc("hint");
            uint ccTick = Cc("tick");

            var seen = new HashSet<string>(StringComparer.Ordinal);

            Action<TypedValue> collectFromListTv = (listTv) =>
            {
                var list = TryGetTypedList(listTv);
                if (list == null || list.Count == 0) return;
                for (int i = 0; i < list.Count && result.Count < 12; i++)
                {
                    var itemTv = list[i];
                    if (itemTv == null || itemTv.IsNull) continue;
                    var dyn = itemTv.Get()?.TryCast<DynamicReference>();
                    if (dyn == null) continue;
                    var u = UnwrapActionRow(dyn) ?? dyn;

                    // Skip disabled options (0xDm == false)
                    var enTv = ReadDynamicProp(u, "0xDm", ccEnabled);
                    if (enTv != null && !enTv.IsNull && !TvToBool(enTv))
                        continue;

                    long? evId = TvToLong(ReadDynamicProp(u, "even", ccEven));
                    if (evId.HasValue && evId.Value != 0 && evId.Value != (long)InteropEventIDs.EventFmxNewsResponseAction)
                        continue;

                    var respIdTv = ReadDynamicProp(u, "ActionResponseId", ccRespId);
                    var respValTv = ReadDynamicProp(u, "ActionResponseValue", ccRespVal);
                    if (respIdTv == null || respIdTv.IsNull || respValTv == null || respValTv.IsNull)
                        continue;

                    long? rId = TvToLong(respIdTv);
                    long? rVal = TvToLong(respValTv);
                    if (!rId.HasValue || !rVal.HasValue) continue;

                    string title = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(u, "ActionTitle", ccTitle)));
                    if (string.IsNullOrEmpty(title))
                        title = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(u, "ActionString", Cc("3xrB"))));
                    if (string.IsNullOrEmpty(title))
                        title = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(u, "DisplayValue", Cc("qvJ6"))));
                    if (string.IsNullOrEmpty(title)) continue;

                    string dedupKey = $"{rId.Value}:{rVal.Value}";
                    if (!seen.Add(dedupKey)) continue;

                    string sub = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(u, "ActionSubTitle", ccSub)));
                    if (string.IsNullOrEmpty(sub))
                        sub = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(u, "hint", ccHint)));

                    result.Add(new NewsResponseButton
                    {
                        Index = result.Count,
                        Title = title,
                        SubTitle = sub,
                        ResponseId = (int)rId.Value,
                        ResponseValue = rVal.Value,
                        ActionId = (int)(TvToLong(ReadDynamicProp(u, "ActionID", ccActId)) ?? 0),
                        Checked = TvToBool(ReadDynamicProp(u, "tick", ccTick)),
                        RawResponseIdTv = respIdTv,
                        RawResponseValueTv = respValTv,
                    });
                }
            };

            // 1) Primary bottom-bar inline buttons (NB2n = ActionsForButtonsList)
            collectFromListTv(ReadDynamicProp(actDyn, "ActionsForButtonsList", ccButtons));
            // 2) Dropdown actions (4w2N = ActionsForDropdown)
            if (result.Count == 0)
                collectFromListTv(ReadDynamicProp(actDyn, "ActionsForDropdown", ccDropdown));
            // 3) PrimaryNpcWithActions.acti.RequiredActions / AllActions
            if (result.Count == 0)
            {
                var primDyn = ReadDynamicProp(actDyn, "PrimaryNpcWithActions", ccPrimary)?.Get()?.TryCast<DynamicReference>();
                var innerAct = primDyn != null ? ReadDynamicProp(primDyn, "Actions", ccActi)?.Get()?.TryCast<DynamicReference>() : null;
                if (innerAct != null)
                {
                    collectFromListTv(ReadDynamicProp(innerAct, "RequiredActions", ccReq));
                    if (result.Count == 0)
                        collectFromListTv(ReadDynamicProp(innerAct, "AllActions", ccAll));
                }
            }
            // 4) NpcActionsList[i].acti.RequiredActions / AllActions
            if (result.Count == 0)
            {
                var npcList = TryGetTypedList(ReadDynamicProp(actDyn, "NpcActionsList", ccNpcList));
                if (npcList != null)
                {
                    for (int ni = 0; ni < npcList.Count && result.Count == 0; ni++)
                    {
                        var npcDyn = npcList[ni]?.Get()?.TryCast<DynamicReference>();
                        var innerAct = npcDyn != null ? ReadDynamicProp(npcDyn, "Actions", ccActi)?.Get()?.TryCast<DynamicReference>() : null;
                        if (innerAct != null)
                        {
                            collectFromListTv(ReadDynamicProp(innerAct, "RequiredActions", ccReq));
                            if (result.Count == 0)
                                collectFromListTv(ReadDynamicProp(innerAct, "AllActions", ccAll));
                        }
                    }
                }
            }

            return result;
        }

        private string BuildSimStateResponseJson(LiveSimSnapshot snap)
        {
            bool isBig = AutoSimHelper.IsBigMatch(snap.NextCompetition, snap.NextOpponent);
            var formSb = new StringBuilder(32);
            formSb.Append('[');
            for (int fi = 0; fi < snap.RecentForm.Count; fi++)
            {
                if (fi > 0) formSb.Append(',');
                formSb.Append(MiniJson.Esc(snap.RecentForm[fi]));
            }
            formSb.Append(']');

            var sb = new StringBuilder(1800);
            sb.Append("{\"ok\":true,");
            sb.Append($"\"gameDate\":{MiniJson.Esc(snap.GameDate)},");
            sb.Append($"\"continueState\":{MiniJson.Esc(snap.ContinueState)},");
            sb.Append($"\"continueButtonText\":{MiniJson.Esc(snap.ContinueButtonText)},");
            sb.Append($"\"mustRespondGrouping\":{MiniJson.Num(snap.MustRespondGrouping)},");
            sb.Append($"\"classifiedKind\":{MiniJson.Esc(snap.ClassifiedKind)},");
            sb.Append($"\"isProcessing\":{(snap.IsProcessing ? "true" : "false")},");
            sb.Append($"\"isWaiting\":{(snap.IsWaiting ? "true" : "false")},");
            sb.Append($"\"isDuringMatch\":{(snap.IsDuringMatch ? "true" : "false")},");
            sb.Append($"\"isViewingMatch\":{(snap.IsViewingMatch ? "true" : "false")},");
            sb.Append($"\"isOnHoliday\":{(snap.IsOnHoliday ? "true" : "false")},");
            sb.Append($"\"isProcessingInstantResult\":{(snap.IsProcessingInstantResult ? "true" : "false")},");
            sb.Append($"\"hasTeamSelectionTask\":{(snap.HasTeamSelectionTask ? "true" : "false")},");
            sb.Append($"\"hasImmediateTask\":{(snap.HasImmediateTask ? "true" : "false")},");
            sb.Append($"\"immediateTaskButtonText\":{MiniJson.Esc(snap.ImmediateTaskButtonText)},");
            sb.Append($"\"immediateTaskTitle\":{MiniJson.Esc(snap.ImmediateTaskTitle)},");
            sb.Append($"\"immediateTaskBody\":{MiniJson.Esc(snap.ImmediateTaskBody)},");
            sb.Append($"\"immediateTaskNewsId\":{MiniJson.Num(snap.ImmediateTaskNewsId)},");
            sb.Append("\"immediateTaskButtons\":[");
            for (int bi = 0; bi < snap.ImmediateTaskButtons.Count; bi++)
            {
                var b = snap.ImmediateTaskButtons[bi];
                if (bi > 0) sb.Append(',');
                sb.Append($"{{\"index\":{MiniJson.Num(b.Index)},\"title\":{MiniJson.Esc(b.Title)},\"subtitle\":{MiniJson.Esc(b.SubTitle)},\"responseId\":{MiniJson.Num(b.ResponseId)},\"responseValue\":{MiniJson.Num(b.ResponseValue)},\"actionId\":{MiniJson.Num(b.ActionId)},\"checked\":{(b.Checked ? "true" : "false")}}}");
            }
            sb.Append("],");
            sb.Append($"\"hasPivotalMoment\":{(snap.HasPivotalMoment ? "true" : "false")},");
            sb.Append($"\"unreadMessages\":{MiniJson.Num(snap.UnreadMessages)},");
            sb.Append($"\"agendaTaskCount\":{MiniJson.Num(snap.AgendaTaskCount)},");
            sb.Append($"\"playersNeedNumbers\":{MiniJson.Num(snap.PlayersNeedNumbers)},");
            sb.Append($"\"recentForm\":{formSb},");
            sb.Append($"\"registration\":{{\"windowOpen\":{(snap.RegistrationWindowOpen ? "true" : "false")},\"canConfirm\":{(snap.RegistrationCanConfirm ? "true" : "false")},\"meetsRule\":{(snap.RegistrationMeetsRule ? "true" : "false")},\"deadline\":{MiniJson.Esc(snap.RegistrationDeadline)},\"ruleText\":{MiniJson.Esc(snap.RegistrationRuleText)}}},");
            sb.Append($"\"nextMatch\":{{\"opponent\":{MiniJson.Esc(snap.NextOpponent)},\"competition\":{MiniJson.Esc(snap.NextCompetition)},\"daysText\":{MiniJson.Esc(snap.NextMatchDaysText)},\"location\":{MiniJson.Esc(snap.NextMatchLocation)},\"isBigMatch\":{(isBig ? "true" : "false")}}},");
            sb.Append($"\"teamSelection\":{{\"canConfirm\":{(snap.CanConfirmTeamSelection ? "true" : "false")},\"valid\":{(snap.IsTeamSelectionValid ? "true" : "false")},\"allFilled\":{(snap.AllTacticPositionsFilled ? "true" : "false")}}},");
            sb.Append($"\"detailLevels\":{{\"club\":{MiniJson.Num(snap.ClubDetailLevel)},\"clubLabel\":{MiniJson.Esc(snap.ClubDetailLevelName)},\"intl\":{MiniJson.Num(snap.IntlDetailLevel)},\"intlLabel\":{MiniJson.Esc(snap.IntlDetailLevelName)},\"turboActive\":{(_autoPilotTurboActive ? "true" : "false")}}},");
            sb.Append($"\"autosaveText\":{MiniJson.Esc(snap.AutosaveText)},");
            sb.Append($"\"holiday\":{{\"isOnHoliday\":{(snap.IsOnHoliday ? "true" : "false")},\"returnDateText\":{MiniJson.Esc(snap.ReturnHolidayDateText)},\"canConfirm\":{(snap.HolidayCanConfirm ? "true" : "false")},\"returnDateType\":{MiniJson.Num(snap.HolidayReturnDateType)},\"returnDays\":{MiniJson.Num(snap.HolidayReturnDays)},\"useCurrentTactics\":{(snap.HolidayUseCurrentTactics ? "true" : "false")},\"useTeamSelection\":{(snap.HolidayUseTeamSelection ? "true" : "false")},\"onlySellListed\":{(snap.HolidayOnlySellListed ? "true" : "false")},\"applyForJobs\":{(snap.HolidayApplyForJobs ? "true" : "false")},\"earliestDate\":{MiniJson.Esc(snap.HolidayEarliestDate)},\"latestDate\":{MiniJson.Esc(snap.HolidayLatestDate)},\"returnOptions\":{_simHolidayReturnOptsJson},\"jobOptions\":{_simHolidayJobOptsJson}}},");
            sb.Append($"\"matchPlans\":{_simMatchPlansJson},");
            sb.Append($"\"autoPilot\":{BuildAutoPilotSnapshotJson()}");
            sb.Append('}');
            return sb.ToString();
        }

        // ==================== GET /api/sim/state ====================
        private void HandleSimState(bool includeFull, Action<string> onDone)
        {
            // Zero-Bind Fast-Path: when FM27 is actively processing/saving/simulating (or we just took a fresh
            // snapshot during Auto-Pilot), return cached metadata + live ContinueManager state in <0.5ms
            // so Studio polling NEVER competes with FM27's C++ simulation thread or causes stutters!
            if (!includeFull && _lastSimSnapshot != null)
            {
                var cm = TryFindContinueManager();
                bool cmBusy = false;
                bool cmIr = false;
                string cmState = "";
                if (cm != null)
                {
                    try { cmBusy = cm.IsProcessing; } catch { }
                    try { cmIr = cm.m_isProcessingInstantResult; } catch { }
                    cmState = ReadContinueFlowStateName(cm);
                }
                bool stateIsBusy = cmBusy || cmIr
                    || string.Equals(cmState, "Processing", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(cmState, "Saving", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(cmState, "NeedHumanManagerAndSaving", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(cmState, "Waiting", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(cmState, "MatchLoading", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(cmState, "OnHoliday", StringComparison.OrdinalIgnoreCase);
                bool recentDuringAuto = _autoPilotRunning && !_autoPilotPaused
                    && (Environment.TickCount64 - _lastSimSnapshotMs) < 1200L;

                if (stateIsBusy || recentDuringAuto)
                {
                    var cached = _lastSimSnapshot;
                    if (!string.IsNullOrEmpty(_cachedGameDateIso)) cached.GameDate = _cachedGameDateIso;
                    if (!string.IsNullOrEmpty(cmState)) cached.ContinueState = cmState;
                    cached.IsProcessing = cmBusy || stateIsBusy;
                    cached.IsProcessingInstantResult = cmIr;
                    if (string.Equals(cmState, "OnHoliday", StringComparison.OrdinalIgnoreCase))
                        cached.IsOnHoliday = true;
                    cached.ClassifiedKind = AutoSimHelper.ClassifyFlowState(
                        cached.ContinueState,
                        cached.ContinueButtonText + " " + cached.ImmediateTaskButtonText,
                        cached.ImmediateTaskTitle,
                        cached.HasImmediateTask,
                        cached.HasTeamSelectionTask,
                        cached.IsProcessing || cached.IsWaiting || cached.IsProcessingInstantResult,
                        cached.IsDuringMatch,
                        cached.IsOnHoliday,
                        cached.RegistrationWindowOpen,
                        cached.PlayersNeedNumbers,
                        cached.CanConfirmTeamSelection);
                    onDone(BuildSimStateResponseJson(cached));
                    return;
                }
            }

            CaptureLiveSimSnapshot(includeFull, (snap, err) =>
            {
                if (snap == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err ?? "Sim state unavailable")}}}");
                    return;
                }
                onDone(BuildSimStateResponseJson(snap));
            });
        }

        // ==================== POST /api/sim/load-last-save & /api/sim/logs/clear ====================
        private void HandleSimLoadLastSave(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            InteropReference appRef = null;
            try { appRef = ApplicationReference.Instance; } catch { }
            if (appRef == null) { onDone("{\"ok\":false,\"error\":\"ApplicationReference not available\"}"); return; }

            BindObjProps(appRef, new List<string> { "LastSave" }, 450, false, (vals, _) =>
            {
                try
                {
                    var lastSaveTv = vals.GetValueOrDefault("LastSave");
                    if (!IsLiveTypedValue(lastSaveTv))
                    {
                        onDone("{\"ok\":false,\"error\":\"Không tìm thấy file save gần nhất (app.LastSave trống).\"}");
                        return;
                    }
                    string saveName = "";
                    var dyn = lastSaveTv?.Get()?.TryCast<DynamicReference>();
                    if (dyn != null)
                        saveName = TvToStr(ReadDynamicProp(dyn, "FileName", Cc("lgfn")));

                    _interop.SendEvent((uint)InteropEventIDs.EventFmxLoadGame, appRef, lastSaveTv);
                    AppendAutoSimLog("action", "Đã gửi lệnh Nạp Save gần nhất", saveName);
                    onDone($"{{\"ok\":true,\"saveName\":{MiniJson.Esc(saveName)},\"event\":\"EventFmxLoadGame\"}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        private void HandleSimClearLogs(Action<string> onDone)
        {
            lock (_autoSimLogLock) { _autoSimLogs.Clear(); }
            onDone("{\"ok\":true}");
        }

        // ==================== POST /api/sim/save-game & /api/sim/quit-game ====================
        private void MonitorManualSaveCompletion(InteropReference gameRef, string prevLastSave, long startTickMs, bool sawSaving)
        {
            if (!_running || !_manualSaveInFlight) return;
            long elapsed = Environment.TickCount64 - startTickMs;
            if (elapsed > 45000L || gameRef == null)
            {
                _manualSaveInFlight = false;
                return;
            }
            BindObjProps(gameRef, new List<string> { "GameSaving", "LastSaveDate" }, 300, false, (gv, _) =>
            {
                try
                {
                    bool saving = TvToBool(gv.GetValueOrDefault("GameSaving"));
                    string curLastSave = FormatDateOrStr(gv.GetValueOrDefault("LastSaveDate"));
                    if (saving) sawSaving = true;
                    bool lastSaveChanged = !string.IsNullOrEmpty(curLastSave) && curLastSave != (prevLastSave ?? "");
                    if ((sawSaving && !saving) || (!saving && lastSaveChanged) || (!saving && elapsed > 6000L))
                    {
                        _manualSaveInFlight = false;
                        return;
                    }
                    RunDelayed(500, () => MonitorManualSaveCompletion(gameRef, prevLastSave, startTickMs, sawSaving));
                }
                catch
                {
                    _manualSaveInFlight = false;
                }
            });
        }

        private void HandleSimSaveGame(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveGuidErr)) { onDone(saveGuidErr); return; }
            if (_quitInFlight) { onDone("{\"ok\":false,\"error\":\"FM27 đang trong quá trình thoát game.\"}"); return; }

            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }
            if (gameRef == null || _saveGuid == 0)
            {
                onDone("{\"ok\":false,\"error\":\"Chưa có file save nào đang mở trong FM27 để lưu.\"}");
                return;
            }

            BindObjProps(gameRef, new List<string> { "GameSaving", "GameProcessing", "IsDuringMatch", "CanSave", "LastSaveDate" }, 350, false, (gv, _) =>
            {
                try
                {
                    bool isSaving = TvToBool(gv.GetValueOrDefault("GameSaving"));
                    bool isProcessing = TvToBool(gv.GetValueOrDefault("GameProcessing"));
                    bool isDuringMatch = TvToBool(gv.GetValueOrDefault("IsDuringMatch"));
                    TypedValue canSaveTv = gv.GetValueOrDefault("CanSave");
                    bool? canSaveProp = IsLiveTypedValue(canSaveTv) ? (bool?)TvToBool(canSaveTv) : null;
                    string prevLastSave = FormatDateOrStr(gv.GetValueOrDefault("LastSaveDate"));

                    if (!AutoSimHelper.CanSaveGameNow(isSaving, isProcessing, isDuringMatch, canSaveProp, out string blockReason))
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(blockReason)}}}");
                        return;
                    }

                    if (_autoPilotRunning && !_autoPilotPaused)
                    {
                        _autoPilotPaused = true;
                        _autoPilotStatus = "paused";
                        _autoPilotSaveCooldownUntilMs = Environment.TickCount64 + 8000L;
                    }

                    _manualSaveInFlight = true;
                    _manualSaveInFlightUntilMs = Environment.TickCount64 + 45000L;
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSaveGame, gameRef, TypedValue.Null);
                    AppendAutoSimLog("action", "Đã gửi lệnh Lưu game (Save Game)", "EventFmxSaveGame");
                    RunDelayed(600, () => MonitorManualSaveCompletion(gameRef, prevLastSave, Environment.TickCount64, false));

                    onDone($"{{\"ok\":true,\"action\":\"save_game\",\"method\":\"EventFmxSaveGame\",\"previousSaveDate\":{MiniJson.Esc(prevLastSave)}}}");
                }
                catch (Exception ex)
                {
                    _manualSaveInFlight = false;
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        private void DispatchNativeQuitGameCore(bool toStartScreen)
        {
            try
            {
                if (toStartScreen)
                {
                    try
                    {
                        FM.UI.GlobalGameModule.SendQuitGameRequest((int)FM.UI.QuitGameEventAction.ToStartScreen);
                    }
                    catch
                    {
                        InteropReference gameRef = null;
                        try { gameRef = GameReference.Instance; } catch { }
                        if (gameRef != null)
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxQuitGame, gameRef, TypedValue.Null);
                    }
                    RunDelayed(2000, () => { _quitInFlight = false; });
                    return;
                }

                Plugin.WriteLog("[GameLifecycle] Executing native FM27 ForceQuitGame(0)...");
                try
                {
                    FM.UI.GlobalGameModule.ForceQuitGame(0);
                }
                catch (Exception fex)
                {
                    Plugin.WriteLog("[GameLifecycle] GlobalGameModule.ForceQuitGame failed, trying EventQuitApplication: " + fex.Message);
                    try
                    {
                        InteropReference appRef = ApplicationReference.Instance;
                        if (appRef != null)
                            _interop.SendEvent((uint)InteropEventIDs.EventQuitApplication, appRef, TypedValue.Null);
                    }
                    catch { }
                }

                // Safety net in case Unity defers ForceQuitGame on certain screens (e.g. Main Menu)
                RunDelayed(1200, () =>
                {
                    try { UnityEngine.Application.Quit(0); } catch { }
                    _quitInFlight = false;
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("[GameLifecycle] DispatchNativeQuitGameCore error: " + ex.Message);
                try { UnityEngine.Application.Quit(0); } catch { }
                _quitInFlight = false;
            }
        }

        private void PollSaveCompletionThenQuit(InteropReference gameRef, string prevLastSave, long startTickMs, bool sawSaving, bool toStartScreen)
        {
            if (!_running || !_quitInFlight) return;
            long elapsed = Environment.TickCount64 - startTickMs;
            if (elapsed > 45000L)
            {
                _manualSaveInFlight = false;
                _quitInFlight = false;
                AppendAutoSimLog("error", "Quá thời gian chờ lưu game trước khi thoát", "Hủy lệnh thoát tự động để bảo vệ file save");
                return;
            }

            BindObjProps(gameRef, new List<string> { "GameSaving", "LastSaveDate" }, 300, false, (gv, _) =>
            {
                try
                {
                    bool saving = TvToBool(gv.GetValueOrDefault("GameSaving"));
                    string curLastSave = FormatDateOrStr(gv.GetValueOrDefault("LastSaveDate"));
                    if (saving) sawSaving = true;
                    bool lastSaveChanged = !string.IsNullOrEmpty(curLastSave) && curLastSave != (prevLastSave ?? "");

                    if ((sawSaving && !saving) || (!saving && lastSaveChanged))
                    {
                        _manualSaveInFlight = false;
                        AppendAutoSimLog("action", "Đã lưu xong — tiến hành thoát FM27", curLastSave);
                        RunDelayed(1100, () => DispatchNativeQuitGameCore(toStartScreen));
                        return;
                    }

                    // If save never even started after 9s (e.g., FM27 opened Save As dialog for an unsaved career),
                    // abort auto-quit cleanly instead of terminating FM27 with unsaved data!
                    if (!sawSaving && elapsed > 9000L)
                    {
                        _manualSaveInFlight = false;
                        _quitInFlight = false;
                        AppendAutoSimLog("warning", "Chưa xác nhận được trạng thái lưu — đã hủy thoát tự động", "Hãy kiểm tra hộp thoại lưu trong FM27");
                        return;
                    }

                    RunDelayed(450, () => PollSaveCompletionThenQuit(gameRef, prevLastSave, startTickMs, sawSaving, toStartScreen));
                }
                catch
                {
                    _manualSaveInFlight = false;
                    _quitInFlight = false;
                }
            });
        }

        private void HandleSimQuitGame(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            var dict = MiniJson.ParseFlatObject(body ?? "");
            AutoSimHelper.ParseQuitOptions(dict, out bool saveBeforeQuit, out bool toStartScreen);

            if (_quitInFlight)
            {
                onDone("{\"ok\":true,\"action\":\"quit\",\"alreadyQuitting\":true}");
                return;
            }

            if (_autoPilotRunning)
                StopAutoPilotInternal("stopped", "Thoát game theo yêu cầu từ FM27 Studio", false);

            if (saveBeforeQuit)
            {
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr)) { onDone(saveGuidErr); return; }

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null || _saveGuid == 0)
                {
                    onDone("{\"ok\":false,\"error\":\"Chưa có file save đang mở để lưu trước khi thoát.\"}");
                    return;
                }

                BindObjProps(gameRef, new List<string> { "GameSaving", "GameProcessing", "IsDuringMatch", "CanSave", "LastSaveDate" }, 350, false, (gv, _) =>
                {
                    try
                    {
                        bool isSaving = TvToBool(gv.GetValueOrDefault("GameSaving"));
                        bool isProcessing = TvToBool(gv.GetValueOrDefault("GameProcessing"));
                        bool isDuringMatch = TvToBool(gv.GetValueOrDefault("IsDuringMatch"));
                        TypedValue canSaveTv = gv.GetValueOrDefault("CanSave");
                        bool? canSaveProp = IsLiveTypedValue(canSaveTv) ? (bool?)TvToBool(canSaveTv) : null;
                        string prevLastSave = FormatDateOrStr(gv.GetValueOrDefault("LastSaveDate"));

                        if (!AutoSimHelper.CanSaveGameNow(isSaving, isProcessing, isDuringMatch, canSaveProp, out string blockReason))
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(blockReason)}}}");
                            return;
                        }

                        _quitInFlight = true;
                        _manualSaveInFlight = true;
                        _manualSaveInFlightUntilMs = Environment.TickCount64 + 45000L;
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSaveGame, gameRef, TypedValue.Null);
                        AppendAutoSimLog("action", "Đang lưu game trước khi thoát FM27", "EventFmxSaveGame -> ForceQuitGame");
                        RunDelayed(500, () => PollSaveCompletionThenQuit(gameRef, prevLastSave, Environment.TickCount64, false, toStartScreen));

                        onDone($"{{\"ok\":true,\"action\":\"save_and_quit\",\"savingFirst\":true,\"method\":\"EventFmxSaveGame+ForceQuitGame\"}}");
                    }
                    catch (Exception ex)
                    {
                        _manualSaveInFlight = false;
                        _quitInFlight = false;
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
                return;
            }

            _quitInFlight = true;
            string actionLabel = toStartScreen ? "quit_to_start" : "quit";
            string methodLabel = toStartScreen ? "GlobalGameModule.SendQuitGameRequest" : "GlobalGameModule.ForceQuitGame";
            AppendAutoSimLog("action", toStartScreen ? "Thoát ra màn hình chính FM27" : "Thoát game FM27", methodLabel);
            onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionLabel)},\"savingFirst\":false,\"method\":{MiniJson.Esc(methodLabel)}}}");
            RunDelayed(250, () => DispatchNativeQuitGameCore(toStartScreen));
        }

        // ==================== POST /api/sim/continue ====================
        private bool DispatchNativeContinueCore(bool force, bool breakProcessing, out string methodUsed, out string errMsg)
        {
            methodUsed = "";
            errMsg = null;
            try
            {
                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }

                if (breakProcessing)
                {
                    if (gameRef == null) { errMsg = "GameReference unavailable"; return false; }
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxBreakIntoProcessing, gameRef, TypedValue.Null);
                    methodUsed = "EventFmxBreakIntoProcessing";
                    return true;
                }

                if (force)
                {
                    if (gameRef == null) { errMsg = "GameReference unavailable"; return false; }
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxContinueGameForced, gameRef, TypedValue.Null);
                    methodUsed = "EventFmxContinueGameForced";
                    return true;
                }

                var cm = TryFindContinueManager();
                if (cm != null)
                {
                    try
                    {
                        var evt = new ContinueGameEvent();
                        cm.ProcessCurrentContinueFlowState(evt);
                        methodUsed = "ContinueManagerModule.ProcessCurrentContinueFlowState";
                        return true;
                    }
                    catch (Exception cmEx)
                    {
                        Plugin.WriteLog("ContinueManagerModule fallback -> EventFmxContinueGame: " + cmEx.Message);
                    }
                }

                if (gameRef == null) { errMsg = "GameReference unavailable"; return false; }
                _interop.SendEvent((uint)InteropEventIDs.EventFmxContinueGame, gameRef, TypedValue.Null);
                methodUsed = "EventFmxContinueGame";
                return true;
            }
            catch (Exception ex)
            {
                errMsg = ex.Message;
                return false;
            }
        }

        private void HandleSimContinue(string body, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err)) { finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            bool force = AutoSimHelper.ParseBool(dict, "force", false);
            bool brk = AutoSimHelper.ParseBool(dict, "break", false) || AutoSimHelper.ParseBool(dict, "breakProcessing", false);

            Action dispatchContinue = () =>
            {
                if (DispatchNativeContinueCore(force, brk, out string methodUsed, out string dErr))
                {
                    AppendAutoSimLog("action", brk ? "Dừng xử lý (Break)" : (force ? "Ép tiếp tục ngày" : "Tiếp tục (Next Date)"), methodUsed);
                    finish($"{{\"ok\":true,\"blocked\":false,\"method\":{MiniJson.Esc(methodUsed)}}}");
                }
                else
                {
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(dErr ?? "Continue failed")}}}");
                }
            };

            if (force || brk)
            {
                dispatchContinue();
                return;
            }

            CaptureLiveSimSnapshot(false, (snap, _) =>
            {
                var checkSnap = snap ?? _lastSimSnapshot;
                if (checkSnap != null
                    && !checkSnap.IsProcessing
                    && !checkSnap.IsOnHoliday
                    && AutoSimHelper.IsContinueBlockedByActionableTask(
                        checkSnap.ContinueState,
                        checkSnap.ClassifiedKind,
                        checkSnap.HasImmediateTask,
                        checkSnap.HasTeamSelectionTask))
                {
                    string waitingKind = AutoSimHelper.ResolveBlockedWaitingKind(checkSnap.ContinueState, checkSnap.ClassifiedKind);
                    string waitingTitle = AutoSimHelper.PickBestWaitingTitle(
                        checkSnap.ImmediateTaskTitle,
                        checkSnap.ContinueButtonText,
                        checkSnap.ImmediateTaskButtonText,
                        checkSnap.ContinueState);
                    string waitingButtonText = !string.IsNullOrEmpty(checkSnap.ImmediateTaskButtonText)
                        ? checkSnap.ImmediateTaskButtonText
                        : (checkSnap.ContinueButtonText ?? "");
                    string msg = $"FM27 đang chờ xử lý: {waitingTitle}";
                    AppendAutoSimLog("warn", "Qua ngày đang bị chặn", waitingTitle);

                    var sb = new StringBuilder(256);
                    sb.Append("{\"ok\":true,\"blocked\":true,");
                    sb.Append($"\"continueState\":{MiniJson.Esc(checkSnap.ContinueState ?? "")},");
                    sb.Append($"\"waitingKind\":{MiniJson.Esc(waitingKind)},");
                    sb.Append($"\"waitingTitle\":{MiniJson.Esc(waitingTitle)},");
                    sb.Append($"\"waitingButtonText\":{MiniJson.Esc(waitingButtonText)},");
                    sb.Append($"\"message\":{MiniJson.Esc(msg)}");
                    sb.Append('}');
                    finish(sb.ToString());
                    return;
                }

                dispatchContinue();
            }, lightweightTick: true);
        }

        // ==================== Pre-Match Buffs Helper (Verified writes!) ====================
        private static bool ResponseJsonIsOk(string respJson)
        {
            return !string.IsNullOrEmpty(respJson)
                && respJson.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void ApplyPreMatchBuffsThen(
            bool healTeam,
            bool maxFitness,
            bool removeBans,
            bool maxMorale,
            Action<string> onDone)
        {
            if (!healTeam && !maxFitness && !removeBans && !maxMorale)
            {
                onDone("");
                return;
            }

            var applied = new List<string>(4);
            var actions = new List<Action<Action>>();

            if (healTeam)
            {
                actions.Add(next =>
                {
                    DispatchCanonicalAction(ActionID.TeamRemoveAllInjuries, "team", "", resp =>
                    {
                        if (ResponseJsonIsOk(resp)) applied.Add("Heal");
                        next();
                    });
                });
            }
            if (removeBans)
            {
                actions.Add(next =>
                {
                    DispatchCanonicalAction(ActionID.TeamRemoveAllBans, "team", "", resp =>
                    {
                        if (ResponseJsonIsOk(resp)) applied.Add("NoBans");
                        next();
                    });
                });
            }
            if (maxMorale)
            {
                actions.Add(next =>
                {
                    DispatchCanonicalAction(ActionID.TeamChangeAllMorale, "team", "", resp =>
                    {
                        if (ResponseJsonIsOk(resp)) applied.Add("MaxMorale");
                        next();
                    });
                });
            }
            if (maxFitness)
            {
                actions.Add(next =>
                {
                    ApplyMaxFitnessToFirstTeamRam(writtenCount =>
                    {
                        if (writtenCount > 0) applied.Add($"MaxFit ({writtenCount} trường)");
                        next();
                    });
                });
            }

            int idx = 0;
            Action step = null;
            step = () =>
            {
                if (idx >= actions.Count)
                {
                    onDone(string.Join(", ", applied));
                    return;
                }
                var fn = actions[idx++];
                fn(() => RunDelayed(40, step));
            };
            step();
        }

        private void ApplyMaxFitnessToFirstTeamRam(Action<int> onDone)
        {
            EnsureRamEngineReady();
            if (_cachedTeamRef == null || !_ramEngine.IsReady || _ramEngine.RamWritesDisabled)
            {
                onDone(0);
                return;
            }
            BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 350, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
            {
                int written = 0;
                try
                {
                    var pl = TryGetTypedList(vals.GetValueOrDefault("Players"));
                    if (pl != null && pl.Count > 0)
                    {
                        var batch = new List<RamDirectBatchRequestItem>(pl.Count * 3);
                        for (int i = 0; i < pl.Count && i < 45; i++)
                        {
                            var pr = AsLiveRef(pl[i]);
                            if (pr == null) continue;
                            int dbIdx = ExtractCategoryDbIndex(pr, EntityCategory.Person);
                            if (dbIdx < 0) continue;
                            // Resolve real Uid via verified RAM lookup so HybridRamEngine.ExecuteDirectBatch accepts every item!
                            if (!_ramEngine.TryReadPersonUidByDbIdx(dbIdx, out long uid) || uid <= 0)
                                continue;
                            string rk = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"af_{i}");
                            batch.Add(new RamDirectBatchRequestItem { Key = $"c_{i}", RefKey = rk, Uid = uid, DbIndex = dbIdx, SectionGroup = "fitness", Path = "fitness", Name = "condition", Value = "10000", Mode = "set" });
                            batch.Add(new RamDirectBatchRequestItem { Key = $"s_{i}", RefKey = rk, Uid = uid, DbIndex = dbIdx, SectionGroup = "fitness", Path = "fitness", Name = "match sharpness", Value = "10000", Mode = "set" });
                            batch.Add(new RamDirectBatchRequestItem { Key = $"f_{i}", RefKey = rk, Uid = uid, DbIndex = dbIdx, SectionGroup = "fitness", Path = "fitness", Name = "fatigue", Value = "0", Mode = "set" });
                        }
                        if (batch.Count > 0)
                        {
                            var summary = _ramEngine.ExecuteDirectBatch(batch);
                            written = summary.Applied;
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("ApplyMaxFitnessToFirstTeamRam error: " + ex.Message);
                }
                onDone(written);
            });
        }

        // ==================== Key Injury Baseline & Scanner (RAM CA + Live IsInjured) ====================
        private void ScanSquadKeyInjuries(int minCa, bool baselineOnly, Action<string> onNewKeyInjury)
        {
            if (_cachedTeamRef == null) { onNewKeyInjury(null); return; }
            EnsureRamEngineReady();
            BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
            {
                var pl = TryGetTypedList(vals.GetValueOrDefault("Players"));
                if (pl == null || pl.Count == 0) { onNewKeyInjury(null); return; }

                var candidates = new List<(InteropReference pRef, long uid, int dbIdx, int ca)>(pl.Count);
                for (int i = 0; i < pl.Count && i < 40; i++)
                {
                    var pr = AsLiveRef(pl[i]);
                    if (pr == null) continue;
                    int dbIdx = ExtractCategoryDbIndex(pr, EntityCategory.Person);
                    if (dbIdx < 0) continue;
                    if (!_ramEngine.TryReadPersonUidByDbIdx(dbIdx, out long uid) || uid <= 0) continue;
                    int ca = 0;
                    if (_ramEngine.IsReady && _ramEngine.TryReadPlayerTacticsRam(dbIdx, uid, out var tSnap))
                        ca = tSnap.Ca;
                    if (baselineOnly || ca >= minCa || ca == 0)
                        candidates.Add((pr, uid, dbIdx, ca));
                }

                if (candidates.Count == 0) { onNewKeyInjury(null); return; }

                string foundAlert = null;
                int rem = candidates.Count;
                for (int ci = 0; ci < candidates.Count; ci++)
                {
                    var item = candidates[ci];
                    BindObjProps(item.pRef, new List<string> { "IsInjured", "Name" }, 240, false, (pv, __) =>
                    {
                        try
                        {
                            bool injured = TvToBool(pv.GetValueOrDefault("IsInjured"));
                            if (injured)
                            {
                                if (baselineOnly)
                                {
                                    _autoPilotKnownInjuredUids.Add(item.uid);
                                }
                                else if (!_autoPilotKnownInjuredUids.Contains(item.uid) && (item.ca >= minCa || item.ca == 0))
                                {
                                    _autoPilotKnownInjuredUids.Add(item.uid);
                                    if (foundAlert == null)
                                    {
                                        string pname = MiniJson.CleanRichText(TvToStr(pv.GetValueOrDefault("Name")));
                                        foundAlert = string.IsNullOrEmpty(pname)
                                            ? $"Trụ cột CA {item.ca} vừa dính chấn thương!"
                                            : $"Trụ cột {pname} (CA {item.ca}) vừa dính chấn thương!";
                                    }
                                }
                            }
                            else
                            {
                                _autoPilotKnownInjuredUids.Remove(item.uid);
                            }
                        }
                        catch { }
                        if (Interlocked.Decrement(ref rem) == 0)
                            onNewKeyInjury(foundAlert);
                    });
                }
            });
        }

        /// <summary>
        /// Resolves the active human Team.Tactic reference!
        /// Proven live on FM27 SubmitTeam: Team.Tactic(Boolean=true) is the human manager's live Tactic
        /// (Boolean = IsAtTeam == true -> CanConfirmTeamSelection == True, ClearUnavailable/QuickPick work!),
        /// whereas Boolean=false is non-active/opponent context (CanConfirmTeamSelection == False).
        /// </summary>
        private void ResolveMatchDayTeamTactic(Action<Il2CppSystem.Object> cb)
        {
            if (_cachedTeamRef == null) { cb(null); return; }
            void attempt(int step)
            {
                if (step > 2) { cb(null); return; }
                // step 0 -> Boolean=true (active human Team.Tactic!), step 1 -> Boolean=false (fallback), step 2 -> null
                Dictionary<string, TypedValue> ctx = step == 2
                    ? null
                    : new Dictionary<string, TypedValue> { ["Boolean"] = TypedValue.Create(step == 0) };
                BindObjPropsWithContextCore(
                    _cachedTeamRef,
                    new List<string> { "Tactic" },
                    900,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    ctx,
                    null,
                    SettleDebounceMs,
                    (vals, _, __) =>
                    {
                        Il2CppSystem.Object obj = null;
                        try
                        {
                            var tv = vals.GetValueOrDefault("Tactic");
                            obj = tv?.Get();
                            if (obj != null && obj.GetIl2CppType()?.Name == "NullReference")
                                obj = null;
                        }
                        catch { obj = null; }
                        if (obj != null) cb(obj);
                        else attempt(step + 1);
                    });
            }
            attempt(0);
        }

        /// <summary>
        /// Builds the exact DynamicReference payload expected by game_plugin.dll's EventFmxRequestInstantResult
        /// (which calls TypedValue::AsDynamicRef() -> DynamicRef::Get('ptvl') -> MatchPlanId int).
        /// Prefers the live dropdown item from MatchPlanPresetDropDownValues, falling back to a synthesized DynamicReference.
        /// </summary>
        private void BuildMatchPlanPayloadTv(Il2CppSystem.Object tacticObj, int matchPlanIndex, Action<TypedValue> onReady)
        {
            uint pvId = GetCachedPropertyId("PropertyValue");
            if (pvId == 0) pvId = Cc("ptvl");

            Func<TypedValue> buildFallback = () =>
            {
                try
                {
                    var dyn = new DynamicReference();
                    dyn[pvId] = TypedValue.Create(matchPlanIndex);
                    return TypedValue.Create(dyn);
                }
                catch
                {
                    return TypedValue.Create(matchPlanIndex);
                }
            };

            if (tacticObj == null) { onReady(buildFallback()); return; }

            BindObjPropsWithContext(
                tacticObj,
                new List<string> { "MatchPlanPresetDropDownValues" },
                350,
                false,
                _cachedMgrRef,
                _cachedTeamRef,
                _cachedClubRef,
                (tv, _) =>
                {
                    try
                    {
                        var list = TryGetTypedList(tv.GetValueOrDefault("MatchPlanPresetDropDownValues"));
                        if (list != null && list.Count > 0)
                        {
                            TypedValue firstValid = null;
                            for (int i = 0; i < list.Count; i++)
                            {
                                var item = list[i];
                                if (item == null || item.IsNull) continue;
                                var dyn = item.Get()?.TryCast<DynamicReference>();
                                if (dyn == null) continue;
                                var unwrapped = UnwrapActionRow(dyn) ?? dyn;
                                if (firstValid == null) firstValid = TypedValue.Create(unwrapped);
                                long? pv = TvToLong(ReadDynamicProp(unwrapped, "PropertyValue", pvId));
                                if (pv.HasValue && pv.Value == matchPlanIndex)
                                {
                                    onReady(TypedValue.Create(unwrapped));
                                    return;
                                }
                            }
                            if (matchPlanIndex < 0 && firstValid != null)
                            {
                                onReady(firstValid);
                                return;
                            }
                        }
                    }
                    catch { }
                    onReady(buildFallback());
                });
        }

        // ==================== POST /api/sim/instant-result ====================
        private void ExecuteInstantResultCore(
            string lineupStrategy,
            bool isBigMatch,
            int matchPlanIndex,
            bool applyOppInstr,
            bool handOverTeamTalk,
            bool buffHeal,
            bool buffFit,
            bool buffBans,
            bool buffMorale,
            Action<bool, string, string> onDone)
        {
            EnsureContextRefsThen(() =>
            {
                ApplyPreMatchBuffsThen(buffHeal, buffFit, buffBans, buffMorale, buffSummary =>
                {
                    if (!string.IsNullOrEmpty(buffSummary))
                        AppendAutoSimLog("buff", "Pre-Match Buffs đã áp dụng", buffSummary);

                    ResolveMatchDayTeamTactic(tacticObj =>
                    {
                        var tacticRef = tacticObj?.TryCast<InteropReference>();
                        var typedTacticRef = tacticObj?.TryCast<FM.UI.TacticReference>();
                        var lineupEvs = AutoSimHelper.ResolveLineupEvents(lineupStrategy, isBigMatch);

                        Action fireInstant = () =>
                        {
                            if (_readOnlyMode)
                            {
                                onDone(false, "", "Chế độ Chỉ Đọc đang bật.");
                                return;
                            }
                            if (applyOppInstr && tacticRef != null)
                            {
                                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxOppositionInstructionsApplyAdvice, tacticRef, TypedValue.Null); } catch { }
                            }
                            if (handOverTeamTalk)
                            {
                                try
                                {
                                    var ttTarget = _cachedTeamRef ?? tacticRef ?? GameReference.Instance;
                                    if (ttTarget != null)
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxTeamTalkHandOver, ttTarget, TypedValue.Null);
                                }
                                catch { }
                            }

                            BuildMatchPlanPayloadTv(tacticObj, matchPlanIndex, planTv =>
                            {
                                // Verify lineup validity BEFORE triggering Instant Result; auto-heal via Best Available XI
                                // (EventFmxQuickPickEntireTeam, flag 0x0002) once if lineup is still invalid and strategy != "keep".
                                Action<bool> verifyAndTrigger = null;
                                verifyAndTrigger = (alreadyRetriedEntireTeam) =>
                                {
                                    BindObjPropsWithContext(
                                        tacticObj,
                                        new List<string> { "CanConfirmTeamSelection", "IsTeamSelectionValid", "TeamSelectionMessage" },
                                        320,
                                        false,
                                        _cachedMgrRef,
                                        _cachedTeamRef,
                                        _cachedClubRef,
                                        (tvCheck, _) =>
                                        {
                                            try
                                            {
                                                bool isValid = TvToBool(tvCheck.GetValueOrDefault("IsTeamSelectionValid"));
                                                string selMsg = MiniJson.CleanRichText(TvToStr(tvCheck.GetValueOrDefault("TeamSelectionMessage")));
                                                if (!isValid)
                                                {
                                                    if (!alreadyRetriedEntireTeam
                                                        && tacticRef != null
                                                        && !string.Equals(lineupStrategy, "keep", StringComparison.OrdinalIgnoreCase))
                                                    {
                                                        Plugin.WriteLog($"[AutoSim] Lineup still invalid ({selMsg}) after '{lineupStrategy}' — auto-healing via EventFmxQuickPickEntireTeam (Best Available XI)...");
                                                        try { _interop.SendEvent((uint)InteropEventIDs.EventFmxQuickPickEntireTeam, tacticRef, TypedValue.Null); } catch { }
                                                        RunDelayed(520, () => verifyAndTrigger(true));
                                                        return;
                                                    }
                                                    if (!string.IsNullOrEmpty(selMsg))
                                                    {
                                                        Plugin.WriteLog($"[AutoSim] TeamSelection invalid before InstantResult: {selMsg}");
                                                        onDone(false, "team_selection_invalid", $"Đội hình chưa hợp lệ: {selMsg}");
                                                        return;
                                                    }
                                                }

                                                var cm = TryFindContinueManager();
                                                Func<bool> isSimActive = () =>
                                                {
                                                    try
                                                    {
                                                        if (cm == null) return false;
                                                        string curSt = ReadContinueFlowStateName(cm);
                                                        return cm.m_isProcessingInstantResult
                                                            || cm.IsProcessing
                                                            || (!string.IsNullOrEmpty(curSt)
                                                                && !string.Equals(curSt, "SubmitTeam", StringComparison.OrdinalIgnoreCase)
                                                                && !string.Equals(curSt, "Tactics", StringComparison.OrdinalIgnoreCase));
                                                    }
                                                    catch { return false; }
                                                };

                                                if (typedTacticRef == null)
                                                {
                                                    var target = tacticRef ?? (InteropReference)GameReference.Instance;
                                                    if (target == null)
                                                    {
                                                        onDone(false, "", "Không tìm thấy TacticReference hoặc GameReference");
                                                        return;
                                                    }
                                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRequestInstantResult, target, planTv);
                                                    onDone(true, "EventFmxRequestInstantResult(DynamicRef)", null);
                                                    return;
                                                }

                                                // FM27 Instant Result exact 2-step sequence (verified from game_plugin.dll & GameAssembly.dll):
                                                // 1) ProcessInstantResult(TacticReference, DynamicRef{ptvl = matchPlanIndex}) -> stores MatchPlanId at [rdi+0x51A8] & prepares Instant Result
                                                // 2) ProcessConfirmTeamSelection(TacticReference, UsingInstantResult=true, Cancelled=false) -> commits lineup ([rdi+0x51AD]=0x0101),
                                                //    sets m_isProcessingInstantResult=true, opens InstantResultProcessingPanel & simulates the match!
                                                try
                                                {
                                                    var irEvt = new InstantResultEvent();
                                                    irEvt.TacticReference = typedTacticRef;
                                                    irEvt.DataToSend = planTv;
                                                    ContinueManagerModule.ProcessInstantResult(irEvt);
                                                }
                                                catch (Exception exReq)
                                                {
                                                    Plugin.WriteLog("ProcessInstantResult direct fallback -> SendEvent: " + exReq.Message);
                                                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxRequestInstantResult, tacticRef, planTv); } catch { }
                                                }

                                                RunDelayed(220, () =>
                                                {
                                                    bool alreadyProcessingIr = false;
                                                    try { alreadyProcessingIr = cm != null && cm.m_isProcessingInstantResult; } catch { }

                                                    if (!alreadyProcessingIr)
                                                    {
                                                        try
                                                        {
                                                            if (cm != null)
                                                            {
                                                                var cfEvt = new ConfirmTeamSelectionEvent();
                                                                cfEvt.TacticReference = typedTacticRef;
                                                                cfEvt.UsingInstantResult = true;
                                                                cfEvt.TeamSelectionCancelled = false;
                                                                cm.ProcessConfirmTeamSelection(cfEvt);
                                                            }
                                                            else
                                                            {
                                                                var dyn = new DynamicReference();
                                                                dyn[Cc("P1Yt")] = TypedValue.Create(true);
                                                                dyn[Cc("l1ie")] = TypedValue.Create(false);
                                                                _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmTeamSelection, tacticRef, TypedValue.Create(dyn));
                                                            }
                                                        }
                                                        catch (Exception exCf)
                                                        {
                                                            Plugin.WriteLog("ProcessConfirmTeamSelection error: " + exCf.Message);
                                                        }
                                                    }

                                                    RunDelayed(500, () =>
                                                    {
                                                        if (isSimActive())
                                                        {
                                                            onDone(true, "ProcessInstantResult + ProcessConfirmTeamSelection(InstantResult)", null);
                                                        }
                                                        else
                                                        {
                                                            // Retry ProcessInstantResult once more after ConfirmTeamSelection set [rdi+0x51AD]=0x0101!
                                                            try
                                                            {
                                                                var irEvt2 = new InstantResultEvent();
                                                                irEvt2.TacticReference = typedTacticRef;
                                                                irEvt2.DataToSend = planTv;
                                                                ContinueManagerModule.ProcessInstantResult(irEvt2);
                                                            }
                                                            catch { }

                                                            RunDelayed(450, () =>
                                                            {
                                                                if (isSimActive())
                                                                    onDone(true, "ConfirmTeamSelection + ProcessInstantResult(Retry)", null);
                                                                else
                                                                    onDone(false, "instant_result_not_started", "FM27 chưa bắt đầu giả lập trận đấu (kiểm tra màn hình Chọn đội hình trong game).");
                                                            });
                                                        }
                                                    });
                                                });
                                            }
                                            catch (Exception ex)
                                            {
                                                onDone(false, "", ex.Message);
                                            }
                                        });
                                };
                                verifyAndTrigger(false);
                            });
                        };

                        if (lineupEvs.Length > 0 && tacticRef != null)
                        {
                            int li = 0;
                            Action runLineup = null;
                            runLineup = () =>
                            {
                                if (li >= lineupEvs.Length)
                                {
                                    RunDelayed(420, fireInstant);
                                    return;
                                }
                                try { _interop.SendEvent((uint)lineupEvs[li], tacticRef, TypedValue.Null); } catch { }
                                li++;
                                RunDelayed(380, runLineup);
                            };
                            runLineup();
                        }
                        else
                        {
                            fireInstant();
                        }
                    });
                });
            });
        }

        private void HandleSimInstantResult(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string strategy = AutoSimHelper.NormalizeChoice(
                dict.GetValueOrDefault("lineupStrategy"),
                "fix_unavailable",
                "keep", "fix_unavailable", "best_xi", "rotated_slight", "rotated_more", "rotated_full", "youngsters", "smart_opponent");
            int matchPlanIndex = AutoSimHelper.ParseInt(dict, "matchPlanIndex", -1, -1, 100000);
            bool oppInstr = AutoSimHelper.ParseBool(dict, "applyOppInstructions", true);
            bool teamTalk = AutoSimHelper.ParseBool(dict, "handOverTeamTalk", true);
            bool buffHeal = AutoSimHelper.ParseBool(dict, "buffHealTeam", false);
            bool buffFit = AutoSimHelper.ParseBool(dict, "buffMaxFitness", false);
            bool buffBans = AutoSimHelper.ParseBool(dict, "buffRemoveBans", false);
            bool buffMorale = AutoSimHelper.ParseBool(dict, "buffMaxMorale", false);
            bool force = AutoSimHelper.ParseBool(dict, "force", false);

            // Verify matchday readiness & compute real isBigMatch BEFORE mutating lineup or applying buffs!
            CaptureLiveSimSnapshot(false, (snap, _) =>
            {
                bool readyForMatch = snap != null && (snap.ClassifiedKind == "submit_team" || snap.HasTeamSelectionTask || snap.CanConfirmTeamSelection);
                if (!readyForMatch && !force)
                {
                    string hint = snap != null && !string.IsNullOrEmpty(snap.NextMatchDaysText)
                        ? $"Chưa tới màn Nộp đội hình trước trận ({snap.NextOpponent} · {snap.NextMatchDaysText}). Hãy bấm Qua ngày hoặc chạy Auto-Pilot tới trận trước."
                        : "FM27 hiện chưa ở màn hình Nộp đội hình trước trận đấu.";
                    onDone($"{{\"ok\":false,\"code\":\"not_matchday\",\"error\":{MiniJson.Esc(hint)}}}");
                    return;
                }

                bool isBig = snap != null && AutoSimHelper.IsBigMatch(snap.NextCompetition, snap.NextOpponent);
                ExecuteInstantResultCore(strategy, isBig, matchPlanIndex, oppInstr, teamTalk, buffHeal, buffFit, buffBans, buffMorale, (ok, used, rErr) =>
                {
                    if (ok)
                    {
                        AppendAutoSimLog("match", $"Đấu nhanh (Instant Result){(snap != null && !string.IsNullOrEmpty(snap.NextOpponent) ? $": vs {snap.NextOpponent}" : "")}", $"Chiến lược: {strategy} · {used}");
                        onDone($"{{\"ok\":true,\"method\":{MiniJson.Esc(used)},\"lineupStrategy\":{MiniJson.Esc(strategy)},\"isBigMatch\":{(isBig ? "true" : "false")}}}");
                    }
                    else
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Instant Result failed")}}}");
                    }
                });
            });
        }

        // ==================== POST /api/sim/holiday & /api/sim/holiday/return ====================
        private void ExecuteGoOnHolidayCore(
            int returnDateType,
            string returnDateIso,
            int returnDays,
            bool useCurrentTactics,
            bool useTeamSelection,
            bool onlySellListed,
            int transferOffersType,
            bool applyForJobs,
            int applyForJobsOption,
            Action<bool, string, string> onDone)
        {
            EnsureContextRefsThen(() =>
            {
                if (_cachedMgrRef == null) { onDone(false, "", "Manager reference unavailable"); return; }

                BindObjProps(_cachedMgrRef, new List<string> { "GoOnHoliday" }, 350, false, (mv, _) =>
                {
                    var holRef = AsLiveRef(mv.GetValueOrDefault("GoOnHoliday"));
                    if (holRef == null)
                    {
                        var cmCheck = TryFindContinueManager();
                        try
                        {
                            var cand = cmCheck?.m_goOnHolidayReference;
                            if (cand != null && cand.Pointer != IntPtr.Zero) holRef = cand;
                        }
                        catch { }
                    }
                    if (holRef == null) { onDone(false, "", "GoOnHolidayReference chưa sẵn sàng lúc này"); return; }

                    var scope = RegisterAutoSimScope();
                    var props = new List<string>
                    {
                        "ReturnDateType", "ReturnNumberDays", "ReturnDate",
                        "UseCurrentTactics", "UseTeamSelection",
                        "OnlySellTransferListedPlayers", "TransferOffersType",
                        "ApplyForJobs", "ApplyForJobsDropdownSelectedOption",
                        "CanConfirm", "EarliestReturnDate", "LatestReturnDate"
                    };

                    BindObjPropsWithContextCore(holRef, props, 450, true, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, null, scope, SettleDebounceMs, (hv, hKeys, __) =>
                    {
                        try
                        {
                            if (returnDateType == 4)
                            {
                                string earliest = FormatDateOrStr(hv.GetValueOrDefault("EarliestReturnDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(earliest, out string eIso)
                                    && !string.IsNullOrEmpty(returnDateIso)
                                    && !AutoSimHelper.IsDateAtOrPast(returnDateIso, eIso))
                                {
                                    DisposeAutoSimScope(scope);
                                    onDone(false, "", $"Ngày dừng ({returnDateIso}) phải lớn hơn hoặc bằng ngày sớm nhất hợp lệ ({eIso}).");
                                    return;
                                }
                            }

                            var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                            WriteDynamicScalarProp(hKeys, hv, "ReturnDateType", TypedValue.Create(returnDateType), returnDateType, writeFlags);
                            if (returnDateType == 3)
                            {
                                int clampedDays = Math.Max(1, Math.Min(1825, returnDays));
                                WriteDynamicScalarProp(hKeys, hv, "ReturnNumberDays", TypedValue.Create(clampedDays), clampedDays, writeFlags);
                            }
                            else if (returnDateType == 4 && DateWriteHelper.TryParseIsoDate(returnDateIso ?? "", out int yy, out int mm, out int dd, out string _))
                            {
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(yy, mm, dd));
                                WriteDynamicScalarProp(hKeys, hv, "ReturnDate", TypedValue.Create<FM.GamePlugin.GameDate>(gd), null, writeFlags);
                            }

                            WriteDynamicScalarProp(hKeys, hv, "UseCurrentTactics", TypedValue.Create(useCurrentTactics), null, writeFlags);
                            WriteDynamicScalarProp(hKeys, hv, "UseTeamSelection", TypedValue.Create(useTeamSelection), null, writeFlags);
                            WriteDynamicScalarProp(hKeys, hv, "OnlySellTransferListedPlayers", TypedValue.Create(onlySellListed), null, writeFlags);
                            if (transferOffersType >= 0)
                                WriteDynamicScalarProp(hKeys, hv, "TransferOffersType", TypedValue.Create(transferOffersType), transferOffersType, writeFlags);
                            WriteDynamicScalarProp(hKeys, hv, "ApplyForJobs", TypedValue.Create(applyForJobs), null, writeFlags);
                            if (applyForJobs && applyForJobsOption >= 0)
                                WriteDynamicScalarProp(hKeys, hv, "ApplyForJobsDropdownSelectedOption", TypedValue.Create(applyForJobsOption), applyForJobsOption, writeFlags);
                        }
                        catch (Exception wEx)
                        {
                            DisposeAutoSimScope(scope);
                            onDone(false, "", "Lỗi ghi cấu hình Go on Holiday: " + wEx.Message);
                            return;
                        }

                        RunDelayed(150, () =>
                        {
                            try
                            {
                                string used = "";
                                var cm = TryFindContinueManager();
                                if (cm != null)
                                {
                                    try
                                    {
                                        var typedHolRef = holRef.TryCast<GoOnHolidayReference>();
                                        if (typedHolRef != null)
                                        {
                                            var hEvt = new GoOnHolidayEvent();
                                            hEvt.HolidayReference = typedHolRef;
                                            hEvt.ReturnFromHoliday = false;
                                            cm.GoingOrReturningFromHolidayEvent(hEvt);
                                            used = "ContinueManagerModule.GoingOrReturningFromHolidayEvent";
                                        }
                                        else
                                        {
                                            _interop.SendEvent((uint)InteropEventIDs.EventFmxGoOnHoliday, holRef, TypedValue.Null);
                                            used = "EventFmxGoOnHoliday(GoOnHolidayReference)";
                                        }
                                    }
                                    catch (Exception exCm)
                                    {
                                        Plugin.WriteLog("GoingOrReturningFromHolidayEvent fallback -> EventFmxGoOnHoliday: " + exCm.Message);
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxGoOnHoliday, holRef, TypedValue.Null);
                                        used = "EventFmxGoOnHoliday(GoOnHolidayReference)";
                                    }
                                }
                                else
                                {
                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxGoOnHoliday, holRef, TypedValue.Null);
                                    used = "EventFmxGoOnHoliday(GoOnHolidayReference)";
                                }

                                RunDelayed(120, () =>
                                {
                                    DisposeAutoSimScope(scope);
                                    onDone(true, used, null);
                                });
                            }
                            catch (Exception ex)
                            {
                                DisposeAutoSimScope(scope);
                                onDone(false, "", ex.Message);
                            }
                        });
                    });
                });
            });
        }

        private void ExecuteReturnFromHolidayCore(Action<bool, string, string> onDone)
        {
            try
            {
                string used = "";
                var cm = TryFindContinueManager();
                if (cm != null)
                {
                    try
                    {
                        cm.ReturnFromHoliday();
                        used = "ContinueManagerModule.ReturnFromHoliday";
                    }
                    catch
                    {
                        InteropReference target = null;
                        try { target = cm.m_goOnHolidayReference; } catch { }
                        if (target == null) { try { target = GameReference.Instance; } catch { } }
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxReturnFromHoliday, target, TypedValue.Null);
                        used = "EventFmxReturnFromHoliday";
                    }
                }
                else
                {
                    InteropReference target = null;
                    try { target = GameReference.Instance; } catch { }
                    if (target == null) { onDone(false, "", "GameReference unavailable"); return; }
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxReturnFromHoliday, target, TypedValue.Null);
                    used = "EventFmxReturnFromHoliday";
                }
                onDone(true, used, null);
            }
            catch (Exception ex)
            {
                onDone(false, "", ex.Message);
            }
        }

        private void HandleSimHoliday(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string rawType = dict.GetValueOrDefault("returnType") ?? dict.GetValueOrDefault("returnDateType") ?? "next_match";
            if (!AutoSimHelper.TryMapHolidayReturnType(rawType, out int rType))
                rType = 2;

            string returnDate = (dict.GetValueOrDefault("returnDate") ?? dict.GetValueOrDefault("targetDate") ?? "").Trim();
            int returnDays = AutoSimHelper.ParseInt(dict, "returnDays", 7, 1, 1825);
            bool useTactics = AutoSimHelper.ParseBool(dict, "useCurrentTactics", true);
            bool useSelection = AutoSimHelper.ParseBool(dict, "useTeamSelection", true);
            bool onlySellListed = AutoSimHelper.ParseBool(dict, "onlySellListed", false);
            int transferType = AutoSimHelper.ParseInt(dict, "transferOffersType", -1, -1, 10);
            bool applyJobs = AutoSimHelper.ParseBool(dict, "applyForJobs", false);
            int applyJobsOpt = AutoSimHelper.ParseInt(dict, "applyForJobsOption", 0, 0, 12);

            ExecuteGoOnHolidayCore(rType, returnDate, returnDays, useTactics, useSelection, onlySellListed, transferType, applyJobs, applyJobsOpt, (ok, used, hErr) =>
            {
                if (ok)
                {
                    AppendAutoSimLog("action", "Bắt đầu Go on Holiday Pro", $"Loại: {rawType}" + (!string.IsNullOrEmpty(returnDate) ? $" · Đến {returnDate}" : ""));
                    onDone($"{{\"ok\":true,\"method\":{MiniJson.Esc(used)},\"returnDateType\":{MiniJson.Num(rType)}}}");
                }
                else
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(hErr ?? "Go on Holiday failed")}}}");
                }
            });
        }

        private void HandleSimHolidayReturn(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            ExecuteReturnFromHolidayCore((ok, used, hErr) =>
            {
                if (ok)
                {
                    _autoPilotHolidayBypassActive = false;
                    AppendAutoSimLog("action", "Kết thúc Go on Holiday", used);
                    onDone($"{{\"ok\":true,\"method\":{MiniJson.Esc(used)}}}");
                }
                else
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(hErr ?? "Return from holiday failed")}}}");
                }
            });
        }

        // ==================== POST /api/sim/detail-levels (Turbo Sim Mode) ====================
        private void SetDetailLevelsCore(int clubLevel, int intlLevel, Action<bool, string> onDone)
        {
            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }
            if (gameRef == null) { onDone(false, "GameReference unavailable"); return; }

            var scope = RegisterAutoSimScope();
            BindObjPropsWithContextCore(
                gameRef,
                new List<string> { "DetailLevelClub", "DetailLevelInternational" },
                400,
                true,
                _cachedMgrRef,
                _cachedTeamRef,
                _cachedClubRef,
                null,
                scope,
                SettleDebounceMs,
                (vals, keys, _) =>
                {
                    try
                    {
                        var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                        int cVal = AutoSimHelper.ClampDetailLevel(clubLevel);
                        int iVal = AutoSimHelper.ClampDetailLevel(intlLevel);
                        bool w1 = WriteDynamicScalarProp(keys, vals, "DetailLevelClub", TypedValue.Create(cVal), cVal, writeFlags);
                        bool w2 = WriteDynamicScalarProp(keys, vals, "DetailLevelInternational", TypedValue.Create(iVal), iVal, writeFlags);
                        if (!w1 && !w2)
                        {
                            DisposeAutoSimScope(scope);
                            onDone(false, "Không tìm thấy khóa DetailLevel trên GameReference");
                            return;
                        }
                    }
                    catch (Exception ex)
                    {
                        DisposeAutoSimScope(scope);
                        onDone(false, "Lỗi ghi DetailLevel: " + ex.Message);
                        return;
                    }

                    RunDelayed(120, () =>
                    {
                        try
                        {
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDetailLevels, gameRef, TypedValue.Null);
                            DisposeAutoSimScope(scope);
                            onDone(true, null);
                        }
                        catch (Exception ex)
                        {
                            DisposeAutoSimScope(scope);
                            onDone(false, ex.Message);
                        }
                    });
                });
        }

        private void HandleSimDetailLevels(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string mode = (dict.GetValueOrDefault("mode") ?? "").Trim().ToLowerInvariant();

            if (mode == "turbo")
            {
                CaptureLiveSimSnapshot(false, (snap, _) =>
                {
                    if (!_autoPilotTurboActive && snap != null)
                    {
                        _savedClubDetailLevel = snap.ClubDetailLevel;
                        _savedIntlDetailLevel = snap.IntlDetailLevel;
                    }
                    SetDetailLevelsCore(1, 1, (ok, sErr) =>
                    {
                        if (ok)
                        {
                            _autoPilotTurboActive = true;
                            AppendAutoSimLog("action", "Bật Turbo Sim Detail Level", "CLB & ĐTQG → Tối thiểu (1)");
                            onDone($"{{\"ok\":true,\"turboActive\":true,\"club\":1,\"intl\":1,\"savedClub\":{MiniJson.Num(_savedClubDetailLevel)},\"savedIntl\":{MiniJson.Num(_savedIntlDetailLevel)}}}");
                        }
                        else onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sErr ?? "Failed")}}}");
                    });
                });
                return;
            }

            if (mode == "restore")
            {
                int rc = _savedClubDetailLevel >= 1 && _savedClubDetailLevel <= 5 ? _savedClubDetailLevel : 2;
                int ri = _savedIntlDetailLevel >= 1 && _savedIntlDetailLevel <= 5 ? _savedIntlDetailLevel : 2;
                SetDetailLevelsCore(rc, ri, (ok, sErr) =>
                {
                    if (ok)
                    {
                        _autoPilotTurboActive = false;
                        AppendAutoSimLog("action", "Khôi phục Detail Level", $"CLB={rc}, ĐTQG={ri}");
                        onDone($"{{\"ok\":true,\"turboActive\":false,\"club\":{MiniJson.Num(rc)},\"intl\":{MiniJson.Num(ri)}}}");
                    }
                    else onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sErr ?? "Failed")}}}");
                });
                return;
            }

            int cl = AutoSimHelper.ParseInt(dict, "clubLevel", 2, 1, 5);
            int il = AutoSimHelper.ParseInt(dict, "intlLevel", 2, 1, 5);
            SetDetailLevelsCore(cl, il, (ok, sErr) =>
            {
                if (ok)
                {
                    _autoPilotTurboActive = cl == 1 && il == 1;
                    onDone($"{{\"ok\":true,\"turboActive\":{(_autoPilotTurboActive ? "true" : "false")},\"club\":{MiniJson.Num(cl)},\"intl\":{MiniJson.Num(il)}}}");
                }
                else onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sErr ?? "Failed")}}}");
            });
        }

        // ==================== POST /api/sim/responsibilities ====================
        private void HandleSimResponsibilities(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string op = AutoSimHelper.NormalizeChoice(dict.GetValueOrDefault("op"), "delegate_all", "delegate_all", "take_control_all", "assign_training_staff");

            EnsureContextRefsThen(() =>
            {
                var clubRef = _cachedClubRef ?? _cachedTeamRef;
                if (clubRef == null) { onDone("{\"ok\":false,\"error\":\"Club reference unavailable\"}"); return; }

                if (op == "assign_training_staff")
                {
                    ResolveSubRefAndSendEvent(_cachedTeamRef ?? clubRef, new[] { "TeamTraining", "Training" }, InteropEventIDs.EventFmxAssistantAssignCoaches, TypedValue.Null, "assign_coaches", _ =>
                    {
                        ResolveSubRefAndSendEvent(_cachedTeamRef ?? clubRef, new[] { "TeamTraining", "Training" }, InteropEventIDs.EventFmxAssistantAssignIndividualTraining, TypedValue.Null, "assign_indiv", __ =>
                        {
                            AppendAutoSimLog("action", "BHL tự phân công Tập luyện", "HLV + Bài tập cá nhân");
                            onDone("{\"ok\":true,\"op\":\"assign_training_staff\"}");
                        });
                    });
                    return;
                }

                BindObjPropsWithContext(clubRef, new List<string> { "TeamSettingsEditSession" }, 380, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
                {
                    var tsRef = AsLiveRef(vals.GetValueOrDefault("TeamSettingsEditSession")) ?? clubRef;
                    var ev = op == "delegate_all"
                        ? InteropEventIDs.EventFmxResponsibilityGroupDelegateRecommended
                        : InteropEventIDs.EventFmxResponsibilityGroupTakeControl;
                    try
                    {
                        _interop.SendEvent((uint)ev, tsRef, TypedValue.Null);
                        RunDelayed(120, () =>
                        {
                            try { _interop.SendEvent((uint)InteropEventIDs.EventFmxResponsibilitySettingsChangeConfirm, tsRef, TypedValue.Null); } catch { }
                            AppendAutoSimLog("action", op == "delegate_all" ? "Ủy quyền việc vặt cho BHL" : "Thu hồi quyền điều hành CLB", ev.ToString());
                            onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)},\"event\":{MiniJson.Esc(ev.ToString())}}}");
                        });
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            });
        }

        // ==================== POST /api/sim/live-match-assist ====================
        private void HandleSimLiveMatchAssist(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string op = AutoSimHelper.NormalizeChoice(
                dict.GetValueOrDefault("op"),
                "turbo_commentary",
                "turbo_commentary", "skip_cutscene", "skip_replay", "hand_over_talk", "dugout_confirm", "dugout_dismiss", "match_continue", "pause_match");

            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }
            var target = _cachedTeamRef ?? gameRef;
            if (target == null) { onDone("{\"ok\":false,\"error\":\"Game context unavailable\"}"); return; }

            try
            {
                switch (op)
                {
                    case "turbo_commentary":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxHighlightModeChanged, gameRef ?? target, TypedValue.Create((int)MatchHighlightMode.OnlyCommentary));
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxHighlightSpeedChanged, gameRef ?? target, TypedValue.Create(1.0f));
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxBetweenHighlightSpeedChanged, gameRef ?? target, TypedValue.Create(1.0f));
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSkipCutscene, gameRef ?? target, TypedValue.Null);
                        break;
                    case "skip_cutscene":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSkipCutscene, gameRef ?? target, TypedValue.Null);
                        break;
                    case "skip_replay":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSkipReplay, gameRef ?? target, TypedValue.Null);
                        break;
                    case "hand_over_talk":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxTeamTalkHandOver, target, TypedValue.Null);
                        break;
                    case "dugout_confirm":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxMatchDugoutConfirmEvent, target, TypedValue.Null);
                        break;
                    case "dugout_dismiss":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxMatchDugoutDismissEvent, target, TypedValue.Null);
                        break;
                    case "match_continue":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxMatchContinue, gameRef ?? target, TypedValue.Null);
                        break;
                    case "pause_match":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxPauseMatch, gameRef ?? target, TypedValue.Null);
                        break;
                }
                AppendAutoSimLog("action", "Live Match Assist", op);
                onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(op)}}}");
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        private void ReadFreshPriorityNewsButtons(Action<InteropReference, List<NewsResponseButton>> onDone)
        {
            EnsureContextRefsThen(() =>
            {
                if (_cachedMgrRef == null)
                {
                    onDone(null, null);
                    return;
                }

                var mgrProps = new List<string> { "HumanPortalNextPriorityMessage", "HumanPortalCurrentMessageToOpen" };
                BindObjPropsWithContext(_cachedMgrRef, mgrProps, 300, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (mv, _) =>
                {
                    var newsRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalNextPriorityMessage"))
                        ?? AsLiveRef(mv.GetValueOrDefault("HumanPortalCurrentMessageToOpen"));
                    if (newsRef == null)
                    {
                        onDone(null, null);
                        return;
                    }

                    BindObjPropsWithContext(newsRef, new List<string> { "SpeakTo" }, 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (nv, __) =>
                    {
                        var speakToRef = AsLiveRef(nv.GetValueOrDefault("SpeakTo"));
                        if (speakToRef == null)
                        {
                            onDone(newsRef, null);
                            return;
                        }

                        BindObjPropsWithContext(speakToRef, new List<string> { "Actions", "HasActions" }, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (sv, ___) =>
                        {
                            List<NewsResponseButton> btns = null;
                            try
                            {
                                btns = ExtractNewsResponseButtonsFromSpeakTo(sv.GetValueOrDefault("Actions"));
                                if (btns != null && btns.Count > 0)
                                {
                                    _lastMustRespondNewsRef = newsRef;
                                    _lastMustRespondNewsButtons = btns;
                                }
                            }
                            catch { }
                            onDone(newsRef, btns);
                        });
                    });
                });
            });
        }

        private void EnsurePriorityNewsButtonsThen(Action<InteropReference, List<NewsResponseButton>> onReady)
        {
            if (_lastMustRespondNewsRef != null && _lastMustRespondNewsButtons != null && _lastMustRespondNewsButtons.Count > 0)
            {
                onReady(_lastMustRespondNewsRef, _lastMustRespondNewsButtons);
                return;
            }

            ReadFreshPriorityNewsButtons((freshRef, freshBtns) =>
            {
                onReady(freshRef ?? _lastMustRespondNewsRef, freshBtns ?? _lastMustRespondNewsButtons);
            });
        }

        /// <summary>
        /// Attempts to resolve the active Must-Respond Priority News item by selecting and clicking one of its native
        /// SpeakTo.Actions buttons via EventFmxNewsResponseAction (27). Calls onNotMatched if no matching button exists.
        /// </summary>
        private void TryRespondPriorityNewsBySelector(
            Func<IReadOnlyList<string>, int> selector,
            Action<string> onResponded,
            Action<string> onFailed,
            Action onNotMatched)
        {
            EnsurePriorityNewsButtonsThen((nRef, btns) =>
            {
                if (nRef == null || btns == null || btns.Count == 0)
                {
                    onNotMatched();
                    return;
                }

                var texts = new List<string>(btns.Count);
                for (int i = 0; i < btns.Count; i++)
                    texts.Add((btns[i].Title ?? "") + " " + (btns[i].SubTitle ?? ""));

                int chosen = selector(texts);
                if (chosen < 0 || chosen >= btns.Count)
                {
                    onNotMatched();
                    return;
                }

                ExecuteNewsResponseCore(nRef, btns[chosen], (ok, title, errMsg) =>
                {
                    if (ok) onResponded(title);
                    else onFailed(errMsg ?? "Không gửi được phản hồi tin nhắn.");
                });
            });
        }

        // ==================== POST /api/sim/resolve-task ====================
        private void ResolveSimTaskCore(string taskKind, string policyOverride, AutoSimConfig cfg, string continueState, Action<bool, string, string> onDone)
        {
            string kind = (taskKind ?? "").Trim().ToLowerInvariant();
            cfg = cfg ?? _autoPilotConfig ?? new AutoSimConfig();

            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }

            switch (kind)
            {
                case "injury_treatment":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.InjuryTreatmentPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Xử lý chấn thương đang đặt Tạm dừng."); return; }

                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectInjuryTreatmentButtonIndex(texts, pol),
                        title => onDone(true, $"Xử lý chấn thương ({pol}): {title}", null),
                        errMsg => onDone(false, "injury_respond_failed", errMsg),
                        () => onDone(false, "no_matching_injury_option", $"Không tìm thấy phương án điều trị phù hợp ({pol})."));
                    return;
                }
                case "press_conference":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.PressPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Họp báo đang đặt Tạm dừng."); return; }

                    // 1) Most FM27 pre/post-match press invitations arrive as a NeedAction Priority News item with
                    //    native SpeakTo.Actions buttons (e.g. "Cử trợ lý" / "Send Assistant"). Click the real button first!
                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectPressConferenceButtonIndex(texts, pol),
                        title => onDone(true, $"Họp báo ({pol}): {title}", null),
                        errMsg => onDone(false, "press_respond_failed", errMsg),
                        () =>
                        {
                            // 2) Fallback ONLY when already inside an active live PressConferenceEditSession (fallbackToRoot=false so we never fake a no-op!)
                            var ev = pol == "no_comment" ? InteropEventIDs.EventFmxPressConferenceNoComment
                                : pol == "early_exit" ? InteropEventIDs.EventFmxPressConferenceEarlyExit
                                : InteropEventIDs.EventFmxPressConferenceSendAssistant;
                            ResolveSubRefAndSendEvent(_cachedMgrRef ?? gameRef, new[] { "PressConferenceEditSession" }, ev, TypedValue.Null, "press_resolve", resp =>
                            {
                                if (ResponseJsonIsOk(resp)) onDone(true, $"Họp báo ({ev})", null);
                                else onDone(false, "press_failed", "Không tìm thấy nút Cử trợ lý hoặc phiên họp báo đang mở.");
                            }, false);
                        });
                    return;
                }
                case "squad_numbers":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.SquadNumbersPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Số áo đang đặt Tạm dừng."); return; }
                    var teamRef = _cachedTeamRef ?? _cachedClubRef ?? gameRef;
                    ResolveSubRefAndSendEvent(teamRef, new[] { "SquadNumbersEditSession" }, InteropEventIDs.EventFmxNumberAllPlayers, TypedValue.Null, "number_all", resp1 =>
                    {
                        if (!ResponseJsonIsOk(resp1)) { onDone(false, "numbers_failed", "Không thể mở phiên đánh số áo."); return; }
                        RunDelayed(200, () =>
                        {
                            ResolveSubRefAndSendEvent(teamRef, new[] { "SquadNumbersEditSession" }, InteropEventIDs.EventFmxConfirmChanges, TypedValue.Null, "confirm_numbers", resp2 =>
                            {
                                if (ResponseJsonIsOk(resp2)) onDone(true, "Tự đánh số áo & Xác nhận", null);
                                else onDone(false, "numbers_confirm_failed", "Đã cấp số áo nhưng không xác nhận được.");
                            }, true);
                        });
                    }, true);
                    return;
                }
                case "squad_registration":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.RegistrationPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Đăng ký đội hình đang đặt Tạm dừng."); return; }
                    var teamRef = _cachedTeamRef ?? _cachedClubRef ?? gameRef;
                    BindObjPropsWithContext(teamRef, new List<string> { "NextSquadRegistration" }, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tv, _) =>
                    {
                        var regRef = AsLiveRef(tv.GetValueOrDefault("NextSquadRegistration")) ?? teamRef;
                        try { _interop.SendEvent((uint)InteropEventIDs.EventFmxAutoSelect, regRef, TypedValue.Null); } catch { }
                        RunDelayed(260, () =>
                        {
                            BindObjPropsWithContext(regRef, new List<string> { "CurrentlyMeetsRule", "CanConfirmChanges", "RuleWarningStrings" }, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (rv, __) =>
                            {
                                bool meets = TvToBool(rv.GetValueOrDefault("CurrentlyMeetsRule"));
                                bool canConf = TvToBool(rv.GetValueOrDefault("CanConfirmChanges"));
                                string warn = MiniJson.CleanRichText(TvToStr(rv.GetValueOrDefault("RuleWarningStrings")));
                                if (!meets && !canConf)
                                {
                                    onDone(false, "registration_rule_violation", string.IsNullOrEmpty(warn) ? "Không thỏa quy định đăng ký giải (thiếu Home-Grown / quá số lượng)." : warn);
                                    return;
                                }
                                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmChanges, regRef, TypedValue.Null); } catch { }
                                onDone(true, "Trợ lý tự đăng ký giải đấu & Xác nhận", null);
                            });
                        });
                    });
                    return;
                }
                case "cup_draw":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.CupDrawPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Bốc thăm Cúp đang đặt Tạm dừng."); return; }
                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxDrawAllTeams, gameRef ?? _cachedMgrRef, TypedValue.Null); } catch { }
                    onDone(true, "Tự bốc thăm hết bảng/cặp đấu", null);
                    return;
                }
                case "team_talk":
                {
                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxTeamTalkHandOver, _cachedTeamRef ?? gameRef, TypedValue.Null); } catch { }
                    RunDelayed(140, () =>
                    {
                        try { _interop.SendEvent((uint)InteropEventIDs.EventFmxTeamTalkProcessTalk, _cachedTeamRef ?? gameRef, TypedValue.Null); } catch { }
                        onDone(true, "Giao Team Talk cho Trợ lý", null);
                    });
                    return;
                }
                case "post_match":
                {
                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxMatchContinue, gameRef ?? _cachedTeamRef, TypedValue.Null); } catch { }
                    RunDelayed(120, () =>
                    {
                        DispatchNativeContinueCore(false, false, out _, out _);
                        onDone(true, "Qua màn sau trận đấu", null);
                    });
                    return;
                }
                case "forced_screen":
                {
                    // Proven live on FM27 (Fixtures / "Lịch thi đấu Hôm nay" & all Forced Screens):
                    // Calling ContinueManagerModule.ProcessCurrentContinueFlowState natively clears the forced screen
                    // and transitions ContinueState -> CanContinue in a single tick.
                    // Sending ONLY EventFmxRemove*ForcedScreen before Continue leaves Fixtures stuck!
                    string fsLabel = AutoSimHelper.FormatForcedScreenLabel(continueState);
                    bool contOk = DispatchNativeContinueCore(false, false, out string contMethod, out string contErr);
                    if (AutoSimHelper.TryGetForcedScreenEvent(continueState, out var fsEv))
                    {
                        // Also dispatch remove event cleanly as backup once FM27 processes the continue flow
                        RunDelayed(140, () =>
                        {
                            try { _interop.SendEvent((uint)fsEv, gameRef ?? _cachedMgrRef, TypedValue.Null); } catch { }
                        });
                    }
                    if (contOk)
                        onDone(true, $"Qua màn hình {fsLabel} ({continueState})", null);
                    else
                        onDone(false, "forced_screen_failed", contErr ?? $"Không thể vượt qua màn hình {fsLabel}.");
                    return;
                }
                case "advice":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.AdvicePolicy;
                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectAdviceButtonIndex(texts, pol),
                        title => onDone(true, $"Cố vấn BHL ({pol}): {title}", null),
                        errMsg => onDone(false, "advice_respond_failed", errMsg),
                        () =>
                        {
                            if (pol == "apply_all")
                            {
                                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxApplyAllAdvice, _cachedClubRef ?? gameRef, TypedValue.Null); } catch { }
                                onDone(true, "Áp dụng toàn bộ Cố vấn BHL", null);
                            }
                            else if (pol == "acknowledge")
                            {
                                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxAcknowledgeAllAdvice, _cachedClubRef ?? gameRef, TypedValue.Null); } catch { }
                                onDone(true, "Xác nhận toàn bộ Cố vấn BHL", null);
                            }
                            else
                            {
                                DispatchNativeContinueCore(false, false, out _, out _);
                                onDone(true, "Bỏ qua Cố vấn BHL", null);
                            }
                        });
                    return;
                }
                case "captain_selection":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.CaptainPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Đội trưởng đang đặt Tạm dừng."); return; }
                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectCaptainButtonIndex(texts, pol),
                        title => onDone(true, $"Chọn Đội trưởng / Đội phó: {title}", null),
                        errMsg => onDone(false, "captain_respond_failed", errMsg),
                        () =>
                        {
                            ResolveSubRefAndSendEvent(_cachedTeamRef ?? gameRef, new[] { "SetPieces", "SetPiece" }, InteropEventIDs.EventFmxCaptainQuickPick, TypedValue.Null, "captain_pick", resp =>
                            {
                                if (ResponseJsonIsOk(resp)) onDone(true, "Tự chọn Đội trưởng / Đội phó (Quick Pick)", null);
                                else onDone(false, "captain_failed", "Không thể tự chọn Đội trưởng lúc này.");
                            }, true);
                        });
                    return;
                }
                case "win_bonus":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.BonusPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Chính sách Thưởng tập thể đang đặt Tạm dừng."); return; }
                    var leagueEv = pol == "high" ? InteropEventIDs.EventFmxCollectiveLeagueBonusHigh : pol == "low" ? InteropEventIDs.EventFmxCollectiveLeagueBonusLow : InteropEventIDs.EventFmxCollectiveLeagueBonusNormal;
                    var cupEv = pol == "high" ? InteropEventIDs.EventFmxCollectiveCupBonusHigh : pol == "low" ? InteropEventIDs.EventFmxCollectiveCupBonusLow : InteropEventIDs.EventFmxCollectiveCupBonusNormal;
                    var contEv = pol == "high" ? InteropEventIDs.EventFmxCollectiveContinentalBonusHigh : pol == "low" ? InteropEventIDs.EventFmxCollectiveContinentalBonusLow : InteropEventIDs.EventFmxCollectiveContinentalBonusNormal;
                    var target = _cachedClubRef ?? _cachedTeamRef ?? gameRef;
                    ResolveSubRefAndSendEvent(target, new[] { "ClubCollectiveWinBonus" }, leagueEv, TypedValue.Null, "bonus_l", _ =>
                    {
                        ResolveSubRefAndSendEvent(target, new[] { "ClubCollectiveWinBonus" }, cupEv, TypedValue.Null, "bonus_c", __ =>
                        {
                            ResolveSubRefAndSendEvent(target, new[] { "ClubCollectiveWinBonus" }, contEv, TypedValue.Null, "bonus_cont", ___ =>
                            {
                                onDone(true, $"Chọn mức thưởng tập thể ({pol})", null);
                            }, true);
                        }, true);
                    }, true);
                    return;
                }
                case "transfer_offer":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.TransferOfferPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Có đề nghị chuyển nhượng mới cần bạn quyết định."); return; }
                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectTransferOfferButtonIndex(texts, pol),
                        title => onDone(true, $"Đề nghị chuyển nhượng ({pol}): {title}", null),
                        errMsg => onDone(false, "transfer_respond_failed", errMsg),
                        () =>
                        {
                            var ev = pol == "delay_week" ? InteropEventIDs.EventFmxDelayForOneWeek : InteropEventIDs.EventFmxTransferCentreResponseCancelReject;
                            ResolveSubRefAndSendEvent(_cachedClubRef ?? gameRef, new[] { "TransferRoom", "TransferActivity" }, ev, TypedValue.Null, "transfer_resp", resp =>
                            {
                                if (ResponseJsonIsOk(resp))
                                    onDone(true, pol == "delay_week" ? "Hoãn đề nghị chuyển nhượng 1 tuần" : "Từ chối đề nghị chuyển nhượng", null);
                                else
                                    onDone(false, "transfer_failed", "Không thể xử lý đề nghị chuyển nhượng từ xa.");
                            }, false);
                        });
                    return;
                }
                case "contract_expiring":
                {
                    string pol = !string.IsNullOrEmpty(policyOverride) ? policyOverride : cfg.ExpiringContractPolicy;
                    if (pol == "pause") { onDone(false, "pause_requested", "Có cầu thủ sắp hết hợp đồng cần xử lý."); return; }
                    TryRespondPriorityNewsBySelector(
                        texts => AutoSimHelper.SelectContractExpiringButtonIndex(texts, pol),
                        title => onDone(true, $"Hợp đồng sắp hết hạn ({pol}): {title}", null),
                        errMsg => onDone(false, "contract_respond_failed", errMsg),
                        () =>
                        {
                            if (pol == "dof_negotiate")
                            {
                                ResolveSubRefAndSendEvent(_cachedClubRef ?? gameRef, new[] { "ContractExpiresSoon" }, InteropEventIDs.EventFmxSetDofToNegotiateContract, TypedValue.Null, "dof_contract", resp =>
                                {
                                    if (ResponseJsonIsOk(resp)) onDone(true, "Giao Giám đốc thể thao (DoF) gia hạn HĐ", null);
                                    else onDone(false, "dof_failed", "Không thể giao DoF gia hạn lúc này.");
                                }, false);
                            }
                            else
                            {
                                DispatchNativeContinueCore(false, false, out _, out _);
                                onDone(true, "Bỏ qua nhắc nhở hết hạn HĐ", null);
                            }
                        });
                    return;
                }
                case "holiday_1day":
                {
                    ExecuteGoOnHolidayCore(3, "", 1, true, true, cfg.HolidayOnlySellListed, cfg.HolidayTransferOffersType, false, 0, (ok, used, hErr) =>
                    {
                        if (ok)
                        {
                            _autoPilotHolidayBypassActive = true;
                            onDone(true, "Bật Go on Holiday 1 ngày để vượt qua Must-Respond phức tạp", null);
                        }
                        else onDone(false, "holiday_bypass_failed", hErr ?? "Không thể bật Holiday 1 ngày");
                    });
                    return;
                }
                default:
                    onDone(false, "unsupported_task", $"Chưa có luật tự động cho loại tác vụ '{kind}'.");
                    return;
            }
        }

        // ==================== POST /api/sim/news-respond ====================
        private void ExecuteNewsResponseCore(InteropReference newsRef, NewsResponseButton btn, Action<bool, string, string> onDone)
        {
            if (_readOnlyMode) { onDone(false, "", "Chế độ Chỉ Đọc đang bật."); return; }
            if (newsRef == null || btn == null) { onDone(false, "", "Không tìm thấy tin nhắn hoặc nút phản hồi hợp lệ."); return; }
            try
            {
                var dyn = new DynamicReference();
                dyn[Cc("zcpV")] = btn.RawResponseIdTv ?? TypedValue.Create((sbyte)btn.ResponseId);
                dyn[Cc("sf3p")] = btn.RawResponseValueTv ?? TypedValue.Create((int)btn.ResponseValue);
                _interop.SendEvent((uint)InteropEventIDs.EventFmxNewsResponseAction, newsRef, TypedValue.Create(dyn));
                Plugin.WriteLog($"[AutoSim] Sent EventFmxNewsResponseAction (respId={btn.ResponseId}, respVal={btn.ResponseValue}, title='{btn.Title}')");

                // Clear cached snapshot & stale refs/buttons so next poll reflects post-response FM27 state immediately
                _lastSimSnapshot = null;
                _lastSimSnapshotMs = 0L;
                _lastMustRespondNewsRef = null;
                _lastMustRespondNewsButtons = null;

                RunDelayed(350, () => onDone(true, btn.Title, null));
            }
            catch (Exception ex)
            {
                onDone(false, "", ex.Message);
            }
        }

        private void HandleSimNewsRespond(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            int buttonIndex = AutoSimHelper.ParseInt(dict, "buttonIndex", -1, -1, 32);
            bool hasRespId = dict.ContainsKey("responseId");
            int reqRespId = AutoSimHelper.ParseInt(dict, "responseId", -1, -128, 100000);
            long reqRespVal = 0;
            bool hasRespVal = dict.TryGetValue("responseValue", out string rvRaw)
                && long.TryParse((rvRaw ?? "").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out reqRespVal);
            bool resumeAfter = AutoSimHelper.ParseBool(dict, "resumeAutoPilot", false);

            Action<InteropReference, List<NewsResponseButton>> runRespond = (nRef, btns) =>
            {
                if (nRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Không tìm thấy tin nhắn Cần phản hồi đang mở trong FM27.\"}");
                    return;
                }
                NewsResponseButton chosen = null;
                if (btns != null && btns.Count > 0)
                {
                    if (buttonIndex >= 0 && buttonIndex < btns.Count)
                        chosen = btns[buttonIndex];
                    else if (hasRespId && hasRespVal)
                    {
                        for (int i = 0; i < btns.Count; i++)
                        {
                            if (btns[i].ResponseId == reqRespId && btns[i].ResponseValue == reqRespVal)
                            {
                                chosen = btns[i];
                                break;
                            }
                        }
                    }
                }
                if (chosen == null && hasRespId && hasRespVal)
                {
                    chosen = new NewsResponseButton
                    {
                        Index = buttonIndex >= 0 ? buttonIndex : 0,
                        Title = $"Phản hồi #{reqRespId}:{reqRespVal}",
                        ResponseId = reqRespId,
                        ResponseValue = reqRespVal,
                    };
                }
                if (chosen == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Không tìm thấy nút phản hồi khớp với lựa chọn.\"}");
                    return;
                }

                ExecuteNewsResponseCore(nRef, chosen, (ok, title, rErr) =>
                {
                    if (!ok)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Không thể gửi phản hồi tin nhắn.")}}}");
                        return;
                    }
                    AppendAutoSimLog("task", "Phản hồi tin nhắn từ Studio", title);
                    bool resumed = false;
                    if (resumeAfter && (_autoPilotPaused || _autoPilotStatus == "waiting_user"))
                    {
                        _autoPilotRunning = true;
                        _autoPilotPaused = false;
                        _autoPilotStatus = "running";
                        _autoPilotWaitingKind = "";
                        _autoPilotWaitingTitle = "";
                        _autoPilotLastBlockedSignature = "";
                        _autoPilotSameBlockCount = 0;
                        _autoPilotStuckContinueCount = 0;
                        _autoPilotDisabledWaitCount = 0;
                        _autoPilotStepInFlight = false;
                        resumed = true;
                        AppendAutoSimLog("info", "Tự động tiếp tục Auto-Sim", "Sau khi bạn chọn phản hồi ngay trên Studio");
                    }
                    onDone($"{{\"ok\":true,\"summary\":{MiniJson.Esc(title)},\"resumed\":{(resumed ? "true" : "false")}}}");
                });
            };

            if (_lastMustRespondNewsRef != null && _lastMustRespondNewsButtons != null && _lastMustRespondNewsButtons.Count > 0)
            {
                runRespond(_lastMustRespondNewsRef, _lastMustRespondNewsButtons);
            }
            else
            {
                CaptureLiveSimSnapshot(false, (snapNow, _) =>
                {
                    var snapBtns = snapNow?.ImmediateTaskButtons;
                    if (_lastMustRespondNewsRef != null && snapBtns != null && snapBtns.Count > 0)
                    {
                        runRespond(_lastMustRespondNewsRef, snapBtns);
                        return;
                    }
                    ReadFreshPriorityNewsButtons((freshRef, freshBtns) =>
                    {
                        runRespond(freshRef ?? _lastMustRespondNewsRef, freshBtns ?? _lastMustRespondNewsButtons);
                    });
                });
            }
        }

        private void HandleSimResolveTask(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            string kind = (dict.GetValueOrDefault("kind") ?? dict.GetValueOrDefault("task") ?? "").Trim();
            string policy = (dict.GetValueOrDefault("policy") ?? "").Trim();
            string state = (dict.GetValueOrDefault("continueState") ?? "").Trim();

            ResolveSimTaskCore(kind, policy, _autoPilotConfig, state, (ok, summary, rErr) =>
            {
                if (ok)
                {
                    AppendAutoSimLog("task", "Đã xử lý tác vụ", summary);
                    onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(kind)},\"summary\":{MiniJson.Esc(summary)}}}");
                }
                else
                {
                    onDone($"{{\"ok\":false,\"kind\":{MiniJson.Esc(kind)},\"code\":{MiniJson.Esc(summary)},\"error\":{MiniJson.Esc(rErr ?? "Resolve failed")}}}");
                }
            });
        }

        // ==================== Auto-Pilot State Machine (Start / Pause / Resume / Stop / Tick) ====================
        private void HandleSimAutoPilotStart(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }
            var dict = MiniJson.ParseFlatObject(body ?? "");
            var cfg = AutoSimHelper.ParseConfig(dict, _cachedGameDateIso);

            if (cfg.StopMode == "date")
            {
                if (string.IsNullOrEmpty(cfg.TargetDate))
                {
                    onDone("{\"ok\":false,\"error\":\"Vui lòng chọn ngày dừng hợp lệ (YYYY-MM-DD).\"}");
                    return;
                }
                if (!string.IsNullOrEmpty(_cachedGameDateIso) && AutoSimHelper.IsDateAtOrPast(_cachedGameDateIso, cfg.TargetDate))
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Ngày dừng ({cfg.TargetDate}) phải lớn hơn ngày hiện tại trong game ({_cachedGameDateIso}).")}}}");
                    return;
                }
            }

            int myGen = Interlocked.Increment(ref _autoPilotRunGen);
            _autoPilotConfig = cfg;
            _autoPilotStartSaveGuid = _saveGuid;
            _autoPilotStartDate = _cachedGameDateIso ?? "";
            _autoPilotLastDate = _autoPilotStartDate;
            _autoPilotLastMatchDate = "";
            _autoPilotStartTickMs = Environment.TickCount64;
            _autoPilotDaysAdvanced = 0;
            _autoPilotMatchesSimulated = 0;
            _autoPilotTasksResolved = 0;
            _autoPilotMatchesSinceSave = 0;
            _autoPilotPendingMatch = false;
            _autoPilotPendingMatchOpponent = "";
            _autoPilotPendingMatchComp = "";
            _autoPilotSubmitRetryCount = 0;
            _autoPilotSubmitRetrySig = "";
            _autoPilotStuckContinueCount = 0;
            _autoPilotWaitingKind = "";
            _autoPilotWaitingTitle = "";
            _autoPilotLastBlockedSignature = "";
            _autoPilotSameBlockCount = 0;
            _autoPilotHolidayBypassActive = false;
            _autoPilotStartedHoliday = false;
            _autoPilotSawHolidayTrue = false;
            _autoPilotStopReason = "";
            _autoPilotPaused = false;
            _autoPilotStepInFlight = false;
            _autoPilotLastTickMs = 0L;
            _autoPilotKnownInjuredUids.Clear();

            Action launchEngine = () =>
            {
                if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;

                if (cfg.Mode == "holiday")
                {
                    int rType = 4; // ReturnOnDate
                    if (cfg.StopMode == "next_match_before") rType = 5;      // ReturnNextMatchSquadSelection
                    else if (cfg.StopMode == "next_match_after") rType = 2;  // ReturnNextMatch
                    else if (cfg.StopMode == "days") rType = 3;              // ReturnAfterDays
                    else if (cfg.StopMode == "indefinite") rType = 6;        // Indefinitely

                    ExecuteGoOnHolidayCore(
                        rType,
                        cfg.TargetDate,
                        cfg.TargetDays,
                        cfg.HolidayUseCurrentTactics,
                        cfg.HolidayUseTeamSelection,
                        cfg.HolidayOnlySellListed,
                        cfg.HolidayTransferOffersType,
                        cfg.HolidayApplyForJobs,
                        cfg.HolidayApplyForJobsOption,
                        (ok, used, hErr) =>
                        {
                            if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                            if (!ok)
                            {
                                _autoPilotRunning = false;
                                _autoPilotStatus = "error";
                                _autoPilotStopReason = hErr ?? "Không thể bật Go on Holiday";
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(_autoPilotStopReason)}}}");
                                return;
                            }
                            _autoPilotStartedHoliday = true;
                            _autoPilotRunning = true;
                            _autoPilotStatus = "running";
                            AppendAutoSimLog("info", "Auto-Sim (Go on Holiday Pro) bắt đầu", $"Mốc: {cfg.StopMode} {cfg.TargetDate}");
                            onDone($"{{\"ok\":true,\"autoPilot\":{BuildAutoPilotSnapshotJson()}}}");
                        });
                    return;
                }

                // Baseline existing injured players when StopOnKeyInjury is enabled so we only alert on NEW injuries!
                Action startPilotNow = () =>
                {
                    if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                    _autoPilotRunning = true;
                    _autoPilotStatus = "running";
                    AppendAutoSimLog("info", "Auto-Pilot Thông minh bắt đầu", $"Mốc: {cfg.StopMode}" + (!string.IsNullOrEmpty(cfg.TargetDate) ? $" ({cfg.TargetDate})" : ""));
                    onDone($"{{\"ok\":true,\"autoPilot\":{BuildAutoPilotSnapshotJson()}}}");
                };

                if (cfg.StopOnKeyInjury)
                    ScanSquadKeyInjuries(cfg.KeyPlayerMinCa, true, _ => startPilotNow());
                else
                    startPilotNow();
            };

            Action maybeTurboThenLaunch = () =>
            {
                if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                if (!cfg.TurboDetailLevels) { launchEngine(); return; }
                CaptureLiveSimSnapshot(false, (snap, _) =>
                {
                    if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                    if (!_autoPilotTurboActive && snap != null)
                    {
                        _savedClubDetailLevel = snap.ClubDetailLevel;
                        _savedIntlDetailLevel = snap.IntlDetailLevel;
                    }
                    SetDetailLevelsCore(1, 1, (ok, _) =>
                    {
                        if (ok)
                        {
                            _autoPilotTurboActive = true;
                            AppendAutoSimLog("action", "Turbo Sim: Hạ Detail Level xuống Tối thiểu", "Sẽ tự khôi phục khi hoàn tất");
                        }
                        launchEngine();
                    });
                });
            };

            if (cfg.AutoSaveBeforeStart)
            {
                try
                {
                    InteropReference gameRef = GameReference.Instance;
                    if (gameRef != null)
                    {
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSaveGame, gameRef, TypedValue.Null);
                        _autoPilotSaveCooldownUntilMs = Environment.TickCount64 + 6500L;
                        AppendAutoSimLog("action", "Auto-Save Checkpoint trước khi chạy", "Lưu an toàn trước khi mô phỏng");
                    }
                }
                catch { }
                RunDelayed(1500, maybeTurboThenLaunch);
            }
            else
            {
                maybeTurboThenLaunch();
            }
        }

        private void StopAutoPilotInternal(string status, string reason, bool sendBreak)
        {
            Interlocked.Increment(ref _autoPilotRunGen);
            bool wasStartedHoliday = _autoPilotStartedHoliday || _autoPilotHolidayBypassActive;
            _autoPilotRunning = false;
            _autoPilotPaused = false;
            _autoPilotStepInFlight = false;
            _autoPilotStatus = status ?? "stopped";
            _autoPilotStopReason = reason ?? "";
            _autoPilotWaitingKind = "";
            _autoPilotWaitingTitle = "";
            _autoPilotHolidayBypassActive = false;
            _autoPilotStartedHoliday = false;
            _autoPilotSawHolidayTrue = false;
            _autoPilotPendingMatch = false;

            AppendAutoSimLog("stop", status == "completed" ? "Auto-Sim hoàn tất" : "Auto-Sim đã dừng", _autoPilotStopReason);

            if (sendBreak)
            {
                if (wasStartedHoliday)
                    ExecuteReturnFromHolidayCore((_, __, ___) => { });
                DispatchNativeContinueCore(false, true, out _, out _);
            }

            if (_autoPilotTurboActive)
            {
                int rc = _savedClubDetailLevel >= 1 && _savedClubDetailLevel <= 5 ? _savedClubDetailLevel : 2;
                int ri = _savedIntlDetailLevel >= 1 && _savedIntlDetailLevel <= 5 ? _savedIntlDetailLevel : 2;
                _autoPilotTurboActive = false;
                SetDetailLevelsCore(rc, ri, (ok, _) =>
                {
                    if (ok) AppendAutoSimLog("action", "Khôi phục Detail Level ban đầu", $"CLB={rc}, ĐTQG={ri}");
                });
            }
        }

        private void HandleSimAutoPilotPause(Action<string> onDone)
        {
            if (_autoPilotRunning)
            {
                _autoPilotPaused = true;
                _autoPilotStatus = "paused";
                AppendAutoSimLog("info", "Tạm dừng Auto-Sim", "Người dùng bấm Tạm dừng");
            }
            onDone($"{{\"ok\":true,\"autoPilot\":{BuildAutoPilotSnapshotJson()}}}");
        }

        private void HandleSimAutoPilotResume(Action<string> onDone)
        {
            if (_autoPilotRunning || _autoPilotStatus == "paused" || _autoPilotStatus == "waiting_user")
            {
                _autoPilotRunning = true;
                _autoPilotPaused = false;
                _autoPilotStatus = "running";
                _autoPilotWaitingKind = "";
                _autoPilotWaitingTitle = "";
                _autoPilotLastBlockedSignature = "";
                _autoPilotSameBlockCount = 0;
                _autoPilotSubmitRetryCount = 0;
                _autoPilotStuckContinueCount = 0;
                _autoPilotDisabledWaitCount = 0;
                _autoPilotStepInFlight = false;
                _autoPilotStepStartedMs = 0L;
                AppendAutoSimLog("info", "Tiếp tục Auto-Sim", "Đang chạy tiếp...");
            }
            onDone($"{{\"ok\":true,\"autoPilot\":{BuildAutoPilotSnapshotJson()}}}");
        }

        private void HandleSimAutoPilotStop(string body, Action<string> onDone)
        {
            var dict = MiniJson.ParseFlatObject(body ?? "");
            bool sendBreak = AutoSimHelper.ParseBool(dict, "breakProcessing", true);
            StopAutoPilotInternal("stopped", "Đã dừng theo yêu cầu của bạn.", sendBreak);
            onDone($"{{\"ok\":true,\"autoPilot\":{BuildAutoPilotSnapshotJson()}}}");
        }

        // Called every Unity frame from BridgeController.OnUpdate(), internally throttled to 750ms and serialized through NativeReadConcurrencyGate!
        private void TickAutoPilot()
        {
            if (!_autoPilotRunning || _autoPilotPaused)
                return;

            long nowMs = Environment.TickCount64;

            // Deadlock-proof watchdog: if an async IL2CPP callback drops during a scene/match transition,
            // recover _autoPilotStepInFlight cleanly after 15s so Auto-Pilot can NEVER freeze permanently!
            if (_autoPilotStepInFlight)
            {
                if (_autoPilotStepStartedMs > 0L && (nowMs - _autoPilotStepStartedMs) > AutoSimHelper.StepWatchdogTimeoutMs)
                {
                    Plugin.WriteLog($"[AutoSim] Watchdog recovered stuck step after {nowMs - _autoPilotStepStartedMs}ms");
                    DisposeAllAutoSimScopes();
                    _autoPilotStepInFlight = false;
                    _autoPilotStepStartedMs = 0L;
                }
                else
                {
                    return;
                }
            }

            if (nowMs - _autoPilotLastTickMs < 750L)
                return;
            if (nowMs < _autoPilotSaveCooldownUntilMs)
                return; // Wait cleanly while FM27 writes Auto-Save Checkpoint to disk
            _autoPilotLastTickMs = nowMs;

            // Fortress safety checks
            if (_readOnlyMode)
            {
                StopAutoPilotInternal("stopped", "Chế độ Chỉ Đọc (Read-Only Lock) đang bật — tự dừng an toàn.", true);
                return;
            }
            if (!_wasInSave || (_autoPilotStartSaveGuid != 0 && _saveGuid != _autoPilotStartSaveGuid))
            {
                StopAutoPilotInternal("stopped", "File save đã đổi hoặc thoát ra Main Menu — tự dừng an toàn.", false);
                return;
            }

            // 0.01ms ZERO-BIND FAST-PATH: check ContinueManagerModule directly BEFORE touching SI.Bindable!
            // Eliminates 100% of main-thread bind churn while FM27 is processing calendar days, saving, or on Holiday!
            var fastCm = TryFindContinueManager();
            if (fastCm != null)
            {
                bool fastBusy = false;
                bool fastIr = false;
                string fastState = "";
                try { fastBusy = fastCm.IsProcessing; } catch { }
                try { fastIr = fastCm.m_isProcessingInstantResult; } catch { }
                fastState = ReadContinueFlowStateName(fastCm);

                if (string.Equals(fastState, "NeedHumanManager", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fastState, "AddingHumanManager", StringComparison.OrdinalIgnoreCase))
                {
                    StopAutoPilotInternal("stopped", "Không còn HLV điều khiển (vừa bị sa thải hoặc đang thêm HLV mới) — tự dừng an toàn.", false);
                    return;
                }

                if (fastBusy || fastIr
                    || string.Equals(fastState, "Processing", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fastState, "Saving", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fastState, "NeedHumanManagerAndSaving", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fastState, "Waiting", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(fastState, "MatchLoading", StringComparison.OrdinalIgnoreCase))
                {
                    _autoPilotDisabledWaitCount = 0;
                    return; // Engine is actively simulating — let FM27 run at 100% native speed with ZERO bridge overhead!
                }

                if (string.Equals(fastState, "OnHoliday", StringComparison.OrdinalIgnoreCase))
                {
                    if (_autoPilotConfig.Mode == "holiday")
                    {
                        _autoPilotSawHolidayTrue = true;
                        return; // Native Holiday running at full C++ speed!
                    }
                    if (!_autoPilotHolidayBypassActive)
                        return;
                }

                if (string.Equals(fastState, "Disabled", StringComparison.OrdinalIgnoreCase))
                {
                    _autoPilotDisabledWaitCount++;
                    if (_autoPilotDisabledWaitCount > AutoSimHelper.MaxDisabledWaitTicks)
                    {
                        PauseForUser("disabled", "Nút Tiếp tục đang bị khóa tạm thời (Disabled) — hãy kiểm tra hộp thoại trong FM27.");
                    }
                    return;
                }
                _autoPilotDisabledWaitCount = 0;
            }

            if (_nativeReadGate != null && (_nativeReadGate.IsBusy || _nativeReadGate.QueuedCount > 0))
                return; // Yield cleanly to UI polls & user requests!

            int myGen = Volatile.Read(ref _autoPilotRunGen);
            _autoPilotStepInFlight = true;
            _autoPilotStepStartedMs = nowMs;

            Action<Action> executeTick = releaseGate =>
            {
                Action finishStep = () =>
                {
                    releaseGate?.Invoke();
                    if (Volatile.Read(ref _autoPilotRunGen) == myGen)
                    {
                        _autoPilotStepInFlight = false;
                        _autoPilotStepStartedMs = 0L;
                    }
                };

                try
                {
                    if (Volatile.Read(ref _autoPilotRunGen) != myGen || !_autoPilotRunning || _autoPilotPaused)
                    {
                        finishStep();
                        return;
                    }

                    CaptureLiveSimSnapshot(false, (snap, err) =>
                    {
                        // Release NativeReadConcurrencyGate immediately after reading snapshot so mutations/UI never block!
                        releaseGate?.Invoke();
                        releaseGate = null;

                        try
                        {
                            if (Volatile.Read(ref _autoPilotRunGen) != myGen || !_autoPilotRunning || _autoPilotPaused)
                            {
                                _autoPilotStepInFlight = false;
                                return;
                            }
                            if (_readOnlyMode)
                            {
                                StopAutoPilotInternal("stopped", "Chế độ Chỉ Đọc vừa được bật — tự dừng an toàn.", false);
                                return;
                            }
                            if (snap == null)
                            {
                                _autoPilotStepInFlight = false;
                                return;
                            }

                            var cfg = _autoPilotConfig;
                            bool dateAdvanced = false;

                            // 1) Track date advancement
                            if (!string.IsNullOrEmpty(snap.GameDate) && snap.GameDate != _autoPilotLastDate)
                            {
                                int delta = !string.IsNullOrEmpty(_autoPilotLastDate)
                                    ? AutoSimHelper.DaysBetweenIso(_autoPilotLastDate, snap.GameDate)
                                    : 0;
                                if (delta > 0 && delta < 400) _autoPilotDaysAdvanced += delta;
                                _autoPilotLastDate = snap.GameDate;
                                _autoPilotLastBlockedSignature = "";
                                _autoPilotSameBlockCount = 0;
                                _autoPilotSubmitRetryCount = 0;
                                _autoPilotStuckContinueCount = 0;
                                dateAdvanced = true;

                                if (_autoPilotHolidayBypassActive && snap.IsOnHoliday)
                                {
                                    ExecuteReturnFromHolidayCore((_, __, ___) =>
                                    {
                                        _autoPilotHolidayBypassActive = false;
                                        AppendAutoSimLog("task", "Đã thoát Holiday vượt rào", $"Tiếp tục Auto-Pilot tại {snap.GameDate}");
                                        _autoPilotStepInFlight = false;
                                    });
                                    return;
                                }
                            }

                            // 2) Confirm pending Instant Result match completion ONLY after FM27 leaves submit_team / processing!
                            if (_autoPilotPendingMatch
                                && snap.ClassifiedKind != "submit_team"
                                && snap.ClassifiedKind != "processing"
                                && snap.ClassifiedKind != "live_match")
                            {
                                _autoPilotPendingMatch = false;
                                _autoPilotMatchesSimulated++;
                                _autoPilotMatchesSinceSave++;
                                _autoPilotLastMatchDate = snap.GameDate;

                                string latestForm = snap.RecentForm.Count > 0 ? snap.RecentForm[snap.RecentForm.Count - 1] : "";
                                string formSuffix = !string.IsNullOrEmpty(latestForm) ? $" · Kết quả: {latestForm}" : "";
                                AppendAutoSimLog(
                                    "match",
                                    $"Hoàn tất trận #{_autoPilotMatchesSimulated}: vs {_autoPilotPendingMatchOpponent}",
                                    $"{_autoPilotPendingMatchComp}{formSuffix}");

                                // Check Losing Streak trigger right after match finishes!
                                if (cfg.StopOnLosingStreak > 0 && AutoSimHelper.CountTrailingLosses(snap.RecentForm) >= cfg.StopOnLosingStreak)
                                {
                                    PauseForUser("losing_streak", $"Đội vừa thua {AutoSimHelper.CountTrailingLosses(snap.RecentForm)} trận liên tiếp — dừng để bạn điều chỉnh chiến thuật!");
                                    return;
                                }

                                // Periodic Auto-Save safely AFTER match finished (never mid-transition!)
                                if (cfg.AutoSaveEveryMatches > 0 && _autoPilotMatchesSinceSave >= cfg.AutoSaveEveryMatches)
                                {
                                    _autoPilotMatchesSinceSave = 0;
                                    try
                                    {
                                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSaveGame, GameReference.Instance, TypedValue.Null);
                                        _autoPilotSaveCooldownUntilMs = Environment.TickCount64 + 6500L;
                                    }
                                    catch { }
                                    AppendAutoSimLog("action", "Auto-Save định kỳ sau trận", $"Sau {_autoPilotMatchesSimulated} trận");
                                }
                            }

                            // 3) Holiday-only mode monitoring (with startup grace window & _autoPilotSawHolidayTrue!)
                            if (cfg.Mode == "holiday")
                            {
                                if (snap.IsOnHoliday)
                                    _autoPilotSawHolidayTrue = true;

                                bool pastGrace = (Environment.TickCount64 - _autoPilotStartTickMs) > 3500L;
                                bool hitTargetDate = !string.IsNullOrEmpty(cfg.TargetDate) && AutoSimHelper.IsDateAtOrPast(snap.GameDate, cfg.TargetDate);
                                if (!snap.IsOnHoliday && (_autoPilotSawHolidayTrue || (pastGrace && (_autoPilotDaysAdvanced > 0 || hitTargetDate))))
                                {
                                    StopAutoPilotInternal("completed", $"Đã hoàn thành Go on Holiday tới {snap.GameDate} (+{_autoPilotDaysAdvanced} ngày).", false);
                                }
                                _autoPilotStepInFlight = false;
                                return;
                            }

                            // 4) Engine busy processing/saving/holiday-bypassing/disabled/no-manager
                            if (snap.ClassifiedKind == "no_human_manager")
                            {
                                StopAutoPilotInternal("stopped", "Không còn HLV điều khiển (vừa bị sa thải hoặc đang thêm HLV mới) — tự dừng an toàn.", false);
                                return;
                            }
                            if (snap.ClassifiedKind == "disabled")
                            {
                                _autoPilotDisabledWaitCount++;
                                if (_autoPilotDisabledWaitCount > AutoSimHelper.MaxDisabledWaitTicks)
                                {
                                    PauseForUser("disabled", "Nút Tiếp tục đang bị khóa tạm thời (Disabled) — hãy kiểm tra hộp thoại trong FM27.");
                                    return;
                                }
                                _autoPilotStepInFlight = false;
                                return;
                            }
                            _autoPilotDisabledWaitCount = 0;

                            if (snap.ClassifiedKind == "processing" || snap.ClassifiedKind == "holiday")
                            {
                                _autoPilotStepInFlight = false;
                                return;
                            }

                            // 5) Check StopOnKeyInjury on date change (async RAM CA + IsInjured check)
                            if (dateAdvanced && cfg.StopOnKeyInjury)
                            {
                                ScanSquadKeyInjuries(cfg.KeyPlayerMinCa, false, injuryAlert =>
                                {
                                    if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                                    if (!string.IsNullOrEmpty(injuryAlert))
                                    {
                                        PauseForUser("key_injury", injuryAlert);
                                        return;
                                    }
                                    ContinueAutoPilotAfterChecks(snap, cfg, myGen);
                                });
                                return;
                            }

                            ContinueAutoPilotAfterChecks(snap, cfg, myGen);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("TickAutoPilot inner error: " + ex);
                            _autoPilotStepInFlight = false;
                        }
                    }, lightweightTick: true);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("TickAutoPilot outer error: " + ex);
                    finishStep();
                }
            };

            if (_nativeReadGate != null)
            {
                _nativeReadGate.Enqueue(
                    () => Volatile.Read(ref _autoPilotRunGen) != myGen || !_autoPilotRunning || _autoPilotPaused,
                    executeTick,
                    _ =>
                    {
                        if (Volatile.Read(ref _autoPilotRunGen) == myGen)
                            _autoPilotStepInFlight = false;
                    });
            }
            else
            {
                executeTick(null);
            }
        }

        private void ContinueAutoPilotAfterChecks(LiveSimSnapshot snap, AutoSimConfig cfg, int myGen)
        {
            if (Volatile.Read(ref _autoPilotRunGen) != myGen || !_autoPilotRunning || _autoPilotPaused)
            {
                _autoPilotStepInFlight = false;
                return;
            }

            // Completion target checks
            if ((cfg.StopMode == "date" || cfg.StopMode == "days" || cfg.StopMode == "transfer_window" || cfg.StopMode == "end_of_season")
                && !string.IsNullOrEmpty(cfg.TargetDate)
                && AutoSimHelper.IsDateAtOrPast(snap.GameDate, cfg.TargetDate))
            {
                StopAutoPilotInternal("completed", $"Đã chạy tới mốc {cfg.TargetDate} (+{_autoPilotDaysAdvanced} ngày, {_autoPilotMatchesSimulated} trận).", false);
                return;
            }

            if (cfg.StopMode == "matches" && _autoPilotMatchesSimulated >= cfg.TargetMatches && snap.ClassifiedKind == "can_continue")
            {
                StopAutoPilotInternal("completed", $"Đã hoàn thành {_autoPilotMatchesSimulated}/{cfg.TargetMatches} trận (+{_autoPilotDaysAdvanced} ngày).", false);
                return;
            }

            if (cfg.StopMode == "next_match_after" && _autoPilotMatchesSimulated >= 1 && snap.ClassifiedKind == "can_continue")
            {
                StopAutoPilotInternal("completed", $"Đã mô phỏng xong trận đấu gần nhất tại {snap.GameDate}.", false);
                return;
            }

            // Smart Stop Triggers
            if (cfg.StopOnPivotalMoment && snap.HasPivotalMoment)
            {
                PauseForUser("pivotal_moment", "Xuất hiện Pivotal Moment quan trọng cần bạn quyết định trong FM27!");
                return;
            }
            if (cfg.StopOnYouthIntake && snap.ClassifiedKind == "youth_intake")
            {
                PauseForUser("youth_intake", "Đã đến ngày Youth Intake (Lò đào tạo trẻ) — mở Studio để soi PA Wonderkid!");
                return;
            }
            if (cfg.StopOnTransferOffer && snap.ClassifiedKind == "transfer_offer")
            {
                PauseForUser("transfer_offer", !string.IsNullOrEmpty(snap.ImmediateTaskTitle) ? snap.ImmediateTaskTitle : "Có đề nghị chuyển nhượng mới cần bạn xem!");
                return;
            }

            // Matchday / Submit Team handling (with strict retry watchdog!)
            if (snap.ClassifiedKind == "submit_team")
            {
                bool isBig = AutoSimHelper.IsBigMatch(snap.NextCompetition, snap.NextOpponent);
                if (cfg.StopMode == "next_match_before")
                {
                    StopAutoPilotInternal("completed", $"Đã dừng ngay trước trận gặp {snap.NextOpponent} ({snap.NextCompetition}).", false);
                    return;
                }
                if (cfg.StopBeforeBigMatch && isBig)
                {
                    PauseForUser("big_match", $"Trận đấu lớn sắp diễn ra: vs {snap.NextOpponent} ({snap.NextCompetition}) — mời bạn tự cầm quân!");
                    return;
                }
                if (!cfg.InstantResultEnabled)
                {
                    PauseForUser("submit_team", $"Đã tới ngày thi đấu vs {snap.NextOpponent} (Instant Result đang tắt).");
                    return;
                }

                string subSig = $"{snap.GameDate}|{snap.NextOpponent}";
                if (subSig == _autoPilotSubmitRetrySig) _autoPilotSubmitRetryCount++;
                else { _autoPilotSubmitRetrySig = subSig; _autoPilotSubmitRetryCount = 1; }

                if (_autoPilotSubmitRetryCount > AutoSimHelper.MaxSubmitTeamRetries)
                {
                    PauseForUser("submit_team", $"Không thể tự nộp đội hình cho trận vs {snap.NextOpponent} (kiểm tra luật dự bị / thủ môn / chấn thương trong game).");
                    return;
                }

                bool congested = !string.IsNullOrEmpty(_autoPilotLastMatchDate)
                    && AutoSimHelper.DaysBetweenIso(_autoPilotLastMatchDate, snap.GameDate) <= 3;
                bool doFit = cfg.BuffMaxFitness && (!cfg.BuffOnlyCongested || congested);

                ExecuteInstantResultCore(
                    cfg.LineupStrategy,
                    isBig,
                    cfg.MatchPlanIndex,
                    cfg.ApplyOppInstructions,
                    cfg.HandOverTeamTalk,
                    cfg.BuffHealTeam,
                    doFit,
                    cfg.BuffRemoveBans,
                    cfg.BuffMaxMorale,
                    (ok, used, rErr) =>
                    {
                        if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                        if (ok)
                        {
                            _autoPilotPendingMatch = true;
                            _autoPilotPendingMatchOpponent = snap.NextOpponent;
                            _autoPilotPendingMatchComp = snap.NextCompetition;
                            AppendAutoSimLog("match", $"Kích hoạt Đấu nhanh: vs {snap.NextOpponent}", $"{snap.NextCompetition} · {cfg.LineupStrategy}");
                        }
                        else
                        {
                            PauseForUser("submit_team", $"Không thể kích hoạt Instant Result: {rErr}");
                        }
                        _autoPilotStepInFlight = false;
                    });
                return;
            }

            // Penalty Shootout Takers: pause cleanly so user can select kick order during live match
            if (snap.ClassifiedKind == "penalty_takers")
            {
                PauseForUser("penalty_takers", "Loạt đá luân lưu 11m — mời bạn chọn danh sách cầu thủ sút phạt đền trong FM27!");
                return;
            }

            // Live match: never trigger holiday_1day; just gently continue match breaks!
            if (snap.ClassifiedKind == "live_match")
            {
                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxMatchContinue, GameReference.Instance, TypedValue.Null); } catch { }
                _autoPilotStepInFlight = false;
                return;
            }

            // Normal continue (with stuck watchdog in case an unknown modal blocks Continue)
            if (snap.ClassifiedKind == "can_continue")
            {
                _autoPilotStuckContinueCount++;
                if (_autoPilotStuckContinueCount > AutoSimHelper.MaxStuckContinueTicks)
                {
                    PauseForUser("stuck_continue", $"Nút Tiếp tục không qua được ngày {snap.GameDate} (có thể đang mở popup xác nhận trong FM27).");
                    return;
                }
                if (cfg.MarkInboxRead && snap.UnreadMessages > 0)
                {
                    try { _interop.SendEvent((uint)InteropEventIDs.EventFmxMarkAllHumanMessagesAsRead, _cachedMgrRef ?? GameReference.Instance, TypedValue.Null); } catch { }
                }
                DispatchNativeContinueCore(false, false, out _, out _);
                _autoPilotStepInFlight = false;
                return;
            }

            _autoPilotStuckContinueCount = 0;

            // Stuck-loop watchdog for blocking Must-Respond states
            string sig = $"{snap.GameDate}|{snap.ContinueState}|{snap.ClassifiedKind}|{snap.ImmediateTaskNewsId}";
            if (sig == _autoPilotLastBlockedSignature)
                _autoPilotSameBlockCount++;
            else
            {
                _autoPilotLastBlockedSignature = sig;
                _autoPilotSameBlockCount = 1;
            }

            if (_autoPilotSameBlockCount > AutoSimHelper.MaxResolveRetriesPerState)
            {
                if (cfg.UnknownTaskFallback == "holiday_1day")
                {
                    ResolveSimTaskCore("holiday_1day", "", cfg, snap.ContinueState, (hOk, hSum, hErr) =>
                    {
                        if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                        if (hOk)
                        {
                            _autoPilotTasksResolved++;
                            _autoPilotSameBlockCount = 0;
                            AppendAutoSimLog("warn", "Tự vượt rào Must-Respond bằng Holiday 1 ngày", hSum);
                        }
                        else
                        {
                            PauseForUser(snap.ClassifiedKind, $"Không thể tự vượt qua ({snap.ContinueState}): {hErr}");
                        }
                        _autoPilotStepInFlight = false;
                    });
                    return;
                }

                string label = snap.ClassifiedKind == "forced_screen"
                    ? AutoSimHelper.FormatForcedScreenLabel(snap.ContinueState)
                    : AutoSimHelper.PickBestWaitingTitle(snap.ImmediateTaskTitle, snap.ContinueButtonText, snap.ImmediateTaskButtonText, snap.ContinueState);
                PauseForUser(snap.ClassifiedKind, $"Tạm dừng vì mục cần phản hồi: {label}");
                return;
            }

            if (snap.ClassifiedKind == "post_match" && !cfg.AutoSkipPostMatch)
            {
                PauseForUser("post_match", "Đang ở màn hình sau trận đấu (Auto-Skip đang tắt).");
                return;
            }
            if (snap.ClassifiedKind == "forced_screen" && !cfg.DismissForcedScreens)
            {
                PauseForUser("forced_screen", $"Màn hình {AutoSimHelper.FormatForcedScreenLabel(snap.ContinueState)} đang mở.");
                return;
            }

            if (snap.ClassifiedKind == "unknown_must_respond")
            {
                if (cfg.UnknownTaskFallback == "holiday_1day")
                {
                    ResolveSimTaskCore("holiday_1day", "", cfg, snap.ContinueState, (hOk, hSum, hErr) =>
                    {
                        if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                        if (hOk)
                        {
                            _autoPilotTasksResolved++;
                            AppendAutoSimLog("task", "Vượt Must-Respond lạ bằng Holiday 1 ngày", snap.ImmediateTaskTitle);
                        }
                        else PauseForUser("unknown_must_respond", hErr ?? "Cần phản hồi trong FM27");
                        _autoPilotStepInFlight = false;
                    });
                }
                else
                {
                    string lbl = AutoSimHelper.PickBestWaitingTitle(snap.ImmediateTaskTitle, snap.ContinueButtonText, snap.ImmediateTaskButtonText, snap.ContinueState);
                    PauseForUser("unknown_must_respond", lbl);
                }
                return;
            }

            ResolveSimTaskCore(snap.ClassifiedKind, "", cfg, snap.ContinueState, (rOk, rSummary, rErr) =>
            {
                if (Volatile.Read(ref _autoPilotRunGen) != myGen) return;
                if (rOk)
                {
                    _autoPilotTasksResolved++;
                    AppendAutoSimLog("task", $"Tự xử lý: {snap.ClassifiedKind}", rSummary);
                }
                else
                {
                    PauseForUser(snap.ClassifiedKind, rErr ?? rSummary);
                }
                _autoPilotStepInFlight = false;
            });
        }

        private void PauseForUser(string kind, string title)
        {
            _autoPilotPaused = true;
            _autoPilotStatus = "waiting_user";
            _autoPilotWaitingKind = kind ?? "unknown";
            _autoPilotWaitingTitle = title ?? "Cần bạn kiểm tra trong FM27";
            _autoPilotStepInFlight = false;
            AppendAutoSimLog("warn", "Tạm dừng — Chờ người dùng xử lý", _autoPilotWaitingTitle);
        }
    }
}
