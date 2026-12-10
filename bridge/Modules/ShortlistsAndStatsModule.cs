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
    internal sealed partial class BridgeController
    {
        // ==================== /api/person/stats (Season Stats & Performance Analytics) ====================
        private void HandlePersonStats(string refKey, string target, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            string keyArg = string.IsNullOrWhiteSpace(refKey) ? null : refKey.Trim();
            string tgtArg = !string.IsNullOrWhiteSpace(keyArg) ? "" : (!string.IsNullOrWhiteSpace(target) ? target.Trim() : "viewed");

            ResolveEntity(tgtArg, keyArg, (personRef, rErr) =>
            {
                if (personRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Could not resolve person")}}}");
                    return;
                }

                // All 0-context properties on PersonReference!
                var props = new List<string>
                {
                    "UniqueId", "Name", "NameSortOrder", "IsGoalkeeper",
                    "ClubAppearancesThisSeason", "ClubGoalsThisSeason", "ClubAssistsThisSeason", "ClubAverageRatingThisSeason",
                    "InternationalAppearancesThisSeason", "InternationalGoalsThisSeason",
                    "TotalCareerAppearances", "TotalCareerGoals",
                    "PlayerNationalTeamAppearances", "PlayerNationalTeamGoals",
                    "SeasonStatsCombinedRow", "LastFiveClubMatchesForm",
                    "Minutes", "KeyPasses", "Interceptions", "TotalSaves", "TotalSavePercentage",
                    "ExpectedGoalsPrevented", "GoalsPer90", "AssistsPer90", "DistanceRanPer90", "ChancesCreated"
                };

                BindObjProps(personRef, props, 550, false, (vals, _) =>
                {
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                        bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                        long clubApps = TvToLong(vals.GetValueOrDefault("ClubAppearancesThisSeason")) ?? 0;
                        long clubGoals = TvToLong(vals.GetValueOrDefault("ClubGoalsThisSeason")) ?? 0;
                        long clubAssists = TvToLong(vals.GetValueOrDefault("ClubAssistsThisSeason")) ?? 0;
                        double clubAvgRating = TvToDouble(vals.GetValueOrDefault("ClubAverageRatingThisSeason")) ?? 0;
                        long seasonIntlApps = TvToLong(vals.GetValueOrDefault("InternationalAppearancesThisSeason")) ?? 0;
                        long seasonIntlGoals = TvToLong(vals.GetValueOrDefault("InternationalGoalsThisSeason")) ?? 0;
                        long careerApps = TvToLong(vals.GetValueOrDefault("TotalCareerAppearances")) ?? 0;
                        long careerGoals = TvToLong(vals.GetValueOrDefault("TotalCareerGoals")) ?? 0;
                        long intlCaps = TvToLong(vals.GetValueOrDefault("PlayerNationalTeamAppearances")) ?? 0;
                        long intlGoals = TvToLong(vals.GetValueOrDefault("PlayerNationalTeamGoals")) ?? 0;

                        long minutes = TvToStatLong(vals.GetValueOrDefault("Minutes")) ?? 0;
                        long keyPasses = TvToStatLong(vals.GetValueOrDefault("KeyPasses")) ?? 0;
                        long interceptions = TvToStatLong(vals.GetValueOrDefault("Interceptions")) ?? 0;
                        long totalSaves = TvToStatLong(vals.GetValueOrDefault("TotalSaves")) ?? 0;
                        double savePct = TvToStatDouble(vals.GetValueOrDefault("TotalSavePercentage")) ?? 0;
                        double xgPrevented = TvToStatDouble(vals.GetValueOrDefault("ExpectedGoalsPrevented")) ?? 0;
                        double goalsPer90 = TvToStatDouble(vals.GetValueOrDefault("GoalsPer90")) ?? 0;
                        double assistsPer90 = TvToStatDouble(vals.GetValueOrDefault("AssistsPer90")) ?? 0;
                        double distanceRanPer90 = TvToStatDouble(vals.GetValueOrDefault("DistanceRanPer90")) ?? 0;
                        long chancesCreated = TvToStatLong(vals.GetValueOrDefault("ChancesCreated")) ?? 0;

                        var rowTv = vals.GetValueOrDefault("SeasonStatsCombinedRow");
                        var formTv = vals.GetValueOrDefault("LastFiveClubMatchesForm");

                        var rowProps = new List<string>
                        {
                            "Appearances", "StartingAppearances", "SubAppearances",
                            "Goals", "Assists", "AverageRating", "CleanSheets", "Conceded",
                            "YellowCards", "RedCards", "PlayerOfTheMatchAwards",
                            "ExpectedGoals", "ExpectedAssists",
                            "PassCompletionPercentage", "ShotsOnTargetPercentage",
                            "TackleCompletionPercentage", "HeaderCompletionPercentage",
                            "DribblesMade", "Clearances",
                            "SavesHeld", "SavesParried", "SavesTipped",
                            "PenaltiesScored", "PenaltiesSaved"
                        };
                        var formProps = new List<string>
                        {
                            "LastFiveMatchesRating", "LastFiveMatchesGoals",
                            "LastFiveMatchesAssists", "LastFiveMatchesCleanSheets"
                        };

                        Dictionary<string, TypedValue> rowDict = null;
                        Dictionary<string, TypedValue> formDict = null;
                        int subRem = 2;

                        Action emitStats = () =>
                        {
                            long apps = TvToStatLong(rowDict?.GetValueOrDefault("Appearances")) ?? clubApps;
                            long starts = TvToStatLong(rowDict?.GetValueOrDefault("StartingAppearances")) ?? 0;
                            long subs = TvToStatLong(rowDict?.GetValueOrDefault("SubAppearances")) ?? 0;
                            long goals = TvToStatLong(rowDict?.GetValueOrDefault("Goals")) ?? clubGoals;
                            long assists = TvToStatLong(rowDict?.GetValueOrDefault("Assists")) ?? clubAssists;
                            double avgRating = TvToStatDouble(rowDict?.GetValueOrDefault("AverageRating")) ?? clubAvgRating;
                            double xg = TvToStatDouble(rowDict?.GetValueOrDefault("ExpectedGoals")) ?? 0;
                            double xa = TvToStatDouble(rowDict?.GetValueOrDefault("ExpectedAssists")) ?? 0;
                            long potm = TvToStatLong(rowDict?.GetValueOrDefault("PlayerOfTheMatchAwards")) ?? 0;
                            long yellows = TvToStatLong(rowDict?.GetValueOrDefault("YellowCards")) ?? 0;
                            long reds = TvToStatLong(rowDict?.GetValueOrDefault("RedCards")) ?? 0;
                            double passPct = TvToStatDouble(rowDict?.GetValueOrDefault("PassCompletionPercentage")) ?? 0;
                            double shotOnTargetPct = TvToStatDouble(rowDict?.GetValueOrDefault("ShotsOnTargetPercentage")) ?? 0;
                            double tacklePct = TvToStatDouble(rowDict?.GetValueOrDefault("TackleCompletionPercentage")) ?? 0;
                            double headerPct = TvToStatDouble(rowDict?.GetValueOrDefault("HeaderCompletionPercentage")) ?? 0;
                            long dribbles = TvToStatLong(rowDict?.GetValueOrDefault("DribblesMade")) ?? 0;
                            long clearances = TvToStatLong(rowDict?.GetValueOrDefault("Clearances")) ?? 0;
                            long cleanSheets = TvToStatLong(rowDict?.GetValueOrDefault("CleanSheets")) ?? 0;
                            long conceded = TvToStatLong(rowDict?.GetValueOrDefault("Conceded")) ?? 0;
                            long savesHeld = TvToStatLong(rowDict?.GetValueOrDefault("SavesHeld")) ?? 0;
                            long savesParried = TvToStatLong(rowDict?.GetValueOrDefault("SavesParried")) ?? 0;
                            long savesTipped = TvToStatLong(rowDict?.GetValueOrDefault("SavesTipped")) ?? 0;
                            if (totalSaves == 0 && (savesHeld > 0 || savesParried > 0 || savesTipped > 0))
                                totalSaves = savesHeld + savesParried + savesTipped;
                            long penScored = TvToStatLong(rowDict?.GetValueOrDefault("PenaltiesScored")) ?? 0;
                            long penSaved = TvToStatLong(rowDict?.GetValueOrDefault("PenaltiesSaved")) ?? 0;

                            double l5Rating = TvToStatDouble(formDict?.GetValueOrDefault("LastFiveMatchesRating")) ?? 0;
                            long l5Goals = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesGoals")) ?? 0;
                            long l5Assists = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesAssists")) ?? 0;
                            long l5CleanSheets = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesCleanSheets")) ?? 0;

                            var sb = new StringBuilder(1024);
                            sb.Append("{");
                            sb.Append("\"ok\":true,");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                            sb.Append("\"season\":{");
                            sb.Append($"\"apps\":{MiniJson.Num(apps)},");
                            sb.Append($"\"starts\":{MiniJson.Num(starts)},");
                            sb.Append($"\"subs\":{MiniJson.Num(subs)},");
                            sb.Append($"\"minutes\":{MiniJson.Num(minutes)},");
                            sb.Append($"\"goals\":{MiniJson.Num(goals)},");
                            sb.Append($"\"assists\":{MiniJson.Num(assists)},");
                            sb.Append($"\"avgRating\":{MiniJson.Num(avgRating)},");
                            sb.Append($"\"xg\":{MiniJson.Num(xg)},");
                            sb.Append($"\"xa\":{MiniJson.Num(xa)},");
                            sb.Append($"\"goalsPer90\":{MiniJson.Num(goalsPer90)},");
                            sb.Append($"\"assistsPer90\":{MiniJson.Num(assistsPer90)},");
                            sb.Append($"\"distanceRanPer90\":{MiniJson.Num(distanceRanPer90)},");
                            sb.Append($"\"potm\":{MiniJson.Num(potm)},");
                            sb.Append($"\"yellowCards\":{MiniJson.Num(yellows)},");
                            sb.Append($"\"redCards\":{MiniJson.Num(reds)},");
                            sb.Append($"\"passPct\":{MiniJson.Num(passPct)},");
                            sb.Append($"\"shotOnTargetPct\":{MiniJson.Num(shotOnTargetPct)},");
                            sb.Append($"\"tacklePct\":{MiniJson.Num(tacklePct)},");
                            sb.Append($"\"headerPct\":{MiniJson.Num(headerPct)},");
                            sb.Append($"\"keyPasses\":{MiniJson.Num(keyPasses)},");
                            sb.Append($"\"chancesCreated\":{MiniJson.Num(chancesCreated)},");
                            sb.Append($"\"dribbles\":{MiniJson.Num(dribbles)},");
                            sb.Append($"\"interceptions\":{MiniJson.Num(interceptions)},");
                            sb.Append($"\"clearances\":{MiniJson.Num(clearances)},");
                            sb.Append($"\"cleanSheets\":{MiniJson.Num(cleanSheets)},");
                            sb.Append($"\"conceded\":{MiniJson.Num(conceded)},");
                            sb.Append($"\"totalSaves\":{MiniJson.Num(totalSaves)},");
                            sb.Append($"\"savePct\":{MiniJson.Num(savePct)},");
                            sb.Append($"\"xgPrevented\":{MiniJson.Num(xgPrevented)},");
                            sb.Append($"\"penaltiesScored\":{MiniJson.Num(penScored)},");
                            sb.Append($"\"penaltiesSaved\":{MiniJson.Num(penSaved)}");
                            sb.Append("},\"lastFive\":{");
                            sb.Append($"\"rating\":{MiniJson.Num(l5Rating)},");
                            sb.Append($"\"goals\":{MiniJson.Num(l5Goals)},");
                            sb.Append($"\"assists\":{MiniJson.Num(l5Assists)},");
                            sb.Append($"\"cleanSheets\":{MiniJson.Num(l5CleanSheets)}");
                            sb.Append("},\"career\":{");
                            sb.Append($"\"apps\":{MiniJson.Num(careerApps)},");
                            sb.Append($"\"goals\":{MiniJson.Num(careerGoals)},");
                            sb.Append($"\"intlCaps\":{MiniJson.Num(intlCaps)},");
                            sb.Append($"\"intlGoals\":{MiniJson.Num(intlGoals)},");
                            sb.Append($"\"seasonIntlApps\":{MiniJson.Num(seasonIntlApps)},");
                            sb.Append($"\"seasonIntlGoals\":{MiniJson.Num(seasonIntlGoals)}");
                            sb.Append("}}");
                            onDone(sb.ToString());
                        };

                        ReadDynamicOrInteropProps(rowTv, rowProps, 350, d => { rowDict = d; if (Interlocked.Decrement(ref subRem) == 0) emitStats(); });
                        ReadDynamicOrInteropProps(formTv, formProps, 350, d => { formDict = d; if (Interlocked.Decrement(ref subRem) == 0) emitStats(); });
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            });
        }

        // ==================== /api/youth-intake (Club Youth Intake Preview & Status) ====================
        private void HandleYouthIntake(string refKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", refKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }
                    CaptureSaveGuid(clubRef);

                    Action<InteropReference> bindYouthOnClub = effTeamRef =>
                    {
                        var yProps = new List<string>
                        {
                            "UniqueId", "Name", "DaysUntilYouthIntake", "IntakeDate",
                            "YouthIntakeFeedbackString", "YouthIntakeLevel", "YouthIntakeRating",
                            "YouthSetupCategory", "YouthCandidatesPreview",
                            "YouthCandidatesCount", "YouthCandidatesRanked"
                        };

                        BindObjPropsWithContext(clubRef, yProps, 550, false, _cachedMgrRef, effTeamRef ?? _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            try
                            {
                                string clubName = TvToStr(vals.GetValueOrDefault("Name"));
                                long daysUntil = TvToLong(vals.GetValueOrDefault("DaysUntilYouthIntake")) ?? -1;
                                string intakeDate = FormatDateOrStr(vals.GetValueOrDefault("IntakeDate"));
                                string feedback = TvToStr(vals.GetValueOrDefault("YouthIntakeFeedbackString"));
                                long level = TvToLong(vals.GetValueOrDefault("YouthIntakeLevel")) ?? 0;
                                long rating = TvToLong(vals.GetValueOrDefault("YouthIntakeRating")) ?? 0;
                                string setupCategory = TvToStr(vals.GetValueOrDefault("YouthSetupCategory"));
                                long candidatesCount = TvToLong(vals.GetValueOrDefault("YouthCandidatesCount")) ?? 0;

                                var previewTv = vals.GetValueOrDefault("YouthCandidatesPreview");
                                var rankedTv = vals.GetValueOrDefault("YouthCandidatesRanked");

                                Dictionary<string, TypedValue> previewDict = null;
                                Dictionary<string, TypedValue> rankedDict = null;
                                int subRem = 2;

                                Action emitYouth = () =>
                                {
                                    string previewTitle = TvToStrOrDyn(previewDict?.GetValueOrDefault("Title"));
                                    string previewDesc = TvToStrOrDyn(previewDict?.GetValueOrDefault("YouthIntakeDescription"));
                                    string previewStatus = TvToStrOrDyn(previewDict?.GetValueOrDefault("YouthIntakeStatus"));

                                    string grade = TvToStrOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeGrade"));
                                    long rankedRating = TvToLongOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeRating")) ?? rating;
                                    string rankedStatus = TvToStrOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeStatus"));
                                    string status = !string.IsNullOrEmpty(rankedStatus) ? rankedStatus : previewStatus;
                                    if (string.IsNullOrEmpty(intakeDate))
                                        intakeDate = FormatDateOrStr(rankedDict?.GetValueOrDefault("EndDate"));

                                    var sb = new StringBuilder(512);
                                    sb.Append("{");
                                    sb.Append("\"ok\":true,");
                                    sb.Append($"\"clubName\":{MiniJson.Esc(clubName)},");
                                    sb.Append($"\"daysUntilIntake\":{MiniJson.Num(daysUntil)},");
                                    sb.Append($"\"intakeDate\":{MiniJson.Esc(intakeDate)},");
                                    sb.Append($"\"feedback\":{MiniJson.Esc(feedback)},");
                                    sb.Append($"\"level\":{MiniJson.Num(level)},");
                                    sb.Append($"\"rating\":{MiniJson.Num(rankedRating)},");
                                    sb.Append($"\"setupCategory\":{MiniJson.Esc(setupCategory)},");
                                    sb.Append($"\"candidatesCount\":{MiniJson.Num(candidatesCount)},");
                                    sb.Append($"\"grade\":{MiniJson.Esc(grade)},");
                                    sb.Append($"\"status\":{MiniJson.Esc(status)},");
                                    sb.Append($"\"previewTitle\":{MiniJson.Esc(previewTitle)},");
                                    sb.Append($"\"previewDescription\":{MiniJson.Esc(previewDesc)}");
                                    sb.Append("}");
                                    onDone(sb.ToString());
                                };

                                ReadDynamicOrInteropProps(previewTv, new List<string> { "Title", "YouthIntakeDescription", "YouthIntakeStatus" }, 300, d =>
                                {
                                    previewDict = d;
                                    if (Interlocked.Decrement(ref subRem) == 0) emitYouth();
                                });
                                ReadDynamicOrInteropProps(rankedTv, new List<string> { "YouthIntakeGrade", "YouthIntakeRating", "YouthIntakeStatus", "EndDate" }, 300, d =>
                                {
                                    rankedDict = d;
                                    if (Interlocked.Decrement(ref subRem) == 0) emitYouth();
                                });
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        });
                    };

                    if (string.IsNullOrWhiteSpace(refKey) && _cachedTeamRef != null)
                    {
                        bindYouthOnClub(_cachedTeamRef);
                    }
                    else
                    {
                        BindObjProps(clubRef, new List<string> { "MainTeam" }, 350, false, (cv, _) =>
                        {
                            var mt = cv.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            bindYouthOnClub(mt ?? _cachedTeamRef);
                        });
                    }
                });
            });
        }

        // ==================== /api/shortlists (In-Game Player & Staff Shortlists) ====================
        private void HandleShortlists(string kind, int? requestedIndex, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"shortlists\":[],\"items\":[]}}"); return; }

            bool isPlayer = !string.Equals((kind ?? "player").Trim(), "staff", StringComparison.OrdinalIgnoreCase);
            string normKind = isPlayer ? "player" : "staff";

            Action run = () =>
            {
                int doneFlag = 0;
                Action<string> finishSl = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    try { onDone(json); } catch { }
                    if (_shortlistQueue.Count > 0)
                    {
                        var next = _shortlistQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _shortlistBusy = false;
                    }
                };

                if (isCancelled != null && isCancelled())
                {
                    finishSl($"{{\"ok\":false,\"error\":\"Request cancelled\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                    return;
                }

                RunShortlistsInternal(isPlayer, normKind, requestedIndex, isCancelled, finishSl);
            };

            if (_shortlistBusy)
                _shortlistQueue.Enqueue(run);
            else
            {
                _shortlistBusy = true;
                run();
            }
        }

        private void RunShortlistsInternal(bool isPlayer, string normKind, int? requestedIndex, Func<bool> isCancelled, Action<string> onDone)
        {
            Func<bool> aborted = () => isCancelled != null && isCancelled();
            Action replyCancelled = () =>
                onDone($"{{\"ok\":false,\"error\":\"Request cancelled\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");

            EnsureContextRefsThen(() =>
            {
                if (aborted()) { replyCancelled(); return; }

                var mgrRef = _cachedMgrRef;
                var teamRef = _cachedTeamRef;
                if (mgrRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":\"No active manager loaded\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                    return;
                }

                var slCtx = new Dictionary<string, TypedValue>
                {
                    ["IsPlayerRecruitment"] = TypedValue.Create(isPlayer)
                };
                var mgrProps = new List<string> { "HumanShortlists", "HumanSelectedShortlist", "HumanShortlistSearchType" };

                BindObjPropsWithContextCore(
                    mgrRef,
                    mgrProps,
                    500,
                    false,
                    mgrRef,
                    teamRef,
                    _cachedClubRef,
                    slCtx,
                    null,
                    SettleDebounceMs,
                    (vals, _, __) =>
                    {
                        if (aborted()) { replyCancelled(); return; }

                        try
                        {
                            var slListTv = vals.GetValueOrDefault("HumanShortlists");
                            var origSelTv = vals.GetValueOrDefault("HumanSelectedShortlist");
                            var searchTypeTv = vals.GetValueOrDefault("HumanShortlistSearchType");

                            var rawSummaries = slListTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            int slCount = rawSummaries != null ? rawSummaries.Count : 0;

                            var parsedLists = new (int index, string name, string countText, bool isActive, bool isDefault, TypedValue rawTv)[slCount];
                            var summaryProps = new List<string> { "DisplayString", "CountString", "Index", "HumanShortlistIsActive", "IsDefault" };

                            int origIdx = -1;
                            if (origSelTv != null && !origSelTv.IsNull)
                            {
                                var origDyn = origSelTv.Get()?.TryCast<DynamicReference>();
                                if (origDyn != null)
                                    origIdx = (int)(TvToLong(ReadDynamicProp(origDyn, "Index")) ?? -1);
                            }

                            Action afterSummariesParsed = () =>
                            {
                                if (aborted()) { replyCancelled(); return; }

                                int activeIdx = origIdx;
                                TypedValue origFallbackTv = null;
                                TypedValue targetSummaryTv = null;
                                var slJsons = new List<string>(slCount);

                                for (int i = 0; i < parsedLists.Length; i++)
                                {
                                    var s = parsedLists[i];
                                    if (s.rawTv == null) continue;
                                    if (s.isActive)
                                    {
                                        if (activeIdx < 0) activeIdx = s.index;
                                        if (origFallbackTv == null) origFallbackTv = s.rawTv;
                                    }
                                    if (requestedIndex.HasValue && s.index == requestedIndex.Value)
                                        targetSummaryTv = s.rawTv;
                                    slJsons.Add($"{{\"index\":{MiniJson.Num(s.index)},\"name\":{MiniJson.Esc(s.name)},\"countText\":{MiniJson.Esc(s.countText)},\"isActive\":{(s.isActive ? "true" : "false")},\"isDefault\":{(s.isDefault ? "true" : "false")}}}");
                                }

                                int selectedIndex = requestedIndex.HasValue && targetSummaryTv != null ? requestedIndex.Value : activeIdx;
                                TypedValue restoreTv = (origSelTv != null && !origSelTv.IsNull) ? origSelTv : origFallbackTv;

                                if (searchTypeTv == null || searchTypeTv.IsNull || teamRef == null)
                                {
                                    onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}");
                                    return;
                                }

                                var psScope = new BindingScope();
                                var psCtx = new Dictionary<string, TypedValue> { ["Type"] = searchTypeTv };
                                BindObjPropsWithContextCore(
                                    mgrRef,
                                    new List<string> { "HumanPersonSearch" },
                                    500,
                                    true,
                                    mgrRef,
                                    teamRef,
                                    _cachedClubRef,
                                    psCtx,
                                    psScope,
                                    SettleDebounceMs,
                                    (psVals, ___, ____) =>
                                    {
                                        if (aborted())
                                        {
                                            psScope.Dispose(_bindings);
                                            replyCancelled();
                                            return;
                                        }

                                        var personSearchRef = psVals.GetValueOrDefault("HumanPersonSearch")?.Get()?.TryCast<InteropReference>();
                                        if (personSearchRef == null)
                                        {
                                            psScope.Dispose(_bindings);
                                            onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}");
                                            return;
                                        }

                                        bool switched = requestedIndex.HasValue && targetSummaryTv != null && requestedIndex.Value != activeIdx;

                                        Action<Action> restoreShortlistAndDispose = afterRestore =>
                                        {
                                            bool dispatchedRestore = false;
                                            if (switched && restoreTv != null && !restoreTv.IsNull)
                                            {
                                                try
                                                {
                                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSelectShortlist, personSearchRef, restoreTv);
                                                    dispatchedRestore = true;
                                                }
                                                catch { }
                                            }
                                            if (dispatchedRestore)
                                            {
                                                // [HIGH-5] Delay psScope disposal 150ms so C++ finishes processing the restore EventFmxSelectShortlist
                                                RunDelayed(150, () =>
                                                {
                                                    try { psScope.Dispose(_bindings); } catch { }
                                                    afterRestore?.Invoke();
                                                });
                                            }
                                            else
                                            {
                                                try { psScope.Dispose(_bindings); } catch { }
                                                afterRestore?.Invoke();
                                            }
                                        };

                                        Action readPersonList = () =>
                                        {
                                            if (aborted())
                                            {
                                                restoreShortlistAndDispose(replyCancelled);
                                                return;
                                            }

                                            BindObjProps(personSearchRef, new List<string> { "PersonList" }, 500, false, (plVals, _____) =>
                                            {
                                                var people = plVals.GetValueOrDefault("PersonList")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();

                                                if (aborted())
                                                {
                                                    restoreShortlistAndDispose(replyCancelled);
                                                    return;
                                                }

                                                if (people == null || people.Count == 0)
                                                {
                                                    restoreShortlistAndDispose(() =>
                                                        onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}"));
                                                    return;
                                                }

                                                int take = Math.Min(people.Count, 150);
                                                var itemJsons = new string[take];
                                                int rem = take + 1; // +1 gate ensures restore + delayed psScope.Dispose settle before completion
                                                var pProps = new List<string>
                                                {
                                                    "UniqueId", "Name", "NameSortOrder", "Age",
                                                    "PositionCombinedString", "NaturalPositionShortString", "NationalityText",
                                                    "PlayerCurrentAbility", "PlayerPotentialAbility",
                                                    "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                                                    "ContextContractWeeklyWage", "TransferValueRange",
                                                    "IsPlayer", "IsNonPlayer", "IsInjured",
                                                    "ContractClub", "FullContract"
                                                };

                                                Action finishItem = () =>
                                                {
                                                    if (Interlocked.Decrement(ref rem) == 0)
                                                    {
                                                        if (aborted())
                                                        {
                                                            replyCancelled();
                                                            return;
                                                        }
                                                        var valid = itemJsons.Where(x => x != null).ToList();
                                                        onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":{MiniJson.Num(valid.Count)},\"items\":[{string.Join(",", valid)}]}}");
                                                    }
                                                };

                                                // Restore original active shortlist immediately after reading PersonList (psScope stays alive 150ms)
                                                restoreShortlistAndDispose(finishItem);

                                                for (int pi = 0; pi < take; pi++)
                                                {
                                                    int slot = pi;
                                                    if (aborted()) { finishItem(); continue; }
                                                    var pref = people[pi]?.Get()?.TryCast<InteropReference>();
                                                    if (pref == null) { finishItem(); continue; }
                                                    CaptureSaveGuid(pref);

                                                    BindObjPropsWithContext(pref, pProps, 500, false, mgrRef, teamRef, _cachedClubRef, (pv, ______) =>
                                                    {
                                                        bool delegatedSub = false;
                                                        try
                                                        {
                                                            if (aborted()) return;

                                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"sl_{MiniJson.Num(slot)}");
                                                            CacheEntity(refKey, pref);
                                                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                                            string name = TvToStr(pv.GetValueOrDefault("Name"));
                                                            if (string.IsNullOrEmpty(name)) name = TvToStr(pv.GetValueOrDefault("NameSortOrder"));
                                                            long age = TvToLong(pv.GetValueOrDefault("Age")) ?? 0;
                                                            string pos = TvToStr(pv.GetValueOrDefault("PositionCombinedString"));
                                                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(pv.GetValueOrDefault("NaturalPositionShortString"));
                                                            string nat = TvToStr(pv.GetValueOrDefault("NationalityText"));

                                                            long pca = TvToLong(pv.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                            long ppa = TvToLong(pv.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                            long nca = TvToLong(pv.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                                            long npa = TvToLong(pv.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                                            bool isP = TvToBool(pv.GetValueOrDefault("IsPlayer")) || IsPlayerAbilities(pca, ppa);
                                                            bool isNp = TvToBool(pv.GetValueOrDefault("IsNonPlayer")) || !isP;
                                                            bool usePlayerVals = isPlayer ? isP : !isNp;
                                                            long ca = usePlayerVals ? pca : nca;
                                                            long pa = usePlayerVals ? ppa : npa;
                                                            long wage = TvToLongOrDyn(pv.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                                            string valRange = TvToTransferValueRange(pv.GetValueOrDefault("TransferValueRange"));
                                                            bool isInjured = TvToBool(pv.GetValueOrDefault("IsInjured"));

                                                            var clubRef = pv.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                                            var contractRef = pv.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                                                            bool isUnemployed = clubRef == null;

                                                            Action<string, string> emitEntry = (clubName, contractExpiry) =>
                                                            {
                                                                var sb = new StringBuilder(448);
                                                                sb.Append("{");
                                                                sb.Append($"\"index\":{MiniJson.Num(dbIdx)},");
                                                                sb.Append($"\"kind\":{(usePlayerVals ? "\"player\"" : "\"staff\"")},");
                                                                sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                                                sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                                sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                                sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                                sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                                sb.Append($"\"nationality\":{MiniJson.Esc(nat)},");
                                                                sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                                                                sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                                sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                                sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                                                                sb.Append($"\"value\":{MiniJson.Esc(valRange)},");
                                                                sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                                                                sb.Append($"\"isPlayer\":{(isP ? "true" : "false")},");
                                                                sb.Append($"\"isNonPlayer\":{(isNp ? "true" : "false")},");
                                                                sb.Append($"\"isUnemployed\":{(isUnemployed ? "true" : "false")},");
                                                                sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")}");
                                                                sb.Append("}");
                                                                itemJsons[slot] = sb.ToString();
                                                                finishItem();
                                                            };

                                                            int subRem = (clubRef != null ? 1 : 0) + (contractRef != null ? 1 : 0);
                                                            if (subRem == 0)
                                                            {
                                                                delegatedSub = true;
                                                                emitEntry("", "");
                                                                return;
                                                            }

                                                            delegatedSub = true;
                                                            string cName = "";
                                                            string cExp = "";
                                                            Action subDone = () =>
                                                            {
                                                                if (Interlocked.Decrement(ref subRem) == 0)
                                                                    emitEntry(cName, cExp);
                                                            };
                                                            if (clubRef != null)
                                                            {
                                                                BindObjProps(clubRef, new List<string> { "Name" }, 220, false, (cv, _______) =>
                                                                {
                                                                    try { cName = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                                                                    subDone();
                                                                });
                                                            }
                                                            if (contractRef != null)
                                                            {
                                                                BindObjPropsWithContext(contractRef, new List<string> { "EndDateShortText" }, 220, false, mgrRef, teamRef, _cachedClubRef, (fv, _______) =>
                                                                {
                                                                    try { cExp = TvToStrOrDyn(fv.GetValueOrDefault("EndDateShortText")); } catch { }
                                                                    subDone();
                                                                });
                                                            }
                                                        }
                                                        catch { }
                                                        finally { if (!delegatedSub) finishItem(); }
                                                    });
                                                }
                                            });
                                        };

                                        if (switched)
                                        {
                                            if (aborted())
                                            {
                                                psScope.Dispose(_bindings);
                                                replyCancelled();
                                                return;
                                            }
                                            try
                                            {
                                                _interop.SendEvent((uint)InteropEventIDs.EventFmxSelectShortlist, personSearchRef, targetSummaryTv);
                                                RunDelayed(180, readPersonList);
                                            }
                                            catch
                                            {
                                                switched = false;
                                                readPersonList();
                                            }
                                        }
                                        else
                                        {
                                            readPersonList();
                                        }
                                    });
                            };

                            if (slCount == 0)
                            {
                                afterSummariesParsed();
                                return;
                            }

                            int sumRem = slCount;
                            for (int i = 0; i < slCount; i++)
                            {
                                int slot = i;
                                var sumTv = rawSummaries[i];
                                if (aborted() || sumTv == null || sumTv.IsNull)
                                {
                                    if (Interlocked.Decrement(ref sumRem) == 0) afterSummariesParsed();
                                    continue;
                                }
                                ReadDynamicOrInteropProps(sumTv, summaryProps, 250, d =>
                                {
                                    try
                                    {
                                        string sName = TvToStrOrDyn(d.GetValueOrDefault("DisplayString"));
                                        string sCount = TvToStrOrDyn(d.GetValueOrDefault("CountString"));
                                        int sIdx = (int)(TvToLongOrDyn(d.GetValueOrDefault("Index")) ?? slot);
                                        bool sActive = TvToBool(d.GetValueOrDefault("HumanShortlistIsActive"));
                                        bool sDef = TvToBool(d.GetValueOrDefault("IsDefault"));
                                        parsedLists[slot] = (sIdx, sName, sCount, sActive, sDef, sumTv);
                                    }
                                    catch { }
                                    finally { if (Interlocked.Decrement(ref sumRem) == 0) afterSummariesParsed(); }
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                        }
                    });
            });
        }
    }
}
