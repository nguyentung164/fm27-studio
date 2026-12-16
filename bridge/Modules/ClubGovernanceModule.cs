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
    internal static class ClubGovernanceHelper
    {
        public const int MaxPromises = 35;
        public const int MaxBoardRequests = 25;
        public const int MaxAffiliates = 20;
        public const int MaxCaptainCandidates = 10;

        public static readonly string[] ManagerPromiseProps = new[]
        {
            "HumanActivePromisesCount",
            "HumanCompletedPromisesCount",
            "HumanActivePromisesMadeList",
            "HumanPlayerPromises",
            "HumanBoardPromises",
            "HumanOtherManagerPromises"
        };

        public static readonly string[] PromiseItemProps = new[]
        {
            "InteractionPromiseTitle",
            "InteractionPromiseDescription",
            "InteractionPromisePromiser",
            "TargetTitle",
            "InteractionPromiseStatusText",
            "InteractionPromiseDaysRemaining",
            "InteractionPromiseDurationText",
            "InteractionPromiseTimePassedPercentage",
            "InteractionPromiseOngoing",
            "StartDate",
            "EndDate",
            "InteractionPromiseProgressFlag"
        };

        public static readonly string[] ClubGovernanceProps = new[]
        {
            "Name",
            "UniqueId",
            "ActiveBoardRequestsCount",
            "BoardRequests",
            "AffiliatedClubsCount",
            "AffiliatedClubsDetailsList",
            "AffiliatedClubsList",
            "CodeOfConduct",
            "BoardCulture",
            "SupporterBoardInfluenceString",
            "IsInTakeoverProcess",
            "ChairmanLookingToSellNotInTakeover"
        };

        public static readonly string[] BoardRequestItemProps = new[]
        {
            "Name",
            "Status",
            "Outcome",
            "StartDate",
            "EndDate"
        };

        public static readonly string[] AffiliateItemProps = new[]
        {
            "UniqueId",
            "Name",
            "ClubName",
            "Club",
            "AffiliateClub",
            "OtherClub",
            "Type",
            "LinkType",
            "RelationshipType",
            "Description",
            "AffiliateClubLinkStrings",
            "Benefits",
            "Terms",
            "AnnualFee",
            "Fee",
            "FeeString",
            "CanCancelAffiliateLink"
        };

        public static readonly string[] CodeOfConductProps = new[]
        {
            "Status",
            "OffencesThisSeasonString",
            "MostRecentOffenceString",
            "CanEdit"
        };

        public static readonly string[] TeamLeadershipProps = new[]
        {
            "Name",
            "Captain",
            "ViceCaptain",
            "CaptainCandidates",
            "Players",
            "JobSecurityStatus"
        };

        public static readonly string[] CaptainPersonFullProps = new[]
        {
            "UniqueId",
            "FullName",
            "Name",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "SquadNumber",
            "AttributeLeadership",
            "Leadership",
            "AttributeTeamwork",
            "Teamwork",
            "AttributeDetermination",
            "Determination"
        };

        public static readonly string[] CaptainPersonLiteProps = new[]
        {
            "UniqueId",
            "FullName",
            "Name",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "SquadNumber"
        };

        public static string ClassifyPromiseRisk(int daysRemaining, double timePassedPct, string statusText, bool ongoing, string durationText = "")
        {
            string s = MiniJson.CleanRichText(statusText ?? "").Trim().ToLowerInvariant();
            string d = MiniJson.CleanRichText(durationText ?? "").Trim().ToLowerInvariant();
            string combined = string.IsNullOrEmpty(s) ? d : (string.IsNullOrEmpty(d) ? s : (s + " " + d));
            double pct = NormalizeTimePassedPct(timePassedPct);

            bool isBroken = s.Contains("broken") || s.Contains("failed") || s.Contains("unhappy")
                || s.Contains("furious") || s.Contains("angry") || s.Contains("critical")
                || s.Contains("urgent") || s.Contains("dissatisfied") || s.Contains("disappointed")
                || s.Contains("breach")
                || s.Contains("bị phá") || s.Contains("thất bại") || s.Contains("nguy cấp")
                || s.Contains("không hài lòng")
                || d.Contains("broken") || d.Contains("failed")
                || d.Contains("bị phá") || d.Contains("thất bại");

            if (!isBroken && (combined.Contains("completed") || combined.Contains("fulfilled") || combined.Contains("kept")
                || combined.Contains("honoured") || combined.Contains("honored") || combined.Contains("succeeded")
                || combined.Contains("achieved") || combined.Contains("resolved")
                || combined.Contains("hoàn thành") || combined.Contains("đã giữ") || combined.Contains("thành công")))
            {
                return "completed";
            }

            if (isBroken)
            {
                return "critical";
            }

            if (s.Contains("concern") || s.Contains("warning") || s.Contains("risk")
                || s.Contains("behind") || s.Contains("doubt") || s.Contains("waiting")
                || s.Contains("unconvinced") || s.Contains("slow")
                || s.Contains("lo ngại") || s.Contains("cảnh báo") || s.Contains("chậm tiến độ"))
            {
                return "warning";
            }

            if (!ongoing)
            {
                if (daysRemaining < 0 || pct >= 99.5)
                    return "completed";
                if (daysRemaining >= 0 && daysRemaining <= 14)
                    return "critical";
                if (pct >= 85.0)
                    return "critical";
                if (daysRemaining >= 0 && daysRemaining <= 45)
                    return "warning";
                if (pct >= 65.0)
                    return "warning";
            }
            else
            {
                if (daysRemaining > 0 && daysRemaining <= 14)
                    return "critical";
                if (pct >= 85.0)
                    return "critical";
                if (daysRemaining > 0 && daysRemaining <= 45)
                    return "warning";
                if (pct >= 65.0)
                    return "warning";
            }

            return "safe";
        }

        public static string FormatBoardRequestStatus(string rawStatus, string outcome)
        {
            string s = MiniJson.CleanRichText(rawStatus ?? "").Trim();
            string o = MiniJson.CleanRichText(outcome ?? "").Trim();
            if (string.IsNullOrEmpty(s)) return "";
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int code))
            {
                if (!string.IsNullOrEmpty(o))
                    return "";
                switch (code)
                {
                    case 1: return "Đang xem xét";
                    case 2: return "Đã chấp thuận";
                    case 3: return "Đã từ chối";
                    case 4: return "Đang triển khai";
                    case 5: return "Đã hoàn tất";
                    default: return "";
                }
            }
            return s;
        }

        public static string FormatCodeOfConductStatus(string rawStatus, long statusCode)
        {
            string s = MiniJson.CleanRichText(rawStatus ?? "").Trim();
            bool isBareInt = string.IsNullOrEmpty(s)
                || int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out _);
            if (isBareInt)
            {
                int code = int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed)
                    ? parsed
                    : (int)statusCode;
                switch (code)
                {
                    case 0: return "Chưa áp dụng";
                    case 1: return "Đang áp dụng";
                    case 2: return "Cần xem xét";
                    default: return "";
                }
            }
            return s;
        }

        public static bool NormalizeGovernanceAction(string op, out ActionID actionId)
        {
            string norm = (op ?? "").Trim().ToLowerInvariant();
            switch (norm)
            {
                case "make_board_request":
                    actionId = ActionID.MakeBoardRequest;
                    return true;
                case "request_affiliate":
                    actionId = ActionID.ClubRequestAffiliateLink;
                    return true;
                case "request_senior_affiliate":
                    actionId = ActionID.ClubRequestSeniorAffiliateLink;
                    return true;
                case "request_new_contract":
                    actionId = ActionID.ClubRequestManagerNewContract;
                    return true;
                case "adjust_budget_transfer_wage":
                    actionId = ActionID.ClubBudgetAdjustmentTransfersAndWages;
                    return true;
                case "adjust_budget_scouting":
                    actionId = ActionID.ClubBudgetAdjustmentScouting;
                    return true;
                case "remove_board_objective":
                    actionId = ActionID.ClubRemoveBoardObjective;
                    return true;
                case "place_coach_advert":
                    actionId = ActionID.PlaceCoachingJobAdvert;
                    return true;
                case "place_scout_advert":
                    actionId = ActionID.PlaceScoutingJobAdvert;
                    return true;
                case "place_medical_advert":
                    actionId = ActionID.PlaceMedicalJobAdvert;
                    return true;
                case "make_captain":
                    actionId = ActionID.PlayerMakeCaptain;
                    return true;
                case "make_vice_captain":
                    actionId = ActionID.PlayerMakeViceCaptain;
                    return true;
                // FM.GamePlugin.ActionID exposes PersonSetPlayersTransferStatus / PersonRemovePlayersFromLoanList / PersonRemovePlayersFromTransferList
                // (there is no TransferLoanList / TransferTransferList enum member).
                case "loan_list_player":
                    actionId = ActionID.PersonSetPlayersTransferStatus;
                    return true;
                case "remove_loan_list":
                    actionId = ActionID.PersonRemovePlayersFromLoanList;
                    return true;
                case "remove_transfer_list":
                    actionId = ActionID.PersonRemovePlayersFromTransferList;
                    return true;
                default:
                    actionId = ActionID.None;
                    return false;
            }
        }

        public static bool IsPlayerTargetedGovernanceAction(ActionID actionId)
        {
            return actionId == ActionID.PlayerMakeCaptain
                || actionId == ActionID.PlayerMakeViceCaptain
                || actionId == ActionID.PersonSetPlayersTransferStatus
                || actionId == ActionID.PersonRemovePlayersFromLoanList
                || actionId == ActionID.PersonRemovePlayersFromTransferList;
        }

        public static bool NormalizeSetPieceSyncOp(string op, out InteropEventIDs eventId)
        {
            string norm = (op ?? "").Trim().ToLowerInvariant();
            switch (norm)
            {
                case "captain_quick_pick":
                    eventId = InteropEventIDs.EventFmxCaptainQuickPick;
                    return true;
                case "swap_captain_candidates":
                    eventId = InteropEventIDs.EventFmxSetPieceSwapCaptainCandidates;
                    return true;
                case "add_captain_standin":
                    eventId = InteropEventIDs.EventFmxAddCandidatesToCaptainStandin;
                    return true;
                case "swap_penalty_candidates":
                    eventId = InteropEventIDs.EventFmxSetPieceSwapPenaltyCandidates;
                    return true;
                case "refresh_responsibilities":
                    eventId = InteropEventIDs.EventFmxSetPieceRefreshResponsibilities;
                    return true;
                case "request_tactic_update":
                    eventId = InteropEventIDs.EventFmxSetPieceRequestTacticUpdate;
                    return true;
                case "confirm_strategy":
                    eventId = InteropEventIDs.EventFmxSetPieceStrategyConfirmed;
                    return true;
                default:
                    eventId = InteropEventIDs.None;
                    return false;
            }
        }

        public static double NormalizeTimePassedPct(double? raw)
        {
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value))
                return 0.0;
            double v = raw.Value;
            if (v > 0.0 && v < 1.0)
                v *= 100.0;
            if (v < 0.0) return 0.0;
            if (v > 100.0) return 100.0;
            return Math.Round(v, 1);
        }

        public static int ComputeDaysRemaining(string endDateIso, string gameDateIso, long? directDays)
        {
            if (directDays.HasValue && directDays.Value >= -365 && directDays.Value <= 3650)
                return (int)directDays.Value;

            if (!string.IsNullOrEmpty(endDateIso) && !string.IsNullOrEmpty(gameDateIso)
                && System.DateTime.TryParseExact(endDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var endDt)
                && System.DateTime.TryParseExact(gameDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var gameDt))
            {
                return (int)Math.Round((endDt - gameDt).TotalDays);
            }

            return -1;
        }

        public static double ComputeDateProgressPct(string startDateIso, string endDateIso, string gameDateIso)
        {
            if (string.IsNullOrEmpty(startDateIso) || string.IsNullOrEmpty(endDateIso) || string.IsNullOrEmpty(gameDateIso))
                return 0.0;
            if (!System.DateTime.TryParseExact(startDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var startDt))
                return 0.0;
            if (!System.DateTime.TryParseExact(endDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var endDt))
                return 0.0;
            if (!System.DateTime.TryParseExact(gameDateIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var gameDt))
                return 0.0;

            double totalDays = (endDt - startDt).TotalDays;
            if (totalDays <= 0.0) return 0.0;
            double elapsedDays = (gameDt - startDt).TotalDays;
            double pct = (elapsedDays / totalDays) * 100.0;
            if (pct < 0.0) return 0.0;
            if (pct > 100.0) return 100.0;
            return Math.Round(pct, 1);
        }

        public static int ExtractLeadingInt(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return 0;
            string s = MiniJson.CleanRichText(text);
            int acc = 0;
            bool found = false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c >= '0' && c <= '9')
                {
                    found = true;
                    acc = acc * 10 + (c - '0');
                    if (acc > 100000) return acc;
                }
                else if (found)
                {
                    break;
                }
            }
            return found ? acc : 0;
        }

        public static string InferPromiseCategory(string sourceCategory, string title, string targetTitle, string promiser)
        {
            string src = (sourceCategory ?? "").Trim().ToLowerInvariant();
            if (src == "player" || src == "board" || src == "manager")
                return src;

            string combined = ((title ?? "") + " " + (targetTitle ?? "") + " " + (promiser ?? "")).ToLowerInvariant();
            if (combined.Contains("board") || combined.Contains("chairman") || combined.Contains("owner")
                || combined.Contains("ban lãnh đạo") || combined.Contains("blđ") || combined.Contains("chủ tịch"))
            {
                return "board";
            }
            if (combined.Contains("manager") || combined.Contains("hlv"))
                return "manager";
            if (!string.IsNullOrWhiteSpace(promiser))
                return "player";
            return "other";
        }

        public static bool IsBoardRequestActive(string status, string outcome)
        {
            string s = MiniJson.CleanRichText(status ?? "").Trim().ToLowerInvariant();
            string o = MiniJson.CleanRichText(outcome ?? "").Trim().ToLowerInvariant();
            if (s.Contains("active") || s.Contains("pending") || s.Contains("progress")
                || s.Contains("underway") || s.Contains("planned") || s.Contains("đang"))
            {
                return true;
            }
            if (s.Contains("reject") || s.Contains("refus") || s.Contains("cancel") || s.Contains("complete")
                || s.Contains("finish") || s.Contains("denied") || s.Contains("từ chối") || s.Contains("hoàn thành"))
            {
                return false;
            }
            if (o.Contains("reject") || o.Contains("refus") || o.Contains("denied") || o.Contains("từ chối"))
                return false;
            return string.IsNullOrEmpty(o);
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class ClubGovPromiseSeed
        {
            public TypedValue RawTv;
            public string Category;
            public string DedupKey;
        }

        private sealed class ClubGovPromiseRow
        {
            public string Json;
            public string Risk;
            public string DedupKey;
        }

        private sealed class ClubGovPromisesResult
        {
            public int ActiveCount;
            public int CompletedCount;
            public int CriticalCount;
            public int WarningCount;
            public int SafeCount;
            public List<string> PromiseJsons = new List<string>();
        }

        private sealed class ClubGovClubResult
        {
            public string ClubName = "";
            public long ClubUid;
            public string BoardCulture = "";
            public string SupporterBoardInfluence = "";
            public bool IsInTakeoverProcess;
            public bool ChairmanLookingToSell;
            public int ActiveBoardRequestsCount;
            public int AffiliatedClubsCount;
            public List<string> BoardRequestJsons = new List<string>();
            public List<string> AffiliateJsons = new List<string>();
            public List<string> VisionObjectiveJsons = new List<string>();
            public string CodeOfConductJson = "{\"available\":false,\"status\":\"\",\"statusCode\":0,\"offencesThisSeason\":\"\",\"offencesCount\":0,\"mostRecentOffence\":\"\",\"canEdit\":false}";
        }

        private sealed class ClubGovCaptainEntry
        {
            public string RefKey = "";
            public long Uid;
            public string PersistentId = "";
            public string Name = "";
            public long Age;
            public string Position = "";
            public long SquadNumber;
            public int Leadership;
            public int Teamwork;
            public int Determination;
            public long Ca;
            public long Morale;
            public bool RamEnriched;
            public bool IsCaptain;
            public bool IsViceCaptain;
        }

        private sealed class ClubGovCaptainsResult
        {
            public bool RamUsed;
            public int JobSecurityStatus = -1;
            public ClubGovCaptainEntry Captain;
            public ClubGovCaptainEntry ViceCaptain;
            public List<ClubGovCaptainEntry> Candidates = new List<ClubGovCaptainEntry>();
        }

        // ==================== GET /api/club/governance ====================
        private void HandleClubGovernance(Action<string> onDone)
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
                finish(ClubGovBuildEmptyResponse(false, err, "", 0));
                return;
            }

            try
            {
                EnsureContextRefsThen(() =>
                {
                    EnsureGameDateIsoThen(gameDate =>
                    {
                        string safeDate = gameDate ?? "";
                        ClubGovPromisesResult promisesRes = new ClubGovPromisesResult();
                        ClubGovClubResult clubRes = new ClubGovClubResult();
                        ClubGovCaptainsResult captainsRes = new ClubGovCaptainsResult();

                        int sectionsRemaining = 3;
                        Action finishSection = () =>
                        {
                            if (Interlocked.Decrement(ref sectionsRemaining) != 0)
                                return;

                            try
                            {
                                sw.Stop();
                                int activeCount = Math.Max(
                                    promisesRes.ActiveCount,
                                    promisesRes.CriticalCount + promisesRes.WarningCount + promisesRes.SafeCount);
                                int completedCount = promisesRes.CompletedCount;

                                var sb = new StringBuilder(4096);
                                sb.Append("{\"ok\":true,");
                                sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                                sb.Append($"\"ramTurbo\":{(captainsRes.RamUsed ? "true" : "false")},");
                                sb.Append($"\"gameDate\":{MiniJson.Esc(safeDate)},");
                                sb.Append($"\"clubName\":{MiniJson.Esc(clubRes.ClubName)},");

                                sb.Append("\"promisesSummary\":{");
                                sb.Append($"\"activeCount\":{MiniJson.Num(activeCount)},");
                                sb.Append($"\"completedCount\":{MiniJson.Num(completedCount)},");
                                sb.Append($"\"criticalCount\":{MiniJson.Num(promisesRes.CriticalCount)},");
                                sb.Append($"\"warningCount\":{MiniJson.Num(promisesRes.WarningCount)},");
                                sb.Append($"\"safeCount\":{MiniJson.Num(promisesRes.SafeCount)}");
                                sb.Append("},");

                                sb.Append($"\"promises\":[{string.Join(",", promisesRes.PromiseJsons)}],");
                                sb.Append($"\"boardRequests\":[{string.Join(",", clubRes.BoardRequestJsons)}],");
                                sb.Append($"\"affiliates\":[{string.Join(",", clubRes.AffiliateJsons)}],");
                                sb.Append($"\"visionObjectives\":[{string.Join(",", clubRes.VisionObjectiveJsons)}],");
                                sb.Append($"\"codeOfConduct\":{clubRes.CodeOfConductJson},");

                                sb.Append("\"clubClimate\":{");
                                sb.Append($"\"clubName\":{MiniJson.Esc(clubRes.ClubName)},");
                                sb.Append($"\"clubUid\":{MiniJson.Num(clubRes.ClubUid)},");
                                sb.Append($"\"boardCulture\":{MiniJson.Esc(clubRes.BoardCulture)},");
                                sb.Append($"\"supporterBoardInfluence\":{MiniJson.Esc(clubRes.SupporterBoardInfluence)},");
                                sb.Append($"\"isInTakeoverProcess\":{(clubRes.IsInTakeoverProcess ? "true" : "false")},");
                                sb.Append($"\"chairmanLookingToSell\":{(clubRes.ChairmanLookingToSell ? "true" : "false")},");
                                sb.Append($"\"activeBoardRequestsCount\":{MiniJson.Num(clubRes.ActiveBoardRequestsCount)},");
                                sb.Append($"\"affiliatedClubsCount\":{MiniJson.Num(clubRes.AffiliatedClubsCount)},");
                                sb.Append($"\"jobSecurityStatus\":{MiniJson.Num(captainsRes.JobSecurityStatus)}");
                                sb.Append("},");

                                sb.Append("\"captains\":{");
                                sb.Append($"\"captain\":{(captainsRes.Captain != null ? ClubGovSerializeCaptain(captainsRes.Captain) : "null")},");
                                sb.Append($"\"viceCaptain\":{(captainsRes.ViceCaptain != null ? ClubGovSerializeCaptain(captainsRes.ViceCaptain) : "null")},");
                                sb.Append("\"candidates\":[");
                                for (int i = 0; i < captainsRes.Candidates.Count; i++)
                                {
                                    if (i > 0) sb.Append(',');
                                    sb.Append(ClubGovSerializeCaptain(captainsRes.Candidates[i]));
                                }
                                sb.Append("]}");

                                sb.Append("}");
                                finish(sb.ToString());
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleClubGovernance finalize error: " + ex.Message);
                                finish(ClubGovBuildEmptyResponse(false, "Club governance assembly failed: " + ex.Message, safeDate, sw.ElapsedMilliseconds));
                            }
                        };

                        ClubGovReadPromisesSection(safeDate, pRes =>
                        {
                            if (pRes != null) promisesRes = pRes;
                            finishSection();
                        });

                        ClubGovReadClubSection(cRes =>
                        {
                            if (cRes != null) clubRes = cRes;
                            finishSection();
                        });

                        ClubGovReadCaptainsSection(capRes =>
                        {
                            if (capRes != null) captainsRes = capRes;
                            finishSection();
                        });
                    });
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleClubGovernance outer error: " + ex.Message);
                finish(ClubGovBuildEmptyResponse(false, ex.Message, "", sw.ElapsedMilliseconds));
            }
        }

        private void ClubGovReadPromisesSection(string gameDateIso, Action<ClubGovPromisesResult> onSectionDone)
        {
            var result = new ClubGovPromisesResult();
            int doneFlag = 0;
            Action<ClubGovPromisesResult> finishOnce = r =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onSectionDone(r);
            };

            var mgrRef = _cachedMgrRef;
            if (mgrRef == null)
            {
                finishOnce(result);
                return;
            }

            try
            {
                var mgrProps = new List<string>(ClubGovernanceHelper.ManagerPromiseProps);
                BindObjPropsWithContext(mgrRef, mgrProps, 500, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (mVals, mgrScope) =>
                {
                    try
                    {
                        result.ActiveCount = (int)(TvToLongOrDyn(mVals.GetValueOrDefault("HumanActivePromisesCount")) ?? 0);
                        result.CompletedCount = (int)(TvToLongOrDyn(mVals.GetValueOrDefault("HumanCompletedPromisesCount")) ?? 0);

                        var seeds = new List<ClubGovPromiseSeed>();
                        var seenIds = new HashSet<string>(StringComparer.Ordinal);

                        ClubGovCollectPromiseSeeds(TryGetTypedList(mVals.GetValueOrDefault("HumanPlayerPromises")), "player", seeds, seenIds);
                        ClubGovCollectPromiseSeeds(TryGetTypedList(mVals.GetValueOrDefault("HumanBoardPromises")), "board", seeds, seenIds);
                        ClubGovCollectPromiseSeeds(TryGetTypedList(mVals.GetValueOrDefault("HumanOtherManagerPromises")), "manager", seeds, seenIds);
                        ClubGovCollectPromiseSeeds(TryGetTypedList(mVals.GetValueOrDefault("HumanActivePromisesMadeList")), "other", seeds, seenIds);

                        if (seeds.Count == 0)
                        {
                            finishOnce(result);
                            return;
                        }

                        var rows = new ClubGovPromiseRow[seeds.Count];
                        var itemProps = new List<string>(ClubGovernanceHelper.PromiseItemProps);

                        BoundedAsyncWindow.Run(
                            seeds.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (idx, finishSlot) =>
                            {
                                var seed = seeds[idx];
                                int slotFlag = 0;
                                Action completeSlot = () =>
                                {
                                    if (Interlocked.Exchange(ref slotFlag, 1) == 0)
                                        finishSlot();
                                };

                                try
                                {
                                    ReadDynamicOrInteropProps(seed.RawTv, itemProps, 350, pVals =>
                                    {
                                        try
                                        {
                                            string title = FirstNonEmptyText(
                                                TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseTitle")),
                                                TvToStrOrDyn(pVals.GetValueOrDefault("TargetTitle")),
                                                TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseDescription")));
                                            string desc = TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseDescription"));
                                            string targetTitle = TvToStrOrDyn(pVals.GetValueOrDefault("TargetTitle"));
                                            string statusText = TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseStatusText"));
                                            string durationText = TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseDurationText"));
                                            string progressFlag = TvToStrOrDyn(pVals.GetValueOrDefault("InteractionPromiseProgressFlag"));
                                            bool ongoing = TvToBool(pVals.GetValueOrDefault("InteractionPromiseOngoing"));

                                            string startIso = ClubGovNormalizeDate(FormatDateOrStr(pVals.GetValueOrDefault("StartDate")));
                                            string endIso = ClubGovNormalizeDate(FormatDateOrStr(pVals.GetValueOrDefault("EndDate")));

                                            long? directDays = TvToLongOrDyn(pVals.GetValueOrDefault("InteractionPromiseDaysRemaining"));
                                            int daysRemaining = ClubGovernanceHelper.ComputeDaysRemaining(endIso, gameDateIso, directDays);

                                            double? rawPct = TvToDouble(pVals.GetValueOrDefault("InteractionPromiseTimePassedPercentage"));
                                            double timePassedPct = ClubGovernanceHelper.NormalizeTimePassedPct(rawPct);
                                            if (timePassedPct <= 0.0 && !ongoing)
                                                timePassedPct = ClubGovernanceHelper.ComputeDateProgressPct(startIso, endIso, gameDateIso);

                                            string risk = ClubGovernanceHelper.ClassifyPromiseRisk(daysRemaining, timePassedPct, statusText, ongoing, durationText);

                                            var promiserTv = pVals.GetValueOrDefault("InteractionPromisePromiser");
                                            string promiserName = TvToStrOrDyn(promiserTv);
                                            InteropReference promiserRef = null;
                                            try { promiserRef = promiserTv?.Get()?.TryCast<InteropReference>(); } catch { }

                                            Action<string, string, long> emitRow = (resolvedPromiser, resolvedRefKey, resolvedUid) =>
                                            {
                                                if (!string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(desc) || !string.IsNullOrEmpty(resolvedPromiser))
                                                {
                                                    string finalCategory = ClubGovernanceHelper.InferPromiseCategory(
                                                        seed.Category, title, targetTitle, resolvedPromiser);
                                                    string rowId = !string.IsNullOrEmpty(seed.DedupKey)
                                                        ? seed.DedupKey
                                                        : $"prom_{MiniJson.Num(idx)}";
                                                    string dedupSig = !string.IsNullOrEmpty(seed.DedupKey)
                                                        ? seed.DedupKey
                                                        : (title + "|" + resolvedPromiser + "|" + endIso).ToLowerInvariant();

                                                    var pb = new StringBuilder(384);
                                                    pb.Append("{");
                                                    pb.Append($"\"id\":{MiniJson.Esc(rowId)},");
                                                    pb.Append($"\"title\":{MiniJson.Esc(title)},");
                                                    pb.Append($"\"description\":{MiniJson.Esc(desc)},");
                                                    pb.Append($"\"promiser\":{MiniJson.Esc(resolvedPromiser)},");
                                                    pb.Append($"\"promiserRefKey\":{MiniJson.Esc(resolvedRefKey)},");
                                                    pb.Append($"\"promiserUid\":{MiniJson.Num(resolvedUid)},");
                                                    pb.Append($"\"targetTitle\":{MiniJson.Esc(targetTitle)},");
                                                    pb.Append($"\"statusText\":{MiniJson.Esc(statusText)},");
                                                    pb.Append($"\"daysRemaining\":{MiniJson.Num(daysRemaining)},");
                                                    pb.Append($"\"durationText\":{MiniJson.Esc(durationText)},");
                                                    pb.Append($"\"timePassedPct\":{MiniJson.Num(timePassedPct)},");
                                                    pb.Append($"\"ongoing\":{(ongoing ? "true" : "false")},");
                                                    pb.Append($"\"startDate\":{MiniJson.Esc(startIso)},");
                                                    pb.Append($"\"endDate\":{MiniJson.Esc(endIso)},");
                                                    pb.Append($"\"progressFlag\":{MiniJson.Esc(progressFlag)},");
                                                    pb.Append($"\"category\":{MiniJson.Esc(finalCategory)},");
                                                    pb.Append($"\"risk\":{MiniJson.Esc(risk)}");
                                                    pb.Append("}");

                                                    rows[idx] = new ClubGovPromiseRow
                                                    {
                                                        Json = pb.ToString(),
                                                        Risk = risk,
                                                        DedupKey = dedupSig
                                                    };
                                                }
                                                completeSlot();
                                            };

                                            if (promiserRef != null)
                                            {
                                                BindObjPropsWithContext(
                                                    promiserRef,
                                                    new List<string> { "UniqueId", "Name", "FullName" },
                                                    240,
                                                    false,
                                                    _cachedMgrRef,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    (prVals, prScope) =>
                                                    {
                                                        string pName = promiserName;
                                                        string pRefKey = "";
                                                        long pUid = 0;
                                                        try
                                                        {
                                                            pUid = TvToLong(prVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                            int pDbIdx = ExtractCategoryDbIndex(promiserRef, EntityCategory.Person);
                                                            pRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, pDbIdx, $"gp_{MiniJson.Num(idx)}");
                                                            if (!string.IsNullOrEmpty(pRefKey))
                                                                CacheEntity(pRefKey, promiserRef);
                                                            if (pUid > 0)
                                                                CacheEntity($"p_{MiniJson.Num(pUid)}", promiserRef);
                                                            pName = FirstNonEmptyText(
                                                                pName,
                                                                TvToStr(prVals.GetValueOrDefault("FullName")),
                                                                TvToStr(prVals.GetValueOrDefault("Name")));
                                                        }
                                                        catch { }
                                                        emitRow(pName, pRefKey, pUid);
                                                    });
                                            }
                                            else
                                            {
                                                emitRow(promiserName, "", 0);
                                            }
                                        }
                                        catch
                                        {
                                            completeSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    completeSlot();
                                }
                            },
                            () =>
                            {
                                var seenRows = new HashSet<string>(StringComparer.Ordinal);
                                int completedInList = 0;
                                for (int i = 0; i < rows.Length; i++)
                                {
                                    var row = rows[i];
                                    if (row == null || string.IsNullOrEmpty(row.Json)) continue;
                                    if (!string.IsNullOrEmpty(row.DedupKey) && !seenRows.Add(row.DedupKey))
                                        continue;
                                    result.PromiseJsons.Add(row.Json);
                                    if (row.Risk == "critical") result.CriticalCount++;
                                    else if (row.Risk == "warning") result.WarningCount++;
                                    else if (row.Risk == "safe") result.SafeCount++;
                                    else if (row.Risk == "completed") completedInList++;
                                }
                                if (completedInList > result.CompletedCount)
                                    result.CompletedCount = completedInList;
                                finishOnce(result);
                            });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("ClubGovReadPromisesSection error: " + ex.Message);
                        finishOnce(result);
                    }
                });
            }
            catch
            {
                finishOnce(result);
            }
        }

        private static void ClubGovCollectPromiseSeeds(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            string category,
            List<ClubGovPromiseSeed> seeds,
            HashSet<string> seenIds)
        {
            if (list == null || list.Count == 0) return;
            for (int i = 0; i < list.Count && seeds.Count < ClubGovernanceHelper.MaxPromises; i++)
            {
                TypedValue raw = null;
                try { raw = list[i]; } catch { }
                if (raw == null || raw.IsNull) continue;

                string dedupKey = "";
                try
                {
                    var iref = raw.Get()?.TryCast<InteropReference>();
                    if (iref != null)
                        dedupKey = SafePersistentId(iref);
                }
                catch { }

                if (!string.IsNullOrEmpty(dedupKey) && !seenIds.Add(dedupKey))
                    continue;

                seeds.Add(new ClubGovPromiseSeed
                {
                    RawTv = raw,
                    Category = category,
                    DedupKey = dedupKey
                });
            }
        }

        private void ClubGovReadClubSection(Action<ClubGovClubResult> onSectionDone)
        {
            var result = new ClubGovClubResult();
            int doneFlag = 0;
            Action<ClubGovClubResult> finishOnce = r =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onSectionDone(r);
            };

            var clubRef = _cachedClubRef;
            if (clubRef == null)
            {
                finishOnce(result);
                return;
            }

            try
            {
                CaptureSaveGuid(clubRef);
                var clubProps = new List<string>(ClubGovernanceHelper.ClubGovernanceProps);
                BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, clubScope) =>
                {
                    try
                    {
                        result.ClubName = TvToStrOrDyn(cVals.GetValueOrDefault("Name"));
                        result.ClubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? _cachedClubUid;
                        result.BoardCulture = ClubGovReadTextOrList(cVals.GetValueOrDefault("BoardCulture"));
                        result.SupporterBoardInfluence = TvToStrOrDyn(cVals.GetValueOrDefault("SupporterBoardInfluenceString"));
                        result.IsInTakeoverProcess = TvToBool(cVals.GetValueOrDefault("IsInTakeoverProcess"));
                        result.ChairmanLookingToSell = TvToBool(cVals.GetValueOrDefault("ChairmanLookingToSellNotInTakeover"));
                        result.ActiveBoardRequestsCount = (int)(TvToLongOrDyn(cVals.GetValueOrDefault("ActiveBoardRequestsCount")) ?? 0);
                        result.AffiliatedClubsCount = (int)(TvToLongOrDyn(cVals.GetValueOrDefault("AffiliatedClubsCount")) ?? 0);

                        var reqList = TryGetTypedList(cVals.GetValueOrDefault("BoardRequests"));
                        var affList = TryGetTypedList(cVals.GetValueOrDefault("AffiliatedClubsDetailsList"))
                            ?? TryGetTypedList(cVals.GetValueOrDefault("AffiliatedClubsList"));
                        var cocTv = cVals.GetValueOrDefault("CodeOfConduct");

                        int subRemaining = 4;
                        Action finishSub = () =>
                        {
                            if (Interlocked.Decrement(ref subRemaining) == 0)
                                finishOnce(result);
                        };

                        // Sub-branch A: Board Requests (up to 25)
                        ClubGovReadBoardRequests(reqList, brList =>
                        {
                            result.BoardRequestJsons = brList;
                            if (result.ActiveBoardRequestsCount <= 0 && brList.Count > 0)
                            {
                                int countedActive = 0;
                                for (int i = 0; i < brList.Count; i++)
                                {
                                    if (brList[i].IndexOf("\"isActive\":true", StringComparison.Ordinal) >= 0)
                                        countedActive++;
                                }
                                result.ActiveBoardRequestsCount = countedActive;
                            }
                            finishSub();
                        });

                        // Sub-branch B: Affiliated Clubs (up to 20)
                        ClubGovReadAffiliates(affList, clubRef, affOut =>
                        {
                            result.AffiliateJsons = affOut;
                            if (result.AffiliatedClubsCount <= 0 && affOut.Count > 0)
                                result.AffiliatedClubsCount = affOut.Count;
                            finishSub();
                        });

                        // Sub-branch C: Code of Conduct
                        ClubGovReadCodeOfConduct(cocTv, cocJson =>
                        {
                            if (!string.IsNullOrEmpty(cocJson))
                                result.CodeOfConductJson = cocJson;
                            finishSub();
                        });

                        // Sub-branch D: Club Vision Objectives (BoardRecruitmentObjectives with VisionIsUsingPerformanceData=false)
                        ReadClubVisionObjectives(clubRef, _cachedTeamRef, null, visList =>
                        {
                            result.VisionObjectiveJsons = visList;
                            finishSub();
                        });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("ClubGovReadClubSection error: " + ex.Message);
                        finishOnce(result);
                    }
                });
            }
            catch
            {
                finishOnce(result);
            }
        }

        private void ClubGovReadBoardRequests(
            Il2CppSystem.Collections.Generic.List<TypedValue> reqList,
            Action<List<string>> onComplete)
        {
            int count = reqList != null ? Math.Min(reqList.Count, ClubGovernanceHelper.MaxBoardRequests) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            var props = new List<string>(ClubGovernanceHelper.BoardRequestItemProps);

            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    TypedValue rawTv = null;
                    try { rawTv = reqList[idx]; } catch { }
                    if (rawTv == null || rawTv.IsNull)
                    {
                        finishSlot();
                        return;
                    }

                    ReadDynamicOrInteropProps(rawTv, props, 300, bVals =>
                    {
                        try
                        {
                            string name = TvToStrOrDyn(bVals.GetValueOrDefault("Name"));
                            string rawStatus = TvToStrOrDyn(bVals.GetValueOrDefault("Status"));
                            string outcome = TvToStrOrDyn(bVals.GetValueOrDefault("Outcome"));
                            string status = ClubGovernanceHelper.FormatBoardRequestStatus(rawStatus, outcome);
                            string startDate = ClubGovNormalizeDate(FormatDateOrStr(bVals.GetValueOrDefault("StartDate")));
                            string endDate = ClubGovNormalizeDate(FormatDateOrStr(bVals.GetValueOrDefault("EndDate")));
                            bool isActive = ClubGovernanceHelper.IsBoardRequestActive(status, outcome);

                            if (!string.IsNullOrEmpty(name) || !string.IsNullOrEmpty(status) || !string.IsNullOrEmpty(outcome))
                            {
                                var sb = new StringBuilder(256);
                                sb.Append("{");
                                sb.Append($"\"id\":{MiniJson.Esc($"br_{MiniJson.Num(idx)}")},");
                                sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                sb.Append($"\"status\":{MiniJson.Esc(status)},");
                                sb.Append($"\"outcome\":{MiniJson.Esc(outcome)},");
                                sb.Append($"\"startDate\":{MiniJson.Esc(startDate)},");
                                sb.Append($"\"endDate\":{MiniJson.Esc(endDate)},");
                                sb.Append($"\"isActive\":{(isActive ? "true" : "false")}");
                                sb.Append("}");
                                items[idx] = sb.ToString();
                            }
                        }
                        catch { }
                        finally
                        {
                            finishSlot();
                        }
                    });
                },
                () =>
                {
                    var list = new List<string>();
                    for (int i = 0; i < items.Length; i++)
                    {
                        if (!string.IsNullOrEmpty(items[i]))
                            list.Add(items[i]);
                    }
                    onComplete(list);
                });
        }

        private void ClubGovReadAffiliates(
            Il2CppSystem.Collections.Generic.List<TypedValue> affList,
            InteropReference ownClubRef,
            Action<List<string>> onComplete)
        {
            int count = affList != null ? Math.Min(affList.Count, ClubGovernanceHelper.MaxAffiliates) : 0;
            if (count <= 0)
            {
                onComplete(new List<string>());
                return;
            }

            var items = new string[count];
            var props = new List<string>(ClubGovernanceHelper.AffiliateItemProps);

            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    int slotFlag = 0;
                    Action completeSlot = () =>
                    {
                        if (Interlocked.Exchange(ref slotFlag, 1) == 0)
                            finishSlot();
                    };

                    TypedValue rawTv = null;
                    try { rawTv = affList[idx]; } catch { }
                    if (rawTv == null || rawTv.IsNull)
                    {
                        completeSlot();
                        return;
                    }

                    InteropReference rawRef = null;
                    try { rawRef = rawTv.Get()?.TryCast<InteropReference>(); } catch { }

                    Action<Dictionary<string, TypedValue>> handleAffVals = aVals =>
                    {
                        try
                        {
                            long uid = TvToLong(aVals.GetValueOrDefault("UniqueId")) ?? 0;
                            string name = FirstNonEmptyText(
                                TvToStrOrDyn(aVals.GetValueOrDefault("Name")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("ClubName")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("AffiliateClub")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("OtherClub")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("Club")));

                            string relType = FirstNonEmptyText(
                                TvToStrOrDyn(aVals.GetValueOrDefault("RelationshipType")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("LinkType")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("Type")));

                            string benefits = FirstNonEmptyText(
                                ClubGovReadTextOrList(aVals.GetValueOrDefault("AffiliateClubLinkStrings")),
                                ClubGovReadTextOrList(aVals.GetValueOrDefault("Benefits")),
                                ClubGovReadTextOrList(aVals.GetValueOrDefault("Terms")));

                            string desc = FirstNonEmptyText(
                                TvToStrOrDyn(aVals.GetValueOrDefault("Description")),
                                benefits);

                            string fee = FirstNonEmptyText(
                                TvToStrOrDyn(aVals.GetValueOrDefault("FeeString")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("AnnualFee")),
                                TvToStrOrDyn(aVals.GetValueOrDefault("Fee")));

                            bool canCancel = TvToBool(aVals.GetValueOrDefault("CanCancelAffiliateLink"));

                            InteropReference clubEntityRef = null;
                            try
                            {
                                clubEntityRef = aVals.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>()
                                    ?? aVals.GetValueOrDefault("AffiliateClub")?.Get()?.TryCast<InteropReference>()
                                    ?? aVals.GetValueOrDefault("OtherClub")?.Get()?.TryCast<InteropReference>()
                                    ?? rawRef;
                            }
                            catch { }

                            Action<string, long, InteropReference> emitAffiliate = (resolvedName, resolvedUid, entityRef) =>
                            {
                                if (!string.IsNullOrEmpty(resolvedName) || !string.IsNullOrEmpty(relType) || !string.IsNullOrEmpty(desc))
                                {
                                    string refKey = "";
                                    if (entityRef != null)
                                    {
                                        int cDbIdx = ExtractCategoryDbIndex(entityRef, EntityCategory.Club);
                                        refKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, resolvedUid, cDbIdx, $"aff_{MiniJson.Num(idx)}");
                                        if (!string.IsNullOrEmpty(refKey))
                                            CacheEntity(refKey, entityRef);
                                        if (resolvedUid > 0)
                                            CacheEntity($"c_{MiniJson.Num(resolvedUid)}", entityRef);
                                    }

                                    var sb = new StringBuilder(320);
                                    sb.Append("{");
                                    sb.Append($"\"index\":{MiniJson.Num(idx)},");
                                    sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                    sb.Append($"\"uid\":{MiniJson.Num(resolvedUid)},");
                                    sb.Append($"\"name\":{MiniJson.Esc(resolvedName)},");
                                    sb.Append($"\"relationshipType\":{MiniJson.Esc(relType)},");
                                    sb.Append($"\"description\":{MiniJson.Esc(desc)},");
                                    sb.Append($"\"fee\":{MiniJson.Esc(fee)},");
                                    sb.Append($"\"benefits\":{MiniJson.Esc(benefits)},");
                                    sb.Append($"\"canCancel\":{(canCancel ? "true" : "false")}");
                                    sb.Append("}");
                                    items[idx] = sb.ToString();
                                }
                                completeSlot();
                            };

                            if (clubEntityRef != null && (string.IsNullOrEmpty(name) || uid <= 0))
                            {
                                BindObjPropsWithContext(
                                    clubEntityRef,
                                    new List<string> { "UniqueId", "Name" },
                                    240,
                                    false,
                                    _cachedMgrRef,
                                    _cachedTeamRef,
                                    ownClubRef,
                                    (cv, clubSubScope) =>
                                    {
                                        string cName = name;
                                        long cUid = uid;
                                        try
                                        {
                                            if (cUid <= 0) cUid = TvToLong(cv.GetValueOrDefault("UniqueId")) ?? 0;
                                            cName = FirstNonEmptyText(cName, TvToStr(cv.GetValueOrDefault("Name")));
                                        }
                                        catch { }
                                        emitAffiliate(cName, cUid, clubEntityRef);
                                    });
                            }
                            else
                            {
                                emitAffiliate(name, uid, clubEntityRef);
                            }
                        }
                        catch
                        {
                            completeSlot();
                        }
                    };

                    try
                    {
                        if (rawRef != null)
                        {
                            BindObjPropsWithContext(rawRef, props, 320, false, _cachedMgrRef, _cachedTeamRef, ownClubRef, (boundAffVals, affScope) =>
                            {
                                handleAffVals(boundAffVals);
                            });
                        }
                        else
                        {
                            ReadDynamicOrInteropProps(rawTv, props, 320, handleAffVals);
                        }
                    }
                    catch
                    {
                        completeSlot();
                    }
                },
                () =>
                {
                    var list = new List<string>();
                    for (int i = 0; i < items.Length; i++)
                    {
                        if (!string.IsNullOrEmpty(items[i]))
                            list.Add(items[i]);
                    }
                    onComplete(list);
                });
        }

        private void ClubGovReadCodeOfConduct(TypedValue cocTv, Action<string> onComplete)
        {
            if (cocTv == null || cocTv.IsNull)
            {
                onComplete(null);
                return;
            }

            var props = new List<string>(ClubGovernanceHelper.CodeOfConductProps);
            InteropReference cocRef = null;
            try { cocRef = cocTv.Get()?.TryCast<InteropReference>(); } catch { }

            Action<Dictionary<string, TypedValue>> emitCoc = ccVals =>
            {
                try
                {
                    var statusTv = ccVals.GetValueOrDefault("Status");
                    long statusCode = TvToLongOrDyn(statusTv) ?? 0;
                    string rawStatusText = TvToStrOrDyn(statusTv);
                    string offencesStr = TvToStrOrDyn(ccVals.GetValueOrDefault("OffencesThisSeasonString"));
                    string recentStr = TvToStrOrDyn(ccVals.GetValueOrDefault("MostRecentOffenceString"));
                    bool canEdit = TvToBool(ccVals.GetValueOrDefault("CanEdit"));
                    int offencesCount = ClubGovernanceHelper.ExtractLeadingInt(offencesStr);
                    bool available = statusCode != 0
                        || !string.IsNullOrEmpty(rawStatusText)
                        || !string.IsNullOrEmpty(offencesStr)
                        || !string.IsNullOrEmpty(recentStr)
                        || canEdit;
                    string statusText = available
                        ? ClubGovernanceHelper.FormatCodeOfConductStatus(rawStatusText, statusCode)
                        : "";

                    var sb = new StringBuilder(256);
                    sb.Append("{");
                    sb.Append($"\"available\":{(available ? "true" : "false")},");
                    sb.Append($"\"status\":{MiniJson.Esc(statusText)},");
                    sb.Append($"\"statusCode\":{MiniJson.Num(statusCode)},");
                    sb.Append($"\"offencesThisSeason\":{MiniJson.Esc(offencesStr)},");
                    sb.Append($"\"offencesCount\":{MiniJson.Num(offencesCount)},");
                    sb.Append($"\"mostRecentOffence\":{MiniJson.Esc(recentStr)},");
                    sb.Append($"\"canEdit\":{(canEdit ? "true" : "false")}");
                    sb.Append("}");
                    onComplete(sb.ToString());
                }
                catch
                {
                    onComplete(null);
                }
            };

            try
            {
                if (cocRef != null)
                {
                    BindObjPropsWithContext(cocRef, props, 350, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (boundCocVals, cocScope) =>
                    {
                        emitCoc(boundCocVals);
                    });
                }
                else
                {
                    ReadDynamicOrInteropProps(cocTv, props, 350, emitCoc);
                }
            }
            catch
            {
                onComplete(null);
            }
        }

        private void ClubGovReadCaptainsSection(Action<ClubGovCaptainsResult> onSectionDone)
        {
            var result = new ClubGovCaptainsResult();
            int doneFlag = 0;
            Action<ClubGovCaptainsResult> finishOnce = r =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onSectionDone(r);
            };

            var teamRef = _cachedTeamRef;
            if (teamRef == null)
            {
                finishOnce(result);
                return;
            }

            try
            {
                var teamProps = new List<string>(ClubGovernanceHelper.TeamLeadershipProps);
                BindObjPropsWithContext(teamRef, teamProps, 500, false, _cachedMgrRef, teamRef, _cachedClubRef, (tVals, teamScope) =>
                {
                    try
                    {
                        long? jobSecRaw = TvToLongOrDyn(tVals.GetValueOrDefault("JobSecurityStatus"));
                        if (jobSecRaw.HasValue)
                            result.JobSecurityStatus = (int)jobSecRaw.Value;

                        InteropReference capRef = null;
                        InteropReference viceRef = null;
                        try { capRef = tVals.GetValueOrDefault("Captain")?.Get()?.TryCast<InteropReference>(); } catch { }
                        try { viceRef = tVals.GetValueOrDefault("ViceCaptain")?.Get()?.TryCast<InteropReference>(); } catch { }

                        string capPid = capRef != null ? SafePersistentId(capRef) : "";
                        string vicePid = viceRef != null ? SafePersistentId(viceRef) : "";

                        var candList = TryGetTypedList(tVals.GetValueOrDefault("CaptainCandidates"));
                        var fallbackPlayers = TryGetTypedList(tVals.GetValueOrDefault("Players"));

                        var refsToHydrate = new List<InteropReference>();
                        var seenPids = new HashSet<string>(StringComparer.Ordinal);
                        var candidatePids = new HashSet<string>(StringComparer.Ordinal);

                        Action<InteropReference, bool> enqueueRef = (targetRef, isCandidate) =>
                        {
                            if (targetRef == null) return;
                            string pid = SafePersistentId(targetRef);
                            if (isCandidate && !string.IsNullOrEmpty(pid))
                                candidatePids.Add(pid);
                            if (!string.IsNullOrEmpty(pid) && !seenPids.Add(pid))
                                return;
                            refsToHydrate.Add(targetRef);
                        };

                        if (capRef != null) enqueueRef(capRef, false);
                        if (viceRef != null) enqueueRef(viceRef, false);

                        int addedCandidates = 0;
                        bool usedSquadFallback = false;
                        if (candList != null && candList.Count > 0)
                        {
                            for (int i = 0; i < candList.Count && addedCandidates < ClubGovernanceHelper.MaxCaptainCandidates; i++)
                            {
                                InteropReference cRef = null;
                                try { cRef = candList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                if (cRef == null) continue;
                                enqueueRef(cRef, true);
                                addedCandidates++;
                            }
                        }

                        if (addedCandidates == 0 && fallbackPlayers != null && fallbackPlayers.Count > 0)
                        {
                            usedSquadFallback = true;
                            int limit = Math.Min(fallbackPlayers.Count, 18);
                            for (int i = 0; i < limit; i++)
                            {
                                InteropReference fallbackRef = null;
                                try { fallbackRef = fallbackPlayers[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                if (fallbackRef == null) continue;
                                enqueueRef(fallbackRef, true);
                            }
                        }

                        if (refsToHydrate.Count == 0)
                        {
                            finishOnce(result);
                            return;
                        }

                        bool ramReady = _ramEngine != null && _ramEngine.IsReady;
                        var hydrated = new ClubGovCaptainEntry[refsToHydrate.Count];
                        var liteProps = ramReady ? new List<string>(ClubGovernanceHelper.CaptainPersonLiteProps) : null;
                        var fullProps = new List<string>(ClubGovernanceHelper.CaptainPersonFullProps);
                        int ramHits = 0;

                        BoundedAsyncWindow.Run(
                            refsToHydrate.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (idx, finishSlot) =>
                            {
                                var personRef = refsToHydrate[idx];
                                int slotFlag = 0;
                                Action completeSlot = () =>
                                {
                                    if (Interlocked.Exchange(ref slotFlag, 1) == 0)
                                        finishSlot();
                                };

                                try
                                {
                                    var bindProps = ramReady ? liteProps : fullProps;
                                    BindObjPropsWithContext(personRef, bindProps, 400, false, _cachedMgrRef, teamRef, _cachedClubRef, (pv, pScope) =>
                                    {
                                        bool delegatedFallback = false;
                                        try
                                        {
                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                            int dbIdx = ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                                            if (ramReady && uid > 0 && _ramEngine.TryReadPlayerDynamicsRam(dbIdx, uid, out var ramDyn))
                                            {
                                                Interlocked.Increment(ref ramHits);
                                                hydrated[idx] = ClubGovBuildCaptainEntry(idx, personRef, pv, ramDyn, capPid, vicePid);
                                            }
                                            else if (ramReady)
                                            {
                                                delegatedFallback = true;
                                                BindObjPropsWithContext(personRef, fullProps, 380, false, _cachedMgrRef, teamRef, _cachedClubRef, (fpv, fpScope) =>
                                                {
                                                    try
                                                    {
                                                        hydrated[idx] = ClubGovBuildCaptainEntry(idx, personRef, fpv, null, capPid, vicePid);
                                                    }
                                                    catch { }
                                                    finally
                                                    {
                                                        completeSlot();
                                                    }
                                                });
                                            }
                                            else
                                            {
                                                hydrated[idx] = ClubGovBuildCaptainEntry(idx, personRef, pv, null, capPid, vicePid);
                                            }
                                        }
                                        catch
                                        {
                                            delegatedFallback = false;
                                        }
                                        finally
                                        {
                                            if (!delegatedFallback)
                                                completeSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    completeSlot();
                                }
                            },
                            () =>
                            {
                                result.RamUsed = Volatile.Read(ref ramHits) > 0;
                                var candidateSeen = new HashSet<string>(StringComparer.Ordinal);
                                var candidatePool = new List<ClubGovCaptainEntry>();

                                for (int i = 0; i < hydrated.Length; i++)
                                {
                                    var entry = hydrated[i];
                                    if (entry == null || string.IsNullOrEmpty(entry.Name)) continue;

                                    if (entry.IsCaptain && result.Captain == null)
                                        result.Captain = entry;
                                    if (entry.IsViceCaptain && result.ViceCaptain == null)
                                        result.ViceCaptain = entry;

                                    bool inCandidateSet = string.IsNullOrEmpty(entry.PersistentId)
                                        || candidatePids.Contains(entry.PersistentId)
                                        || entry.IsCaptain
                                        || entry.IsViceCaptain;

                                    if (inCandidateSet)
                                    {
                                        string dedup = entry.Uid > 0 ? $"u_{MiniJson.Num(entry.Uid)}" : entry.RefKey;
                                        if (candidateSeen.Add(dedup))
                                            candidatePool.Add(entry);
                                    }
                                }

                                if (usedSquadFallback && candidatePool.Count > ClubGovernanceHelper.MaxCaptainCandidates)
                                {
                                    candidatePool.Sort((a, b) =>
                                    {
                                        int cmpLead = b.Leadership.CompareTo(a.Leadership);
                                        if (cmpLead != 0) return cmpLead;
                                        int cmpDet = b.Determination.CompareTo(a.Determination);
                                        if (cmpDet != 0) return cmpDet;
                                        return b.Teamwork.CompareTo(a.Teamwork);
                                    });
                                }

                                int capLimit = Math.Min(candidatePool.Count, ClubGovernanceHelper.MaxCaptainCandidates);
                                for (int i = 0; i < capLimit; i++)
                                    result.Candidates.Add(candidatePool[i]);

                                finishOnce(result);
                            });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("ClubGovReadCaptainsSection error: " + ex.Message);
                        finishOnce(result);
                    }
                });
            }
            catch
            {
                finishOnce(result);
            }
        }

        private ClubGovCaptainEntry ClubGovBuildCaptainEntry(
            int idx,
            InteropReference pRef,
            Dictionary<string, TypedValue> vals,
            RamPlayerDynamicsSnapshot ramDyn,
            string capPid,
            string vicePid)
        {
            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
            int dbIdx = ExtractCategoryDbIndex(pRef, EntityCategory.Person);
            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"cap_{MiniJson.Num(idx)}");
            if (!string.IsNullOrEmpty(refKey))
                CacheEntity(refKey, pRef);
            if (uid > 0)
                CacheEntity($"p_{MiniJson.Num(uid)}", pRef);

            string pid = SafePersistentId(pRef);
            string name = FirstNonEmptyText(
                TvToStr(vals.GetValueOrDefault("FullName")),
                TvToStr(vals.GetValueOrDefault("Name")));
            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
            string pos = FirstNonEmptyText(
                TvToStr(vals.GetValueOrDefault("PositionCombinedString")),
                TvToStr(vals.GetValueOrDefault("NaturalPositionShortString")));
            long squadNum = TvToLong(vals.GetValueOrDefault("SquadNumber")) ?? 0;

            int leadership;
            int teamwork;
            int determination;
            long ca = 0;
            long morale = 0;
            bool ramEnriched = false;

            if (ramDyn != null)
            {
                leadership = CoachingAttrHelper.ClampAttr(ramDyn.Leadership);
                teamwork = CoachingAttrHelper.ClampAttr(ramDyn.Teamwork);
                determination = CoachingAttrHelper.ClampAttr(ramDyn.Determination);
                ca = ramDyn.Ca;
                morale = ramDyn.Morale;
                ramEnriched = true;
            }
            else
            {
                leadership = CoachingAttrHelper.ClampAttr(
                    TvToLongOrDyn(vals.GetValueOrDefault("AttributeLeadership"))
                    ?? TvToLongOrDyn(vals.GetValueOrDefault("Leadership")));
                teamwork = CoachingAttrHelper.ClampAttr(
                    TvToLongOrDyn(vals.GetValueOrDefault("AttributeTeamwork"))
                    ?? TvToLongOrDyn(vals.GetValueOrDefault("Teamwork")));
                determination = CoachingAttrHelper.ClampAttr(
                    TvToLongOrDyn(vals.GetValueOrDefault("AttributeDetermination"))
                    ?? TvToLongOrDyn(vals.GetValueOrDefault("Determination")));
            }

            bool isCap = !string.IsNullOrEmpty(capPid) && string.Equals(pid, capPid, StringComparison.Ordinal);
            bool isVice = !string.IsNullOrEmpty(vicePid) && string.Equals(pid, vicePid, StringComparison.Ordinal);

            return new ClubGovCaptainEntry
            {
                RefKey = refKey,
                Uid = uid,
                PersistentId = pid,
                Name = name,
                Age = age,
                Position = pos,
                SquadNumber = squadNum,
                Leadership = leadership,
                Teamwork = teamwork,
                Determination = determination,
                Ca = ca,
                Morale = morale,
                RamEnriched = ramEnriched,
                IsCaptain = isCap,
                IsViceCaptain = isVice
            };
        }

        private static string ClubGovSerializeCaptain(ClubGovCaptainEntry c)
        {
            var sb = new StringBuilder(320);
            sb.Append("{");
            sb.Append($"\"refKey\":{MiniJson.Esc(c.RefKey)},");
            sb.Append($"\"uid\":{MiniJson.Num(c.Uid)},");
            sb.Append($"\"name\":{MiniJson.Esc(c.Name)},");
            sb.Append($"\"age\":{MiniJson.Num(c.Age)},");
            sb.Append($"\"position\":{MiniJson.Esc(c.Position)},");
            sb.Append($"\"squadNumber\":{MiniJson.Num(c.SquadNumber)},");
            sb.Append($"\"leadership\":{MiniJson.Num(c.Leadership)},");
            sb.Append($"\"teamwork\":{MiniJson.Num(c.Teamwork)},");
            sb.Append($"\"determination\":{MiniJson.Num(c.Determination)},");
            sb.Append($"\"ca\":{MiniJson.Num(c.Ca)},");
            sb.Append($"\"morale\":{MiniJson.Num(c.Morale)},");
            sb.Append($"\"ramEnriched\":{(c.RamEnriched ? "true" : "false")},");
            sb.Append($"\"isCaptain\":{(c.IsCaptain ? "true" : "false")},");
            sb.Append($"\"isViceCaptain\":{(c.IsViceCaptain ? "true" : "false")}");
            sb.Append("}");
            return sb.ToString();
        }

        private static bool ClubGovIsRawTypeLeak(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            return s.IndexOf("System.Collections.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("Il2CppSystem.Collections.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("SI.Core.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("SI.Bindable.", StringComparison.OrdinalIgnoreCase) >= 0
                || s.IndexOf("SI.Interop.", StringComparison.OrdinalIgnoreCase) >= 0
                || DynamicValueHelper.IsRawTypeNameDump(s);
        }

        private string ClubGovReadTextOrList(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";

            // Check TryGetTypedList FIRST before TvToStrOrDyn so IL2CPP List<TypedValue> never leaks raw type names
            var list = TryGetTypedList(tv);
            if (list != null)
            {
                if (list.Count == 0) return "";
                var parts = new List<string>();
                int limit = Math.Min(list.Count, 12);
                for (int i = 0; i < limit; i++)
                {
                    string itemText = "";
                    try { itemText = MiniJson.CleanRichText(TvToStrOrDyn(list[i])); } catch { }
                    if (!string.IsNullOrEmpty(itemText) && !ClubGovIsRawTypeLeak(itemText) && !parts.Contains(itemText))
                        parts.Add(itemText);
                }
                return string.Join(" · ", parts);
            }

            string direct = MiniJson.CleanRichText(TvToStrOrDyn(tv));
            if (string.IsNullOrEmpty(direct) || ClubGovIsRawTypeLeak(direct)) return "";
            return direct;
        }

        private static string ClubGovNormalizeDate(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            if (GameDateFormatHelper.TryParseToIsoDate(raw, out string iso))
                return iso;
            return MiniJson.CleanRichText(raw).Trim();
        }

        private static string ClubGovBuildEmptyResponse(bool ok, string error, string gameDate, long elapsedMs)
        {
            var sb = new StringBuilder(448);
            sb.Append($"{{\"ok\":{(ok ? "true" : "false")},\"elapsedMs\":{MiniJson.Num(elapsedMs)},\"ramTurbo\":false,");
            if (!string.IsNullOrEmpty(error))
                sb.Append($"\"error\":{MiniJson.Esc(error)},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"clubName\":\"\",");
            sb.Append("\"promisesSummary\":{\"activeCount\":0,\"completedCount\":0,\"criticalCount\":0,\"warningCount\":0,\"safeCount\":0},");
            sb.Append("\"promises\":[],\"boardRequests\":[],\"affiliates\":[],\"visionObjectives\":[],");
            sb.Append("\"codeOfConduct\":{\"available\":false,\"status\":\"\",\"statusCode\":0,\"offencesThisSeason\":\"\",\"offencesCount\":0,\"mostRecentOffence\":\"\",\"canEdit\":false},");
            sb.Append("\"clubClimate\":{\"clubName\":\"\",\"clubUid\":0,\"boardCulture\":\"\",\"supporterBoardInfluence\":\"\",\"isInTakeoverProcess\":false,\"chairmanLookingToSell\":false,\"activeBoardRequestsCount\":0,\"affiliatedClubsCount\":0,\"jobSecurityStatus\":-1},");
            sb.Append("\"captains\":{\"captain\":null,\"viceCaptain\":null,\"candidates\":[]}}");
            return sb.ToString();
        }

        // ==================== POST /api/club/governance/action ====================
        private void HandleClubGovernanceAction(string body, Action<string> onDone)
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

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string rawOp = GetDictVal(dict, "op", "action").Trim();
            if (!ClubGovernanceHelper.NormalizeGovernanceAction(rawOp, out ActionID actionId))
            {
                finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":{MiniJson.Esc("Unsupported governance action: " + rawOp)}}}");
                return;
            }

            if (ClubGovernanceHelper.IsPlayerTargetedGovernanceAction(actionId))
            {
                string playerRefKey = GetDictVal(dict, "refKey", "playerRefKey", "personRefKey").Trim();
                if (string.IsNullOrEmpty(playerRefKey))
                {
                    finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":\"Missing required player refKey\"}}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    ResolveEntity("person", playerRefKey, (personRef, rErr) =>
                    {
                        if (personRef == null)
                        {
                            finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":{MiniJson.Esc(rErr ?? "Player not found for refKey")}}}");
                            return;
                        }
                        DispatchCanonicalAction(actionId, "person", playerRefKey, finish);
                    });
                });
                return;
            }

            string clubRefKey = GetDictVal(dict, "clubRefKey", "refKey").Trim();
            string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();

            EnsureContextRefsThen(() =>
            {
                string targetKind = (_cachedClubRef != null || !string.IsNullOrEmpty(clubRefKey)) ? "club" : "team";
                string effectiveRefKey = targetKind == "club" ? clubRefKey : teamRefKey;
                DispatchCanonicalAction(actionId, targetKind, effectiveRefKey, finish);
            });
        }

        // ==================== POST /api/setpieces/sync ====================
        private void HandleSetPiecesSync(string body, Action<string> onDone)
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

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string rawOp = GetDictVal(dict, "op", "event", "action").Trim();
            if (!ClubGovernanceHelper.NormalizeSetPieceSyncOp(rawOp, out InteropEventIDs eventId))
            {
                finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":{MiniJson.Esc("Unsupported set piece / captain sync op: " + rawOp)}}}");
                return;
            }

            string teamRefKey = GetDictVal(dict, "teamRefKey").Trim();
            string personRefKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
            string payloadRaw = GetDictVal(dict, "payload", "value", "index");
            string payloadType = GetDictVal(dict, "payloadType", "type");

            string[] subProps = eventId == InteropEventIDs.EventFmxSetPieceRefreshResponsibilities
                ? new[] { "SetPieces", "SetPiece", "SetPieceResponsibilites", "SetPieceResponsibilities" }
                : new[] { "SetPieces", "SetPiece" };

            EnsureContextRefsThen(() =>
            {
                Action<TypedValue> dispatchWithPayload = payload =>
                {
                    Action<InteropReference> probeTeamAndGame = teamTarget =>
                    {
                        InteropReference gameRef = null;
                        try { gameRef = GameReference.Instance; } catch { }
                        var fallbackTarget = teamTarget ?? _cachedTeamRef ?? _cachedMgrRef ?? gameRef;
                        ResolveSubRefAndSendEvent(fallbackTarget, subProps, eventId, payload, rawOp, finish, true);
                    };

                    if (!string.IsNullOrEmpty(teamRefKey))
                    {
                        ResolveEntity("team", teamRefKey, (resolvedTeam, teamErr) =>
                        {
                            probeTeamAndGame(resolvedTeam ?? _cachedTeamRef);
                        });
                        return;
                    }

                    // Probe ManagerReference.SetPieces first (verified in FM27 PersonReference schema),
                    // then fall back cleanly to _cachedTeamRef / GameReference.Instance.
                    var mgrRef = _cachedMgrRef;
                    if (mgrRef != null)
                    {
                        BindObjPropsWithContext(mgrRef, new List<string> { "SetPieces", "SetPiece" }, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (mVals, mgrSpScope) =>
                        {
                            InteropReference setPieceRef = null;
                            try
                            {
                                setPieceRef = mVals.GetValueOrDefault("SetPieces")?.Get()?.TryCast<InteropReference>()
                                    ?? mVals.GetValueOrDefault("SetPiece")?.Get()?.TryCast<InteropReference>();
                            }
                            catch { }

                            if (setPieceRef != null)
                            {
                                if (eventId == InteropEventIDs.EventFmxSetPieceRefreshResponsibilities)
                                {
                                    ResolveSubRefAndSendEvent(
                                        setPieceRef,
                                        new[] { "SetPieceResponsibilites", "SetPieceResponsibilities" },
                                        eventId,
                                        payload,
                                        rawOp,
                                        finish,
                                        false);
                                }
                                else
                                {
                                    SendTypedInteropEvent(eventId, setPieceRef, payload, rawOp, finish);
                                }
                                return;
                            }

                            probeTeamAndGame(_cachedTeamRef);
                        });
                        return;
                    }

                    probeTeamAndGame(_cachedTeamRef);
                };

                if (!string.IsNullOrEmpty(payloadRaw))
                {
                    dispatchWithPayload(BuildTypedValueFromPayload(payloadRaw, payloadType));
                }
                else if (!string.IsNullOrEmpty(personRefKey))
                {
                    ResolveEntity("person", personRefKey, (pRef, pErr) =>
                    {
                        var tv = pRef != null ? TypedValue.Create(pRef) : TypedValue.Null;
                        dispatchWithPayload(tv);
                    });
                }
                else
                {
                    dispatchWithPayload(TypedValue.Null);
                }
            });
        }
    }
}
