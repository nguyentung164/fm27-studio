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
    internal sealed class TouchlineShoutSpec
    {
        public int Index;
        public string Key;
        public string Title;
        public string LabelVi;
        public string Tone;
        public string BestWhen;
        public string Description;
    }

    internal static class TouchlineConsoleHelper
    {
        public const int DefaultSubsAllowed = 5;
        public const int DefaultStoppagesAllowed = 3;
        public const int MaxDugoutEvents = 24;
        public const int MaxTouchlineShouts = 16;
        public const int ProbeTimeoutMs = 140;
        public const int MatchDugoutTimeoutMs = 240;
        public const int SubItemTimeoutMs = 150;

        public static readonly string[] GameDugoutProbeProps = new[]
        {
            "IsDuringMatch", "IsViewingMatch",
            "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout",
            "InMatch", "IsInMatch"
        };

        public static readonly string[] ManagerDugoutProbeProps = new[]
        {
            "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout",
            "InMatch", "IsInMatch"
        };

        public static readonly string[] TeamDugoutProbeProps = new[]
        {
            "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout",
            "DugoutSubstitution", "TeamTouchlineShouts", "TouchlineShouts"
        };

        public static readonly string[] MatchDugoutBindProps = new[]
        {
            "MatchIsLive", "IsPlaying", "IsManaging",
            "MatchTimeInMinutes", "Minute", "MatchMinute",
            "MatchStatePeriod", "Period",
            "MatchIsInReplay", "ShowReplayBanner", "ReplayBannerDescription",
            "MatchTeamHasPendingChanges", "MatchTeamPendingChangesDescription",
            "MatchDugoutEventCount", "MatchDugoutIsSelectedEventActionable",
            "MatchDugoutSelectedEvent", "MatchDugoutTimelineEvents",
            "MatchDugoutTimelineEvent0", "MatchDugoutTimelineEvent1",
            "MatchDugoutTimelineEvent2", "MatchDugoutTimelineEvent3",
            "MatchDugoutTimelineEvent4", "MatchDugoutTimelineEvent5",
            "MatchDugout", "Dugout", "List", "Count",
            "DugoutSubstitution",
            "SubsRemaining", "TotalSubsAllowed",
            "StoppagesRemaining", "TotalStoppagesAllowed",
            "TeamTouchlineShouts", "TouchlineShouts", "Shouts"
        };

        public static readonly string[] DugoutSubProps = new[]
        {
            "SubsRemaining", "TotalSubsAllowed",
            "StoppagesRemaining", "TotalStoppagesAllowed"
        };

        public static readonly string[] DugoutEventProps = new[]
        {
            "Text", "Description", "AnalysisFeedbackMinute", "PropertyValue"
        };

        public static readonly string[] ShoutItemProps = new[]
        {
            "Title", "Description",
            "TouchlineShoutIndex", "TouchlineShoutType",
            "TouchlineShoutGroupType", "TouchlineShoutConsiderations",
            "TouchlineShoutAction"
        };

        private static readonly TouchlineShoutSpec[] StandardShouts = new[]
        {
            new TouchlineShoutSpec
            {
                Index = 0,
                Key = "encourage",
                Title = "Encourage",
                LabelVi = "Khích lệ",
                Tone = "positive",
                BestWhen = "Khi đang hòa hoặc vừa bị dẫn nhẹ để giữ tự tin.",
                Description = "Động viên toàn đội giữ vững nhịp độ và tin tưởng vào lối chơi."
            },
            new TouchlineShoutSpec
            {
                Index = 1,
                Key = "demand_more",
                Title = "Demand More",
                LabelVi = "Đòi hỏi thêm",
                Tone = "assertive",
                BestWhen = "Khi bị dẫn bàn sau phút 60 hoặc đội đang chơi dưới sức.",
                Description = "Thúc ép cầu thủ nâng cao cường độ pressing và sự quyết tâm."
            },
            new TouchlineShoutSpec
            {
                Index = 2,
                Key = "praise",
                Title = "Praise",
                LabelVi = "Khen ngợi",
                Tone = "positive",
                BestWhen = "Khi đang dẫn cách biệt từ 2 bàn trở lên hoặc áp đảo hoàn toàn.",
                Description = "Ghi nhận màn trình diễn xuất sắc để khuếch đại sự hưng phấn."
            },
            new TouchlineShoutSpec
            {
                Index = 3,
                Key = "focus",
                Title = "Focus",
                LabelVi = "Tập trung",
                Tone = "focused",
                BestWhen = "Khi dẫn sát nút 1 bàn ở cuối trận (75'+) hoặc vừa ghi bàn.",
                Description = "Nhắc nhở giữ chặt cự ly đội hình và hạn chế sai sót mất tập trung."
            },
            new TouchlineShoutSpec
            {
                Index = 4,
                Key = "fire_up",
                Title = "Fire Up",
                LabelVi = "Thúc lửa",
                Tone = "intense",
                BestWhen = "Khi thế trận bế tắc cuối trận cần tìm bàn thắng quyết định.",
                Description = "Đẩy cao nhiệt huyết tranh chấp tay đôi và tinh thần chiến đấu."
            },
            new TouchlineShoutSpec
            {
                Index = 5,
                Key = "calm_down",
                Title = "Calm Down",
                LabelVi = "Bình tĩnh",
                Tone = "calm",
                BestWhen = "Khi nhiều cầu thủ dính thẻ vàng hoặc phạm lỗi quá nóng vội.",
                Description = "Hạ nhiệt cảm xúc để giảm nguy cơ thẻ đỏ và giữ bóng điềm tĩnh."
            },
            new TouchlineShoutSpec
            {
                Index = 6,
                Key = "berate",
                Title = "Berate",
                LabelVi = "Khiển trách",
                Tone = "harsh",
                BestWhen = "Khi bị dẫn từ 2 bàn trở lên và điểm trung bình toàn đội tụt sâu.",
                Description = "Cảnh tỉnh gắt gao yêu cầu cầu thủ lập tức phản ứng trên sân."
            },
            new TouchlineShoutSpec
            {
                Index = 7,
                Key = "no_pressure",
                Title = "No Pressure",
                LabelVi = "Giảm áp lực",
                Tone = "relaxed",
                BestWhen = "Khi đội hình trẻ hoặc chơi ở thế cửa dưới bị ép sân đầu trận.",
                Description = "Giải tỏa áp lực tâm lý giúp cầu thủ xử lý bóng thanh thoát hơn."
            }
        };

        public static bool NormalizeTouchlineAction(string op, out InteropEventIDs eventId, out bool needsValue)
        {
            eventId = InteropEventIDs.None;
            needsValue = false;

            string key = (op ?? "").Trim().ToLowerInvariant();
            switch (key)
            {
                case "shout":
                    eventId = InteropEventIDs.EventFmxChangeTeamTouchlineTalk;
                    needsValue = true;
                    return true;
                case "cancel_shout":
                    eventId = InteropEventIDs.EventFmxCancelTeamTouchlineTalk;
                    needsValue = false;
                    return true;
                case "select_shout_player":
                    eventId = InteropEventIDs.EventFmxSelectTouchlineTalkPlayer;
                    needsValue = true;
                    return true;
                case "set_team_instruction":
                    eventId = InteropEventIDs.EventFmxSetTacticTeamInstruction;
                    needsValue = true;
                    return true;
                case "confirm_tactical_changes":
                    eventId = InteropEventIDs.EventFmxConfirmTacticalChanges;
                    needsValue = false;
                    return true;
                case "cancel_tactical_changes":
                    eventId = InteropEventIDs.EventFmxCancelPendingTacticalChanges;
                    needsValue = false;
                    return true;
                case "dugout_confirm":
                    eventId = InteropEventIDs.EventFmxMatchDugoutConfirmEvent;
                    needsValue = false;
                    return true;
                case "dugout_ignore":
                    eventId = InteropEventIDs.EventFmxMatchDugoutIgnoreAlwaysEvent;
                    needsValue = false;
                    return true;
                case "dugout_dismiss":
                    eventId = InteropEventIDs.EventFmxMatchDugoutDismissEvent;
                    needsValue = false;
                    return true;
                case "skip_replay":
                    eventId = InteropEventIDs.EventFmxSkipReplay;
                    needsValue = false;
                    return true;
                case "match_continue":
                    eventId = InteropEventIDs.EventFmxMatchContinue;
                    needsValue = false;
                    return true;
                case "pause_match":
                    eventId = InteropEventIDs.EventFmxPauseMatch;
                    needsValue = false;
                    return true;
                case "hand_over_talk":
                    eventId = InteropEventIDs.EventFmxTeamTalkHandOver;
                    needsValue = false;
                    return true;
                case "set_next_match_only":
                    eventId = InteropEventIDs.EventFmxSetTacticNextMatchOnly;
                    needsValue = false;
                    return true;
                default:
                    return false;
            }
        }

        public static TouchlineShoutSpec[] GetStandardTouchlineShouts()
        {
            var copy = new TouchlineShoutSpec[StandardShouts.Length];
            for (int i = 0; i < StandardShouts.Length; i++)
            {
                var src = StandardShouts[i];
                copy[i] = new TouchlineShoutSpec
                {
                    Index = src.Index,
                    Key = src.Key,
                    Title = src.Title,
                    LabelVi = src.LabelVi,
                    Tone = src.Tone,
                    BestWhen = src.BestWhen,
                    Description = src.Description
                };
            }
            return copy;
        }

        public static bool TryResolveShoutIndex(string rawValue, out int shoutIndex)
        {
            shoutIndex = -1;
            if (string.IsNullOrWhiteSpace(rawValue)) return false;

            string trimmed = rawValue.Trim();
            if (int.TryParse(trimmed, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed))
            {
                if (parsed >= 0 && parsed < MaxTouchlineShouts)
                {
                    shoutIndex = parsed;
                    return true;
                }
                return false;
            }

            string lowered = trimmed.ToLowerInvariant().Replace(' ', '_').Replace('-', '_');
            for (int i = 0; i < StandardShouts.Length; i++)
            {
                var spec = StandardShouts[i];
                if (string.Equals(spec.Key, lowered, StringComparison.OrdinalIgnoreCase)
                    || string.Equals(spec.Title, trimmed, StringComparison.OrdinalIgnoreCase)
                    || string.Equals(spec.LabelVi, trimmed, StringComparison.OrdinalIgnoreCase))
                {
                    shoutIndex = spec.Index;
                    return true;
                }
            }
            return false;
        }

        public static TouchlineShoutSpec MatchStandardShout(int index, string title)
        {
            if (index >= 0 && index < StandardShouts.Length)
                return StandardShouts[index];

            string clean = MiniJson.CleanRichText(title ?? "").Trim();
            if (!string.IsNullOrEmpty(clean))
            {
                string low = clean.ToLowerInvariant();
                for (int i = 0; i < StandardShouts.Length; i++)
                {
                    var spec = StandardShouts[i];
                    if (low.Contains(spec.Title.ToLowerInvariant()) || low.Contains(spec.LabelVi.ToLowerInvariant()))
                        return spec;
                }
            }
            return null;
        }

        public static int ClampQuota(long? raw, int fallback, int maxAllowed)
        {
            if (!raw.HasValue) return fallback;
            if (raw.Value < 0) return 0;
            if (raw.Value > maxAllowed) return maxAllowed;
            return (int)raw.Value;
        }

        public static string[] GetTouchlineSubPropCandidates(string normalizedOp, out bool preferGameRef)
        {
            preferGameRef = false;
            switch (normalizedOp)
            {
                case "skip_replay":
                case "match_continue":
                case "pause_match":
                    preferGameRef = true;
                    return new[] { "CurrentMatch", "LiveMatch", "ActiveMatch", "Match" };
                case "dugout_confirm":
                case "dugout_ignore":
                case "dugout_dismiss":
                    return new[] { "MatchDugout", "CurrentMatch", "LiveMatch", "Match" };
                case "set_team_instruction":
                case "confirm_tactical_changes":
                case "cancel_tactical_changes":
                case "set_next_match_only":
                    return new[] { "Tactic", "CurrentMatch", "LiveMatch", "Match" };
                case "shout":
                case "cancel_shout":
                case "select_shout_player":
                case "hand_over_talk":
                default:
                    return new[] { "CurrentMatch", "LiveMatch", "Match", "MatchDugout" };
            }
        }

        public static string SerializeShoutJson(
            int index,
            string key,
            string title,
            string labelVi,
            string tone,
            string bestWhen,
            string description,
            string considerations)
        {
            var sb = new StringBuilder(240);
            sb.Append('{');
            sb.Append("\"index\":").Append(MiniJson.Num(index)).Append(',');
            sb.Append("\"key\":").Append(MiniJson.Esc(key ?? "")).Append(',');
            sb.Append("\"title\":").Append(MiniJson.Esc(title ?? "")).Append(',');
            sb.Append("\"labelVi\":").Append(MiniJson.Esc(labelVi ?? "")).Append(',');
            sb.Append("\"tone\":").Append(MiniJson.Esc(tone ?? "positive")).Append(',');
            sb.Append("\"bestWhen\":").Append(MiniJson.Esc(bestWhen ?? "")).Append(',');
            sb.Append("\"description\":").Append(MiniJson.Esc(description ?? ""));
            if (!string.IsNullOrWhiteSpace(considerations))
                sb.Append(",\"considerations\":").Append(MiniJson.Esc(considerations));
            sb.Append(",\"available\":true}");
            return sb.ToString();
        }

        public static string SerializeStandardShoutsArrayJson()
        {
            var shouts = GetStandardTouchlineShouts();
            var sb = new StringBuilder(1600);
            sb.Append('[');
            for (int i = 0; i < shouts.Length; i++)
            {
                if (i > 0) sb.Append(',');
                var s = shouts[i];
                sb.Append(SerializeShoutJson(s.Index, s.Key, s.Title, s.LabelVi, s.Tone, s.BestWhen, s.Description, ""));
            }
            sb.Append(']');
            return sb.ToString();
        }

        public static string BuildStandbyDugoutJson(bool inMatch, bool isViewingMatch)
        {
            var sb = new StringBuilder(1800);
            sb.Append("{\"ok\":true,\"inMatch\":").Append(inMatch ? "true" : "false");
            sb.Append(",\"isViewingMatch\":").Append(isViewingMatch ? "true" : "false");
            sb.Append(",\"minute\":0,\"period\":\"\"");
            sb.Append(",\"subsRemaining\":").Append(MiniJson.Num(DefaultSubsAllowed));
            sb.Append(",\"totalSubsAllowed\":").Append(MiniJson.Num(DefaultSubsAllowed));
            sb.Append(",\"stoppagesRemaining\":").Append(MiniJson.Num(DefaultStoppagesAllowed));
            sb.Append(",\"totalStoppagesAllowed\":").Append(MiniJson.Num(DefaultStoppagesAllowed));
            sb.Append(",\"hasPendingTacticalChanges\":false,\"pendingChangesDescription\":\"\"");
            sb.Append(",\"isInReplay\":false,\"replayBannerDescription\":\"\"");
            sb.Append(",\"selectedEventActionable\":false,\"dugoutEventCount\":0");
            sb.Append(",\"dugoutEvents\":[],\"shouts\":").Append(SerializeStandardShoutsArrayJson()).Append('}');
            return sb.ToString();
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== GET /api/match/dugout ====================
        private void HandleMatchDugout(Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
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
                    finish($"{{\"ok\":false,\"inMatch\":false,\"isViewingMatch\":false,\"subsRemaining\":{MiniJson.Num(TouchlineConsoleHelper.DefaultSubsAllowed)},\"totalSubsAllowed\":{MiniJson.Num(TouchlineConsoleHelper.DefaultSubsAllowed)},\"stoppagesRemaining\":{MiniJson.Num(TouchlineConsoleHelper.DefaultStoppagesAllowed)},\"totalStoppagesAllowed\":{MiniJson.Num(TouchlineConsoleHelper.DefaultStoppagesAllowed)},\"dugoutEvents\":[],\"shouts\":{TouchlineConsoleHelper.SerializeStandardShoutsArrayJson()},\"error\":{MiniJson.Esc(err)}}}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        TouchlineProbeDugoutContext(finish);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleMatchDugout probe error: " + ex.Message);
                        finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(false, false));
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleMatchDugout fatal error: " + ex.Message);
                finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(false, false));
            }
        }

        private void TouchlineProbeDugoutContext(Action<string> finish)
        {
            InteropReference gameRef = null;
            try { gameRef = GameReference.Instance; } catch { }
            InteropReference mgrRef = _cachedMgrRef;
            InteropReference teamRef = _cachedTeamRef;
            InteropReference clubRef = _cachedClubRef;

            if (mgrRef != null) CaptureSaveGuid(mgrRef);
            if (teamRef != null) CaptureSaveGuid(teamRef);

            var gameVals = new Dictionary<string, TypedValue>();
            var mgrVals = new Dictionary<string, TypedValue>();
            var teamVals = new Dictionary<string, TypedValue>();

            int pending = (gameRef != null ? 1 : 0) + (mgrRef != null ? 1 : 0) + (teamRef != null ? 1 : 0);
            if (pending == 0)
            {
                finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(false, false));
                return;
            }

            Action onProbeDone = () =>
            {
                if (Interlocked.Decrement(ref pending) != 0) return;
                try
                {
                    TouchlineProcessDugoutProbe(gameVals, mgrVals, teamVals, finish);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("TouchlineProcessDugoutProbe error: " + ex.Message);
                    finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(false, false));
                }
            };

            if (gameRef != null)
            {
                BindObjPropsWithContext(
                    gameRef,
                    new List<string>(TouchlineConsoleHelper.GameDugoutProbeProps),
                    TouchlineConsoleHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) gameVals = vals; } catch { }
                        finally { onProbeDone(); }
                    });
            }

            if (mgrRef != null)
            {
                BindObjPropsWithContext(
                    mgrRef,
                    new List<string>(TouchlineConsoleHelper.ManagerDugoutProbeProps),
                    TouchlineConsoleHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) mgrVals = vals; } catch { }
                        finally { onProbeDone(); }
                    });
            }

            if (teamRef != null)
            {
                BindObjPropsWithContext(
                    teamRef,
                    new List<string>(TouchlineConsoleHelper.TeamDugoutProbeProps),
                    TouchlineConsoleHelper.ProbeTimeoutMs,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    (vals, _) =>
                    {
                        try { if (vals != null) teamVals = vals; } catch { }
                        finally { onProbeDone(); }
                    });
            }
        }

        private static TypedValue TouchlinePickFirstLiveValue(Dictionary<string, TypedValue> dict, string[] keys)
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

        private void TouchlineProcessDugoutProbe(
            Dictionary<string, TypedValue> gameVals,
            Dictionary<string, TypedValue> mgrVals,
            Dictionary<string, TypedValue> teamVals,
            Action<string> finish)
        {
            bool isDuringMatch =
                TvToBool(gameVals.GetValueOrDefault("IsDuringMatch")) ||
                TvToBool(gameVals.GetValueOrDefault("InMatch")) ||
                TvToBool(gameVals.GetValueOrDefault("IsInMatch")) ||
                TvToBool(mgrVals.GetValueOrDefault("InMatch")) ||
                TvToBool(mgrVals.GetValueOrDefault("IsInMatch"));

            bool isViewingMatch = TvToBool(gameVals.GetValueOrDefault("IsViewingMatch"));

            var matchKeys = new[] { "CurrentMatch", "ActiveMatch", "LiveMatch", "Match", "MatchDugout" };
            TypedValue matchTv = TouchlinePickFirstLiveValue(gameVals, matchKeys)
                ?? TouchlinePickFirstLiveValue(mgrVals, matchKeys)
                ?? TouchlinePickFirstLiveValue(teamVals, matchKeys);

            if (matchTv == null)
            {
                finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(isDuringMatch, isViewingMatch));
                return;
            }

            TouchlineReadMatchDugout(matchTv, isDuringMatch, isViewingMatch, teamVals, finish);
        }

        private void TouchlineReadMatchDugout(
            TypedValue matchTv,
            bool isDuringMatch,
            bool isViewingMatch,
            Dictionary<string, TypedValue> teamVals,
            Action<string> finish)
        {
            InteropReference matchRef = null;
            try { matchRef = matchTv.Get()?.TryCast<InteropReference>(); } catch { }
            if (matchRef != null) CaptureSaveGuid(matchRef);

            Action<Dictionary<string, TypedValue>> onMatchBound = mVals =>
            {
                try
                {
                    if (mVals == null || mVals.Count == 0)
                    {
                        finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(isDuringMatch, isViewingMatch));
                        return;
                    }

                    bool matchLiveFlag =
                        isDuringMatch ||
                        TvToBool(mVals.GetValueOrDefault("MatchIsLive")) ||
                        TvToBool(mVals.GetValueOrDefault("IsPlaying")) ||
                        TvToBool(mVals.GetValueOrDefault("IsManaging"));

                    int minute = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("MatchTimeInMinutes"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("Minute"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("MatchMinute")),
                        0,
                        150);

                    string rawPeriod = FirstNonEmptyText(
                        TvToStrOrDyn(mVals.GetValueOrDefault("MatchStatePeriod")),
                        TvToStrOrDyn(mVals.GetValueOrDefault("Period")));

                    if (!matchLiveFlag && !isViewingMatch && minute <= 0 && string.IsNullOrEmpty(rawPeriod))
                    {
                        finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(false, false));
                        return;
                    }

                    int subsRemaining = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("SubsRemaining")),
                        TouchlineConsoleHelper.DefaultSubsAllowed,
                        15);
                    int totalSubsAllowed = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("TotalSubsAllowed")),
                        TouchlineConsoleHelper.DefaultSubsAllowed,
                        15);
                    int stoppagesRemaining = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("StoppagesRemaining")),
                        TouchlineConsoleHelper.DefaultStoppagesAllowed,
                        10);
                    int totalStoppagesAllowed = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("TotalStoppagesAllowed")),
                        TouchlineConsoleHelper.DefaultStoppagesAllowed,
                        10);

                    bool hasPendingChanges = TvToBool(mVals.GetValueOrDefault("MatchTeamHasPendingChanges"));
                    string pendingChangesDesc = TvToStrOrDyn(mVals.GetValueOrDefault("MatchTeamPendingChangesDescription"));
                    bool isInReplay = TvToBool(mVals.GetValueOrDefault("MatchIsInReplay"))
                        || TvToBool(mVals.GetValueOrDefault("ShowReplayBanner"));
                    string replayDesc = TvToStrOrDyn(mVals.GetValueOrDefault("ReplayBannerDescription"));
                    bool selectedEventActionable = TvToBool(mVals.GetValueOrDefault("MatchDugoutIsSelectedEventActionable"));
                    int declaredEventCount = TouchlineConsoleHelper.ClampQuota(
                        TvToStatLong(mVals.GetValueOrDefault("MatchDugoutEventCount"))
                        ?? TvToStatLong(mVals.GetValueOrDefault("Count")),
                        0,
                        99);

                    TypedValue subInfoTv = TouchlinePickFirstLiveValue(mVals, new[] { "DugoutSubstitution" })
                        ?? TouchlinePickFirstLiveValue(teamVals, new[] { "DugoutSubstitution" });

                    // Collect dugout event items from timeline list, MatchDugout.List, indexed slots 0..5, and selected event
                    var eventTasks = new List<TypedValue>();
                    TouchlineCollectTypedListItems(mVals.GetValueOrDefault("MatchDugoutTimelineEvents"), eventTasks, TouchlineConsoleHelper.MaxDugoutEvents);
                    TouchlineCollectTypedListItems(mVals.GetValueOrDefault("List"), eventTasks, TouchlineConsoleHelper.MaxDugoutEvents);

                    TypedValue nestedDugoutTv = TouchlinePickFirstLiveValue(mVals, new[] { "MatchDugout", "Dugout" });
                    if (nestedDugoutTv != null)
                    {
                        try
                        {
                            var dugoutDyn = nestedDugoutTv.Get()?.TryCast<DynamicReference>();
                            if (dugoutDyn != null)
                            {
                                TouchlineCollectTypedListItems(ReadDynamicProp(dugoutDyn, "List"), eventTasks, TouchlineConsoleHelper.MaxDugoutEvents);
                                if (declaredEventCount == 0)
                                    declaredEventCount = TouchlineConsoleHelper.ClampQuota(TvToStatLong(ReadDynamicProp(dugoutDyn, "Count")), 0, 99);
                            }
                        }
                        catch { }
                    }

                    var slotNames = new[]
                    {
                        "MatchDugoutTimelineEvent0", "MatchDugoutTimelineEvent1",
                        "MatchDugoutTimelineEvent2", "MatchDugoutTimelineEvent3",
                        "MatchDugoutTimelineEvent4", "MatchDugoutTimelineEvent5"
                    };
                    for (int i = 0; i < slotNames.Length && eventTasks.Count < TouchlineConsoleHelper.MaxDugoutEvents; i++)
                    {
                        var slotTv = mVals.GetValueOrDefault(slotNames[i]);
                        if (slotTv != null && !slotTv.IsNull)
                        {
                            try { if (slotTv.Get() != null) eventTasks.Add(slotTv); } catch { }
                        }
                    }

                    int selectedEventTaskIdx = -1;
                    var selectedEvTv = mVals.GetValueOrDefault("MatchDugoutSelectedEvent");
                    if (selectedEvTv != null && !selectedEvTv.IsNull && eventTasks.Count < TouchlineConsoleHelper.MaxDugoutEvents)
                    {
                        try
                        {
                            if (selectedEvTv.Get() != null)
                            {
                                selectedEventTaskIdx = eventTasks.Count;
                                eventTasks.Add(selectedEvTv);
                            }
                        }
                        catch { }
                    }

                    // Collect live touchline shout references if exposed
                    var shoutTasks = new List<TypedValue>();
                    TouchlineCollectTypedListItems(
                        mVals.GetValueOrDefault("TeamTouchlineShouts")
                        ?? mVals.GetValueOrDefault("TouchlineShouts")
                        ?? mVals.GetValueOrDefault("Shouts")
                        ?? teamVals.GetValueOrDefault("TeamTouchlineShouts")
                        ?? teamVals.GetValueOrDefault("TouchlineShouts"),
                        shoutTasks,
                        TouchlineConsoleHelper.MaxTouchlineShouts);

                    var eventJsons = new string[eventTasks.Count];
                    var shoutJsons = new string[shoutTasks.Count];

                    int stagePending = (subInfoTv != null ? 1 : 0)
                        + (eventTasks.Count > 0 ? 1 : 0)
                        + (shoutTasks.Count > 0 ? 1 : 0);

                    Action emitFinal = () =>
                    {
                        try
                        {
                            var finalEvents = new List<string>();
                            var seenEventTexts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                            for (int i = 0; i < eventJsons.Length; i++)
                            {
                                if (string.IsNullOrEmpty(eventJsons[i])) continue;
                                if (seenEventTexts.Add(eventJsons[i]))
                                    finalEvents.Add(eventJsons[i]);
                            }

                            var finalShouts = new List<string>();
                            for (int i = 0; i < shoutJsons.Length; i++)
                            {
                                if (!string.IsNullOrEmpty(shoutJsons[i]))
                                    finalShouts.Add(shoutJsons[i]);
                            }

                            string shoutsJson = finalShouts.Count > 0
                                ? "[" + string.Join(",", finalShouts) + "]"
                                : TouchlineConsoleHelper.SerializeStandardShoutsArrayJson();

                            string periodNorm = string.IsNullOrWhiteSpace(rawPeriod) && minute <= 0
                                ? ""
                                : LiveMatchHelper.NormalizePeriod(rawPeriod, minute);

                            int eventCount = declaredEventCount > 0 ? declaredEventCount : finalEvents.Count;

                            var sb = new StringBuilder(2048);
                            sb.Append("{\"ok\":true");
                            sb.Append(",\"inMatch\":").Append(matchLiveFlag ? "true" : "false");
                            sb.Append(",\"isViewingMatch\":").Append(isViewingMatch ? "true" : "false");
                            sb.Append(",\"minute\":").Append(MiniJson.Num(minute));
                            sb.Append(",\"period\":").Append(MiniJson.Esc(periodNorm));
                            sb.Append(",\"subsRemaining\":").Append(MiniJson.Num(subsRemaining));
                            sb.Append(",\"totalSubsAllowed\":").Append(MiniJson.Num(totalSubsAllowed));
                            sb.Append(",\"stoppagesRemaining\":").Append(MiniJson.Num(stoppagesRemaining));
                            sb.Append(",\"totalStoppagesAllowed\":").Append(MiniJson.Num(totalStoppagesAllowed));
                            sb.Append(",\"hasPendingTacticalChanges\":").Append(hasPendingChanges ? "true" : "false");
                            sb.Append(",\"pendingChangesDescription\":").Append(MiniJson.Esc(pendingChangesDesc ?? ""));
                            sb.Append(",\"isInReplay\":").Append(isInReplay ? "true" : "false");
                            sb.Append(",\"replayBannerDescription\":").Append(MiniJson.Esc(replayDesc ?? ""));
                            sb.Append(",\"selectedEventActionable\":").Append(selectedEventActionable ? "true" : "false");
                            sb.Append(",\"dugoutEventCount\":").Append(MiniJson.Num(eventCount));
                            sb.Append(",\"dugoutEvents\":[").Append(string.Join(",", finalEvents)).Append("]");
                            sb.Append(",\"shouts\":").Append(shoutsJson);
                            sb.Append('}');
                            finish(sb.ToString());
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("TouchlineEmitDugoutJson error: " + ex.Message);
                            finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(matchLiveFlag, isViewingMatch));
                        }
                    };

                    if (stagePending == 0)
                    {
                        emitFinal();
                        return;
                    }

                    Action onStageDone = () =>
                    {
                        if (Interlocked.Decrement(ref stagePending) == 0)
                            emitFinal();
                    };

                    if (subInfoTv != null)
                    {
                        ReadDynamicOrInteropProps(
                            subInfoTv,
                            new List<string>(TouchlineConsoleHelper.DugoutSubProps),
                            TouchlineConsoleHelper.SubItemTimeoutMs,
                            subVals =>
                            {
                                try
                                {
                                    if (subVals != null)
                                    {
                                        subsRemaining = TouchlineConsoleHelper.ClampQuota(
                                            TvToStatLong(subVals.GetValueOrDefault("SubsRemaining")),
                                            subsRemaining,
                                            15);
                                        totalSubsAllowed = TouchlineConsoleHelper.ClampQuota(
                                            TvToStatLong(subVals.GetValueOrDefault("TotalSubsAllowed")),
                                            totalSubsAllowed,
                                            15);
                                        stoppagesRemaining = TouchlineConsoleHelper.ClampQuota(
                                            TvToStatLong(subVals.GetValueOrDefault("StoppagesRemaining")),
                                            stoppagesRemaining,
                                            10);
                                        totalStoppagesAllowed = TouchlineConsoleHelper.ClampQuota(
                                            TvToStatLong(subVals.GetValueOrDefault("TotalStoppagesAllowed")),
                                            totalStoppagesAllowed,
                                            10);
                                    }
                                }
                                catch { }
                                finally { onStageDone(); }
                            });
                    }

                    if (eventTasks.Count > 0)
                    {
                        var evProps = new List<string>(TouchlineConsoleHelper.DugoutEventProps);
                        BoundedAsyncWindow.Run(
                            eventTasks.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (evIdx, finishSlot) =>
                            {
                                int capturedIdx = evIdx;
                                ReadDynamicOrInteropProps(
                                    eventTasks[capturedIdx],
                                    evProps,
                                    TouchlineConsoleHelper.SubItemTimeoutMs,
                                    evVals =>
                                    {
                                        try
                                        {
                                            eventJsons[capturedIdx] = TouchlineBuildDugoutEventJson(evVals, capturedIdx, selectedEventActionable && capturedIdx == selectedEventTaskIdx);
                                        }
                                        catch { }
                                        finally { finishSlot(); }
                                    });
                            },
                            onStageDone);
                    }

                    if (shoutTasks.Count > 0)
                    {
                        var shProps = new List<string>(TouchlineConsoleHelper.ShoutItemProps);
                        BoundedAsyncWindow.Run(
                            shoutTasks.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (shIdx, finishSlot) =>
                            {
                                int capturedIdx = shIdx;
                                ReadDynamicOrInteropProps(
                                    shoutTasks[capturedIdx],
                                    shProps,
                                    TouchlineConsoleHelper.SubItemTimeoutMs,
                                    shVals =>
                                    {
                                        try
                                        {
                                            shoutJsons[capturedIdx] = TouchlineBuildShoutItemJson(shVals, capturedIdx);
                                        }
                                        catch { }
                                        finally { finishSlot(); }
                                    });
                            },
                            onStageDone);
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("TouchlineReadMatchDugout parse error: " + ex.Message);
                    finish(TouchlineConsoleHelper.BuildStandbyDugoutJson(isDuringMatch, isViewingMatch));
                }
            };

            var props = new List<string>(TouchlineConsoleHelper.MatchDugoutBindProps);
            if (matchRef != null)
            {
                BindObjPropsWithContext(
                    matchRef,
                    props,
                    TouchlineConsoleHelper.MatchDugoutTimeoutMs,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    (vals, _) => onMatchBound(vals));
            }
            else
            {
                ReadDynamicOrInteropProps(matchTv, props, TouchlineConsoleHelper.MatchDugoutTimeoutMs, onMatchBound);
            }
        }

        private static void TouchlineCollectTypedListItems(TypedValue listTv, List<TypedValue> dest, int maxItems)
        {
            var list = TryGetTypedList(listTv);
            if (list == null || list.Count == 0 || dest.Count >= maxItems) return;
            for (int i = 0; i < list.Count && dest.Count < maxItems; i++)
            {
                try
                {
                    var item = list[i];
                    if (item != null && !item.IsNull && item.Get() != null)
                        dest.Add(item);
                }
                catch { }
            }
        }

        private string TouchlineBuildDugoutEventJson(Dictionary<string, TypedValue> evVals, int index, bool actionable)
        {
            if (evVals == null || evVals.Count == 0) return null;

            string text = FirstNonEmptyText(
                TvToStrOrDyn(evVals.GetValueOrDefault("Text")),
                TvToStrOrDyn(evVals.GetValueOrDefault("Description")));
            string desc = TvToStrOrDyn(evVals.GetValueOrDefault("Description"));
            string propVal = TvToStrOrDyn(evVals.GetValueOrDefault("PropertyValue"));

            if (string.IsNullOrWhiteSpace(text) && string.IsNullOrWhiteSpace(desc))
                return null;

            int minute = TouchlineConsoleHelper.ClampQuota(
                TvToStatLong(evVals.GetValueOrDefault("AnalysisFeedbackMinute")),
                0,
                150);

            var sb = new StringBuilder(220);
            sb.Append('{');
            sb.Append("\"id\":").Append(MiniJson.Esc("dugout_" + MiniJson.Num(index) + "_" + MiniJson.Num(minute))).Append(',');
            sb.Append("\"minute\":").Append(MiniJson.Num(minute)).Append(',');
            sb.Append("\"text\":").Append(MiniJson.Esc(text)).Append(',');
            sb.Append("\"description\":").Append(MiniJson.Esc(desc ?? "")).Append(',');
            sb.Append("\"propertyValue\":").Append(MiniJson.Esc(propVal ?? "")).Append(',');
            sb.Append("\"actionable\":").Append(actionable ? "true" : "false");
            sb.Append('}');
            return sb.ToString();
        }

        private string TouchlineBuildShoutItemJson(Dictionary<string, TypedValue> shVals, int fallbackIndex)
        {
            if (shVals == null || shVals.Count == 0) return null;

            int shoutIndex = TouchlineConsoleHelper.ClampQuota(
                TvToStatLong(shVals.GetValueOrDefault("TouchlineShoutIndex"))
                ?? TvToStatLong(shVals.GetValueOrDefault("TouchlineShoutType")),
                fallbackIndex,
                TouchlineConsoleHelper.MaxTouchlineShouts - 1);

            string rawTitle = FirstNonEmptyText(TvToStrOrDyn(shVals.GetValueOrDefault("Title")));
            string rawDesc = TvToStrOrDyn(shVals.GetValueOrDefault("Description"));
            string rawCons = TvToStrOrDyn(shVals.GetValueOrDefault("TouchlineShoutConsiderations"));

            var preset = TouchlineConsoleHelper.MatchStandardShout(shoutIndex, rawTitle);
            string key = preset != null ? preset.Key : "shout_" + MiniJson.Num(shoutIndex);
            string title = !string.IsNullOrWhiteSpace(rawTitle) ? rawTitle : (preset != null ? preset.Title : "Shout #" + MiniJson.Num(shoutIndex));
            string labelVi = preset != null ? preset.LabelVi : title;
            string tone = preset != null ? preset.Tone : "positive";
            string bestWhen = preset != null ? preset.BestWhen : "";
            string desc = !string.IsNullOrWhiteSpace(rawDesc) ? rawDesc : (preset != null ? preset.Description : "");

            if (string.IsNullOrWhiteSpace(title) && preset == null)
                return null;

            return TouchlineConsoleHelper.SerializeShoutJson(shoutIndex, key, title, labelVi, tone, bestWhen, desc, rawCons ?? "");
        }

        // ==================== POST /api/match/touchline-action ====================
        private void HandleTouchlineAction(string body, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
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
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                    return;
                }

                var dict = MiniJson.ParseFlatObject(body ?? "");
                string rawOp = GetDictVal(dict, "op", "action").Trim();
                string normalizedOp = rawOp.ToLowerInvariant();

                if (!TouchlineConsoleHelper.NormalizeTouchlineAction(normalizedOp, out InteropEventIDs eventId, out bool needsValue))
                {
                    finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":\"Unknown touchline action op\"}}");
                    return;
                }

                string valStr = GetDictVal(dict, "value", "shoutIndex", "instructionId", "index").Trim();
                string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
                if (normalizedOp == "select_shout_player")
                {
                    if (string.IsNullOrEmpty(refKey) && !string.IsNullOrEmpty(valStr))
                        refKey = valStr;
                    if (string.IsNullOrEmpty(refKey))
                    {
                        finish("{\"ok\":false,\"error\":\"Không tìm thấy cầu thủ mục tiêu trong FM27.\"}");
                        return;
                    }
                }

                TypedValue payload = TypedValue.Null;
                if (normalizedOp == "shout")
                {
                    if (!TouchlineConsoleHelper.TryResolveShoutIndex(valStr, out int shoutIdx))
                    {
                        finish($"{{\"ok\":false,\"op\":\"shout\",\"error\":\"Invalid touchline shout index (expected 0..7 or shout key)\"}}");
                        return;
                    }
                    payload = TypedValue.Create(shoutIdx);
                }
                else if (normalizedOp == "select_shout_player")
                {
                    // Payload must be TypedValue.Create(pRef) after resolving the player reference — never a raw string!
                    payload = TypedValue.Null;
                }
                else if (!string.IsNullOrEmpty(valStr))
                {
                    if (int.TryParse(valStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out int intVal))
                        payload = TypedValue.Create(intVal);
                    else
                        payload = TypedValue.Create(valStr);
                }
                else if (needsValue && string.IsNullOrEmpty(refKey))
                {
                    finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(normalizedOp)},\"error\":\"Missing required value for touchline action\"}}");
                    return;
                }

                string[] subProps = TouchlineConsoleHelper.GetTouchlineSubPropCandidates(normalizedOp, out bool preferGameRef);

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        if (_cachedTeamRef != null) CaptureSaveGuid(_cachedTeamRef);
                        if (_cachedMgrRef != null) CaptureSaveGuid(_cachedMgrRef);

                        InteropReference gameRef = null;
                        try { gameRef = GameReference.Instance; } catch { }

                        if (normalizedOp == "select_shout_player")
                        {
                            ResolveEntity("person", refKey, (pRef, _) =>
                            {
                                if (pRef == null)
                                {
                                    finish("{\"ok\":false,\"error\":\"Không tìm thấy cầu thủ mục tiêu trong FM27.\"}");
                                    return;
                                }
                                CaptureSaveGuid(pRef);
                                InteropReference matchTarget = _cachedTeamRef ?? gameRef ?? _cachedMgrRef;
                                ResolveSubRefAndSendEvent(
                                    matchTarget,
                                    new[] { "CurrentMatch", "LiveMatch", "Match" },
                                    InteropEventIDs.EventFmxSelectTouchlineTalkPlayer,
                                    TypedValue.Create(pRef),
                                    normalizedOp,
                                    finish,
                                    true);
                            });
                            return;
                        }

                        InteropReference baseTarget = preferGameRef
                            ? (gameRef ?? _cachedTeamRef ?? _cachedMgrRef)
                            : (_cachedTeamRef ?? gameRef ?? _cachedMgrRef);

                        ResolveSubRefAndSendEvent(baseTarget, subProps, eventId, payload, normalizedOp, finish, true);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleTouchlineAction dispatch error: " + ex.Message);
                        finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(normalizedOp)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleTouchlineAction fatal error: " + ex.Message);
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }
    }
}
