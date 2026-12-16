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
    internal static class TransferIntelHelper
    {
        public const int MaxClausesTotal = 45;
        public const int MaxClausesInQuota = 25;
        public const int MaxClausePersonsPerBucket = 35;
        public const int MaxClausesPerBucket = 45;
        public const int MaxOfferedPlayers = 40;
        public const int MaxDofTargets = 25;

        public static readonly string[] ClausePersonProps = new[]
        {
            "Person",
            "HasClausesThatCanBeBoughtSold",
            "TransferPersonClauses",
            "TransferPersonClausesCount",
            "TransferPersonSingleClauseType"
        };

        public static readonly string[] ClubRootProps = new[]
        {
            "Name", "UniqueId",
            "TransferClauses", "TransferRoom", "DofTransferTargets"
        };

        public static readonly string[] ClubClausesContainerProps = new[]
        {
            "TransferClausesAllCount",
            "TransferClausesInCount",
            "TransferClausesInSellableCount",
            "TransferClausesInSellableTotalValue",
            "TransferClausesOutCount",
            "TransferClausesOutBuyableCount",
            "TransferClausesOutBuyableTotalValue",
            "TransferClausesIn",
            "TransferClausesOut"
        };

        public static readonly string[] ClauseItemProps = new[]
        {
            "ID",
            "Person",
            "BuyingClub",
            "SellingClub",
            "ClauseBuyoutCashValue",
            "ClauseBuyoutString",
            "ClauseDescriptionString",
            "ClauseDescriptionTitle",
            "ClauseNumberMonthsLeft",
            "ClauseNumberPaymentsLeft",
            "ClauseProgressString",
            "ClauseValueString",
            "ClauseType",
            "ExpiryDate",
            "ClauseStartDate",
            "HumanIsBuying",
            "ShouldShowBuyClauseButton",
            "ShouldShowSellClauseButton",
            "ShouldShowBuyBackClauseButton"
        };

        public static readonly string[] TransferRoomProps = new[]
        {
            "PitchOpportunitiesTotalCount",
            "HumanAdvertsTotalCount",
            "PitchActivitiesTotalCount",
            "PitchOpportunitiesList",
            "PitchOpportunitiesTopOpportunitiesList",
            "HumanAdvertsList",
            "HumanAdvertsListTopRecommendations",
            "HumanAdvertsResponsesList",
            "TransferRoomOfferedPlayers"
        };

        public static readonly string[] ManagerTddProps = new[]
        {
            "HumanPlayersOfferedByVariousAgentsOnTDD",
            "HumanTransferDeadlineDayCountdown"
        };

        public static readonly string[] OfferedPlayerLiteProps = new[]
        {
            "UniqueId",
            "Name",
            "FullName",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "Club",
            "CurrentClub",
            "NationalityText",
            "TransferValueRange",
            "PersonIsTransferTarget",
            "PlayerCurrentAbility",
            "PlayerPotentialAbility"
        };

        public static readonly string[] SelectedPersonAgentProps = new[]
        {
            "Name",
            "FullName",
            "UniqueId",
            "Age",
            "PositionCombinedString",
            "NaturalPositionShortString",
            "Club",
            "CurrentClub",
            "Agent",
            "PlayerAgentDemands",
            "TransferValueRange",
            "TransferConfidence",
            "IntermediaryOfferDataSet",
            "TransferStatusDetails",
            "ActiveTransferOffersCount",
            "PersonIsTransferTarget",
            "CanHumanMakeTransferOffer",
            "CanHumanChangeTransferOffer",
            "AgentOfferToClubsInfo",
            "PlayerAgentSaleBio",
            "PlayerCurrentAbility",
            "PlayerPotentialAbility"
        };

        public static readonly string[] AgentProfileProps = new[]
        {
            "UniqueId",
            "Name",
            "FullName",
            "AgentFeePercentage",
            "AgentAbility",
            "AgentScope",
            "AgentAreaCoveredByScope",
            "AgentAverageResponseTime",
            "AgentBasedCountry",
            "AgentClientCount",
            "AgentDescription"
        };

        public static readonly string[] AgentDemandsProps = new[]
        {
            "AgentPlayerDemandsInterestLevelString",
            "AgentPlayerDemandsStrings",
            "AgentPlayerDemandsStringsCount",
            "AgentPlayerDemandsIsContractRenewal",
            "Date",
            "Agent"
        };

        public static readonly string[] IntermediaryProps = new[]
        {
            "IntermediaryOffersMinValue",
            "IntermediaryOffersMaxValue",
            "IntermediaryOffersMinMaxString",
            "IntermediaryOffersDateOffersWillBeReceived",
            "TransferOfferType"
        };

        public static bool NormalizeTransferIntelActionOp(string rawOp, out ActionID actionId)
        {
            actionId = ActionID.None;
            if (string.IsNullOrWhiteSpace(rawOp))
                return false;

            string norm = rawOp.Trim().ToLowerInvariant().Replace('-', '_').Replace(' ', '_');
            switch (norm)
            {
                case "persuade_agent_reengage":
                    actionId = ActionID.PersuadePlayerAgentToDisregardFailedContractNegotiations;
                    return true;
                case "ask_agent_availability":
                    actionId = ActionID.PersonAskPlayerAgentAboutClientAvailability;
                    return true;
                case "ask_agent_renewal":
                    actionId = ActionID.PersonAskAgentAboutClientContractRenewal;
                    return true;
                case "ask_agent_offer_clubs":
                    actionId = ActionID.PersonAskAgentToOfferClientToClubs;
                    return true;
                case "ask_intermediaries_offer":
                    actionId = ActionID.PersonAskIntermediariesToOfferPlayerToClubs;
                    return true;
                case "trigger_auto_extend":
                    actionId = ActionID.PersonTriggerAutoExtendContractClause;
                    return true;
                case "generate_market_interest":
                    actionId = ActionID.AskPlayerAgentAboutGenerateMarketInterest;
                    return true;
                case "withdraw_transfer_offer":
                    actionId = ActionID.PersonWithdrawPlayerTransferOffer;
                    return true;
                case "withdraw_contract_offer":
                    actionId = ActionID.PersonWithdrawContractOffer;
                    return true;
                case "add_transfer_target":
                    actionId = ActionID.PersonAddPlayersAsTransferTargets;
                    return true;
                case "remove_transfer_target":
                    actionId = ActionID.PersonRemovePlayersAsTransferTargets;
                    return true;
                default:
                    return false;
            }
        }

        public static bool TryNormalizeClauseAction(string rawAction, out string normalizedAction)
        {
            normalizedAction = "";
            if (string.IsNullOrWhiteSpace(rawAction))
                return false;

            string norm = rawAction.Trim().ToLowerInvariant().Replace('-', '_').Replace(' ', '_');
            switch (norm)
            {
                case "buy_clause":
                case "sell_clause":
                case "buyback_clause":
                    normalizedAction = norm;
                    return true;
                default:
                    return false;
            }
        }

        public static string ClassifyClauseDirection(
            string sourceBucket,
            bool humanIsBuying,
            bool showBuyBackButton,
            string clauseTitle,
            string clauseDescription)
        {
            string combined = ((clauseTitle ?? "") + " " + (clauseDescription ?? "")).Trim().ToLowerInvariant();
            bool mentionsBuyBack = combined.Contains("buy back")
                || combined.Contains("buy-back")
                || combined.Contains("buyback")
                || combined.Contains("mua lại")
                || combined.Contains("mua lai");

            if (showBuyBackButton || mentionsBuyBack)
                return "buyback";

            string bucket = (sourceBucket ?? "").Trim().ToLowerInvariant();
            if (bucket == "in") return "in";
            if (bucket == "out") return "out";

            return humanIsBuying ? "out" : "in";
        }

        public static long ParseBuyoutAmount(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;

            string cleaned = MiniJson.CleanRichText(raw);
            if (string.IsNullOrEmpty(cleaned)) return 0;

            // If range text like "£2M - £4M", pick the upper bound segment cleanly
            int dashIdx = cleaned.IndexOf(" - ", StringComparison.Ordinal);
            if (dashIdx > 0 && dashIdx + 3 < cleaned.Length)
            {
                long rightVal = ParseBuyoutAmount(cleaned.Substring(dashIdx + 3));
                if (rightVal > 0) return rightVal;
            }

            string lower = cleaned.ToLowerInvariant();
            double multiplier = 1.0;
            if (lower.Contains("tỷ") || ContainsSuffixToken(lower, "ty") || ContainsSuffixToken(lower, "bn") || ContainsSuffixLetter(lower, 'b'))
                multiplier = 1_000_000_000.0;
            else if (lower.Contains("triệu") || lower.Contains("trieu") || ContainsSuffixToken(lower, "tr") || ContainsSuffixLetter(lower, 'm'))
                multiplier = 1_000_000.0;
            else if (lower.Contains("nghìn") || lower.Contains("nghin") || ContainsSuffixLetter(lower, 'k'))
                multiplier = 1_000.0;

            var numBuf = new StringBuilder(cleaned.Length);
            bool seenDigit = false;
            for (int i = 0; i < cleaned.Length; i++)
            {
                char c = cleaned[i];
                if (c >= '0' && c <= '9')
                {
                    seenDigit = true;
                    numBuf.Append(c);
                }
                else if ((c == '.' || c == ',') && seenDigit)
                {
                    numBuf.Append(c);
                }
                else if (seenDigit && numBuf.Length > 0)
                {
                    break;
                }
            }

            if (numBuf.Length == 0) return 0;
            string numStr = numBuf.ToString().TrimEnd('.', ',');
            if (string.IsNullOrEmpty(numStr)) return 0;

            // Distinguish thousand separator vs decimal separator cleanly
            int lastDot = numStr.LastIndexOf('.');
            int lastComma = numStr.LastIndexOf(',');
            string normalized;
            if (lastDot >= 0 && lastComma >= 0)
            {
                if (lastComma > lastDot)
                    normalized = numStr.Replace(".", "").Replace(',', '.');
                else
                    normalized = numStr.Replace(",", "");
            }
            else if (lastComma >= 0)
            {
                int afterComma = numStr.Length - lastComma - 1;
                if (afterComma == 3 && numStr.IndexOf(',') == lastComma && multiplier == 1.0)
                    normalized = numStr.Replace(",", "");
                else if (afterComma == 3 && numStr.IndexOf(',') != lastComma)
                    normalized = numStr.Replace(",", "");
                else
                    normalized = numStr.Replace(',', '.');
            }
            else if (lastDot >= 0)
            {
                int afterDot = numStr.Length - lastDot - 1;
                if (afterDot == 3 && (multiplier == 1.0 || numStr.IndexOf('.') != lastDot))
                    normalized = numStr.Replace(".", "");
                else
                    normalized = numStr;
            }
            else
            {
                normalized = numStr;
            }

            if (!double.TryParse(normalized, NumberStyles.Float, CultureInfo.InvariantCulture, out double val))
                return 0;

            if (double.IsNaN(val) || double.IsInfinity(val) || val <= 0.0)
                return 0;

            double scaled = val * multiplier;
            if (scaled >= long.MaxValue) return long.MaxValue;
            return (long)Math.Round(scaled);
        }

        public static long ParseClauseBuyoutValue(long? directCashValue, string buyoutString, string valueString)
        {
            if (directCashValue.HasValue && directCashValue.Value > 0)
                return directCashValue.Value;

            long fromBuyout = ParseBuyoutAmount(buyoutString);
            if (fromBuyout > 0) return fromBuyout;

            // Only parse valueString if it looks like currency rather than a bare percentage (e.g. "20%")
            if (!string.IsNullOrWhiteSpace(valueString) && !valueString.Contains("%"))
            {
                long fromValue = ParseBuyoutAmount(valueString);
                if (fromValue > 0) return fromValue;
            }

            return 0;
        }

        public static bool IsSentinelDate(string isoOrRaw)
        {
            if (string.IsNullOrWhiteSpace(isoOrRaw)) return true;
            string clean = MiniJson.CleanRichText(isoOrRaw).Trim();
            if (string.IsNullOrEmpty(clean) || clean == "-" || clean == "0") return true;

            if (clean.StartsWith("1900-01-01", StringComparison.Ordinal)
                || clean.StartsWith("1900-01-02", StringComparison.Ordinal)
                || clean.StartsWith("0001-01-01", StringComparison.Ordinal))
                return true;

            if (clean.Length >= 8
                && clean[0] >= '0' && clean[0] <= '9'
                && clean[1] >= '0' && clean[1] <= '9'
                && clean[2] >= '0' && clean[2] <= '9'
                && clean[3] >= '0' && clean[3] <= '9'
                && (clean[4] == '-' || clean[4] == '.' || clean[4] == '/')
                && int.TryParse(clean.Substring(0, 4), NumberStyles.Integer, CultureInfo.InvariantCulture, out int leadYear))
            {
                if (leadYear <= 1901) return true;
            }

            if (GameDateFormatHelper.TryParseToIsoDate(clean, out string iso)
                && iso.Length >= 4
                && int.TryParse(iso.Substring(0, 4), NumberStyles.Integer, CultureInfo.InvariantCulture, out int isoYear)
                && isoYear <= 1901)
            {
                return true;
            }

            if (System.DateTime.TryParse(clean, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var parsed)
                && parsed.Year <= 1901)
            {
                return true;
            }

            return false;
        }

        public static string SanitizeAgentResponseTime(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string clean = MiniJson.CleanRichText(raw).Trim();
            if (string.IsNullOrEmpty(clean) || clean == "0" || clean == "-") return "";

            if (clean.IndexOf("1900-01-01", StringComparison.Ordinal) >= 0
                || clean.IndexOf("1900-01-02", StringComparison.Ordinal) >= 0
                || clean.IndexOf("0001-01-01", StringComparison.Ordinal) >= 0)
                return "";

            int i = 0;
            int n = clean.Length;
            while (i < n)
            {
                if (clean[i] >= '0' && clean[i] <= '9')
                {
                    long acc = 0;
                    bool overflow = false;
                    while (i < n)
                    {
                        char ch = clean[i];
                        if (ch >= '0' && ch <= '9')
                        {
                            if (acc > 1_000_000_000L) overflow = true;
                            else acc = acc * 10 + (ch - '0');
                            i++;
                        }
                        else if ((ch == ',' || ch == '.') && i + 3 < n
                            && clean[i + 1] >= '0' && clean[i + 1] <= '9'
                            && clean[i + 2] >= '0' && clean[i + 2] <= '9'
                            && clean[i + 3] >= '0' && clean[i + 3] <= '9'
                            && (i + 4 >= n || clean[i + 4] < '0' || clean[i + 4] > '9'))
                        {
                            i++;
                        }
                        else
                        {
                            break;
                        }
                    }
                    if (overflow || acc >= 3650L)
                        return "";
                }
                else
                {
                    i++;
                }
            }

            return clean;
        }

        public static string FormatAgentScope(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string clean = MiniJson.CleanRichText(raw).Trim();
            if (string.IsNullOrEmpty(clean)) return "";

            switch (clean)
            {
                case "0": return "Nội địa";
                case "1": return "Khu vực";
                case "2": return "Quốc tế";
                case "3": return "Toàn cầu";
            }

            bool allDigits = true;
            for (int i = 0; i < clean.Length; i++)
            {
                if (clean[i] < '0' || clean[i] > '9')
                {
                    allDigits = false;
                    break;
                }
            }
            return allDigits ? "" : clean;
        }

        public static void ComputeClauseQuota(int rawInCount, int rawOutCount, out int takeIn, out int takeOut)
        {
            int safeIn = Math.Max(0, rawInCount);
            int safeOut = Math.Max(0, rawOutCount);
            takeIn = Math.Min(safeIn, MaxClausesInQuota);
            takeOut = Math.Min(safeOut, MaxClausesTotal - takeIn);
            if (takeIn + takeOut < MaxClausesTotal && safeIn > takeIn)
                takeIn = Math.Min(safeIn, MaxClausesTotal - takeOut);
        }

        private static bool ContainsSuffixLetter(string lower, char suffix)
        {
            for (int i = 1; i < lower.Length; i++)
            {
                if (lower[i] != suffix) continue;
                char prev = lower[i - 1];
                bool prevNumOrSpace = (prev >= '0' && prev <= '9') || prev == ' ';
                bool nextIsBoundary = (i + 1 >= lower.Length) || !char.IsLetter(lower[i + 1]);
                if (prevNumOrSpace && nextIsBoundary)
                    return true;
            }
            return false;
        }

        private static bool ContainsSuffixToken(string lower, string token)
        {
            if (string.IsNullOrEmpty(lower) || string.IsNullOrEmpty(token)) return false;
            int searchFrom = 1;
            while (searchFrom < lower.Length)
            {
                int idx = lower.IndexOf(token, searchFrom, StringComparison.Ordinal);
                if (idx < 0) return false;
                char prev = lower[idx - 1];
                bool prevNumOrSpace = (prev >= '0' && prev <= '9') || prev == ' ';
                int end = idx + token.Length;
                bool nextIsBoundary = (end >= lower.Length) || !char.IsLetter(lower[end]);
                if (prevNumOrSpace && nextIsBoundary)
                    return true;
                searchFrom = idx + 1;
            }
            return false;
        }
    }

    internal sealed partial class HybridRamEngine
    {
        internal bool TryReadPersonNameAndUidRam(int dbIdx, out long uid, out string name)
        {
            uid = 0;
            name = "";
            if (!IsReady || dbIdx < 0) return false;
            try
            {
                if (!TryReadPersonUidByDbIdx(dbIdx, out long liveUid) || liveUid <= 0)
                    return false;
                if (!TryResolvePerson(dbIdx, liveUid, out var resolved, out _))
                    return false;
                if (!TryResolveActualPersonSubObj(resolved, out IntPtr actualPersonPtr, out _) || actualPersonPtr == IntPtr.Zero)
                    return false;
                byte[] scratch = new byte[256];
                string display = ReadPersonDisplayNameRam(_mem, actualPersonPtr, scratch, liveUid);
                if (string.IsNullOrWhiteSpace(display) || display.StartsWith("#", StringComparison.Ordinal))
                    return false;
                uid = liveUid;
                name = display;
                return true;
            }
            catch
            {
                return false;
            }
        }

        internal bool TryReadClubNameAndUidRam(int dbIdx, out long uid, out string name)
        {
            uid = 0;
            name = "";
            if (!IsReady || dbIdx < 0) return false;
            try
            {
                if (!TryResolveEntityRecord(ExtendedRamEntityKind.Club, dbIdx, 0, out IntPtr clubPtr, out _, out _))
                    return false;
                long clubAddr = clubPtr.ToInt64();
                long liveUid = _mem.ReadUInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                if (liveUid <= 0) return false;
                byte[] scratch = new byte[256];
                TryReadSiCoreString(_mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubFullNamePtrOffset), scratch, out string fullName);
                TryReadSiCoreString(_mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubShortNamePtrOffset), scratch, out string shortName);
                string display = !string.IsNullOrWhiteSpace(fullName) ? fullName : shortName;
                if (string.IsNullOrWhiteSpace(display)) return false;
                uid = liveUid;
                name = display;
                return true;
            }
            catch
            {
                return false;
            }
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class TransferIntelClauseSlot
        {
            public TypedValue RawTv;
            public InteropReference ItemRef;
            public string Bucket;
            public int LocalIndex;
        }

        private sealed class TransferIntelClausePersonEntry
        {
            public string Bucket;
            public int LocalIndex;
            public InteropReference ContainerRef;
            public TypedValue PersonTv;
            public InteropReference PersonRef;
            public bool HasBuySell;
            public Il2CppSystem.Collections.Generic.List<TypedValue> ClausesList;
            public long ClausesCount;
            public string SingleClauseType = "";
        }

        private sealed class TransferIntelUnpackedClause
        {
            public string Bucket;
            public int OrderIndex;
            public int ClauseSubIndex;
            public TransferIntelClausePersonEntry PersonEntry;
            public TypedValue RawClauseTv;
            public InteropReference ClauseInteropRef;
            public Dictionary<string, TypedValue> BoundDict;
            public bool IsSummaryFallback;
        }

        private sealed class TransferIntelParsedClause
        {
            public string Bucket;
            public int OrderIndex;
            public bool PriorityActionable;
            public string Id = "";
            public string ClauseRefKey = "";
            public string Direction = "in";
            public InteropReference PersonRef;
            public string PlayerName = "";
            public long PlayerUid;
            public string PlayerRefKey = "";
            public InteropReference BuyingClubRef;
            public string BuyingClubName = "";
            public long BuyingClubUid;
            public InteropReference SellingClubRef;
            public string SellingClubName = "";
            public long SellingClubUid;
            public string ClauseType = "";
            public string Title = "";
            public string Description = "";
            public string Progress = "";
            public string ValueStr = "";
            public string BuyoutStr = "";
            public long BuyoutCash;
            public string ExpiryDate = "";
            public string StartDate = "";
            public long MonthsLeft;
            public long PaymentsLeft;
            public bool HumanIsBuying;
            public bool CanBuy;
            public bool CanSell;
            public bool CanBuyBack;
        }

        private sealed class TransferIntelCandidateRef
        {
            public InteropReference Ref;
            public string Source;
            public string SourceLabel;
        }

        private sealed class TransferIntelPlayerCard
        {
            public long Uid;
            public int Ca;
            public int Pa;
            public string Name;
            public string Json;
        }

        private sealed class TransferIntelClubNameCache
        {
            private readonly object _lock = new object();
            private readonly Dictionary<string, string> _names = new Dictionary<string, string>(StringComparer.Ordinal);
            private readonly Dictionary<string, long> _uids = new Dictionary<string, long>(StringComparer.Ordinal);

            public bool TryGet(string key, out string name, out long uid)
            {
                name = "";
                uid = 0;
                if (string.IsNullOrEmpty(key)) return false;
                lock (_lock)
                {
                    if (_names.TryGetValue(key, out string n))
                    {
                        name = n;
                        _uids.TryGetValue(key, out uid);
                        return true;
                    }
                }
                return false;
            }

            public void Put(string key, string name, long uid)
            {
                if (string.IsNullOrEmpty(key)) return;
                lock (_lock)
                {
                    _names[key] = name ?? "";
                    _uids[key] = uid;
                }
            }
        }

        // ==================== GET /api/transfers/intel?refKey=... ====================
        private void HandleTransferIntel(string personRefKey, Action<string> onDone)
        {
            long startedMs = Environment.TickCount64;
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish(TransferIntelBuildErrorJson(err));
                return;
            }

            try
            {
                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        EnsureRamEngineReady();
                        var clubRef = _cachedClubRef;
                        if (clubRef == null)
                        {
                            finish(TransferIntelBuildErrorJson("No active managed club found"));
                            return;
                        }

                        CaptureSaveGuid(clubRef);
                        var clubNameCache = new TransferIntelClubNameCache();

                        string clubName = "";
                        string clubRefKey = "";
                        int usedRamFlag = 0;

                        string clausesSummaryJson = TransferIntelEmptyClausesSummaryJson();
                        var clausesInJsons = new List<string>();
                        var clausesOutJsons = new List<string>();

                        long opportunitiesCount = 0;
                        long advertsCount = 0;
                        long activitiesCount = 0;
                        string deadlineDayCountdown = "";
                        var offeredPlayerJsons = new List<string>();
                        var dofTargetJsons = new List<string>();

                        string agentIntelJson = "null";

                        bool wantAgentIntel = !string.IsNullOrWhiteSpace(personRefKey);
                        int topRemaining = wantAgentIntel ? 2 : 1;

                        Action completeTopSection = () =>
                        {
                            if (Interlocked.Decrement(ref topRemaining) != 0)
                                return;

                            try
                            {
                                long elapsed = Math.Max(0, Environment.TickCount64 - startedMs);
                                bool ramTurbo = Volatile.Read(ref usedRamFlag) != 0 || (_ramEngine != null && _ramEngine.IsReady);

                                var sb = new StringBuilder(4096);
                                sb.Append("{\"ok\":true,");
                                sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                                sb.Append($"\"clubRefKey\":{MiniJson.Esc(clubRefKey ?? "")},");
                                sb.Append($"\"ramTurbo\":{(ramTurbo ? "true" : "false")},");
                                sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsed)},");
                                sb.Append($"\"clausesSummary\":{clausesSummaryJson},");
                                sb.Append($"\"clausesIn\":[{string.Join(",", clausesInJsons)}],");
                                sb.Append($"\"clausesOut\":[{string.Join(",", clausesOutJsons)}],");
                                sb.Append("\"transferRoom\":{");
                                sb.Append($"\"opportunitiesCount\":{MiniJson.Num(opportunitiesCount)},");
                                sb.Append($"\"advertsCount\":{MiniJson.Num(advertsCount)},");
                                sb.Append($"\"activitiesCount\":{MiniJson.Num(activitiesCount)},");
                                sb.Append($"\"deadlineDayCountdown\":{MiniJson.Esc(deadlineDayCountdown ?? "")},");
                                sb.Append($"\"offeredPlayers\":[{string.Join(",", offeredPlayerJsons)}],");
                                sb.Append($"\"dofTargets\":[{string.Join(",", dofTargetJsons)}]");
                                sb.Append("},");
                                sb.Append($"\"agentIntel\":{agentIntelJson}");
                                sb.Append("}");
                                finish(sb.ToString());
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleTransferIntel finalize error: " + ex.Message);
                                finish(TransferIntelBuildErrorJson("Transfer intel assembly failed: " + ex.Message));
                            }
                        };

                        // Top Section 1: Club Clauses + TransferRoom + DoF Targets + TDD Agent Offered Players
                        int clubTopDoneFlag = 0;
                        Action completeClubTopOnce = () =>
                        {
                            if (Interlocked.Exchange(ref clubTopDoneFlag, 1) == 0)
                                completeTopSection();
                        };

                        var clubProps = new List<string>(TransferIntelHelper.ClubRootProps);
                        BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (clubVals, clubScope) =>
                        {
                            try
                            {
                                clubName = TransferIntelCleanStr(TvToStrOrDyn(clubVals.GetValueOrDefault("Name")));
                                long clubUid = TvToLong(clubVals.GetValueOrDefault("UniqueId")) ?? 0;
                                int clubDbIdx = ExtractCategoryDbIndex(clubRef, EntityCategory.Club);
                                clubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, clubDbIdx, "club");
                                CacheEntity(clubRefKey, clubRef);
                                clubNameCache.Put(SafePersistentId(clubRef), clubName, clubUid);

                                var clausesRef = AsLiveRef(clubVals.GetValueOrDefault("TransferClauses"));
                                var transferRoomRef = AsLiveRef(clubVals.GetValueOrDefault("TransferRoom"));
                                var dofTargetsTv = clubVals.GetValueOrDefault("DofTransferTargets");

                                int clubSubRem = 2;
                                Action completeClubSub = () =>
                                {
                                    if (Interlocked.Decrement(ref clubSubRem) == 0)
                                        completeClubTopOnce();
                                };

                                // 1A: Transfer Clauses
                                TransferIntelReadClauses(clausesRef, clubRef, clubNameCache, (summaryJson, inList, outList) =>
                                {
                                    clausesSummaryJson = summaryJson;
                                    clausesInJsons = inList;
                                    clausesOutJsons = outList;
                                    completeClubSub();
                                });

                                // 1B: TransferRoom + TDD Agent Offered Players + DoF Targets
                                TransferIntelReadMarketFeed(
                                    transferRoomRef,
                                    dofTargetsTv,
                                    clubRef,
                                    clubNameCache,
                                    (oppCnt, advCnt, actCnt, countdown, offeredJsons, dofJsons, ramUsed) =>
                                    {
                                        opportunitiesCount = oppCnt;
                                        advertsCount = advCnt;
                                        activitiesCount = actCnt;
                                        deadlineDayCountdown = countdown ?? "";
                                        offeredPlayerJsons = offeredJsons;
                                        dofTargetJsons = dofJsons;
                                        if (ramUsed) Volatile.Write(ref usedRamFlag, 1);
                                        completeClubSub();
                                    });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleTransferIntel club bind error: " + ex.Message);
                                completeClubTopOnce();
                            }
                        });

                        // Top Section 2 (optional): Selected Person Agent Intel
                        if (wantAgentIntel)
                        {
                            TransferIntelReadAgentIntel(personRefKey.Trim(), clubRef, clubNameCache, (intelJson, ramUsed) =>
                            {
                                agentIntelJson = string.IsNullOrEmpty(intelJson) ? "null" : intelJson;
                                if (ramUsed) Volatile.Write(ref usedRamFlag, 1);
                                completeTopSection();
                            });
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleTransferIntel context error: " + ex.Message);
                        finish(TransferIntelBuildErrorJson(ex.Message));
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleTransferIntel outer error: " + ex.Message);
                finish(TransferIntelBuildErrorJson(ex.Message));
            }
        }

        // ==================== POST /api/transfers/intel/action ====================
        private void HandleTransferIntelAction(string body, Action<string> onDone)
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
                string rawClauseAction = GetDictVal(dict, "clauseAction");
                string rawOp = GetDictVal(dict, "op", "action");
                string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();
                string clauseRefKey = GetDictVal(dict, "clauseRefKey").Trim();

                // 1) Clause response action ("buy_clause" / "sell_clause" / "buyback_clause")
                string clauseCandidate = !string.IsNullOrEmpty(rawClauseAction) ? rawClauseAction : rawOp;
                if (TransferIntelHelper.TryNormalizeClauseAction(clauseCandidate, out string normClauseAction))
                {
                    string targetKey = !string.IsNullOrEmpty(clauseRefKey) ? clauseRefKey : refKey;
                    EnsureContextRefsThen(() =>
                    {
                        if (!string.IsNullOrEmpty(targetKey))
                        {
                            ResolveEntity("ref", targetKey, (resolvedRef, rErr) =>
                            {
                                if (resolvedRef != null)
                                {
                                    SendTypedInteropEvent(
                                        InteropEventIDs.EventFmxTransferClauseResponseConfirm,
                                        resolvedRef,
                                        TypedValue.Null,
                                        normClauseAction,
                                        finish);
                                    return;
                                }

                                var fallbackClub = _cachedClubRef ?? _cachedTeamRef ?? _cachedMgrRef;
                                ResolveSubRefAndSendEvent(
                                    fallbackClub,
                                    new[] { "TransferClauses" },
                                    InteropEventIDs.EventFmxTransferClauseResponseConfirm,
                                    TypedValue.Null,
                                    normClauseAction,
                                    finish,
                                    true);
                            });
                            return;
                        }

                        var baseClub = _cachedClubRef ?? _cachedTeamRef ?? _cachedMgrRef;
                        ResolveSubRefAndSendEvent(
                            baseClub,
                            new[] { "TransferClauses" },
                            InteropEventIDs.EventFmxTransferClauseResponseConfirm,
                            TypedValue.Null,
                            normClauseAction,
                            finish,
                            true);
                    });
                    return;
                }

                // 2) Canonical Player / Agent / Transfer Intel Action
                if (!TransferIntelHelper.NormalizeTransferIntelActionOp(rawOp, out ActionID actionId))
                {
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc("Unsupported transfer intel op: " + rawOp)}}}");
                    return;
                }

                var refKeys = NativeActionsHelper.ParseStringListRaw(GetDictVal(dict, "refKeys"));
                if (refKeys.Count > 1)
                {
                    DispatchCanonicalActionBatch(actionId, refKeys, finish);
                    return;
                }

                string singleRk = !string.IsNullOrEmpty(refKey) ? refKey : (refKeys.Count == 1 ? refKeys[0] : "");
                if (string.IsNullOrEmpty(singleRk))
                {
                    finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(rawOp)},\"error\":\"Missing target player refKey\"}}");
                    return;
                }

                DispatchCanonicalAction(actionId, "person", singleRk, finish);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleTransferIntelAction error: " + ex.Message);
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        // ==================== Section 1A: Club Transfer Clauses ====================
        private Dictionary<string, TypedValue> TransferIntelReadClauseDynamicDict(DynamicReference clauseDyn)
        {
            var dict = new Dictionary<string, TypedValue>(19);
            if (clauseDyn == null) return dict;

            Action<string, string> readField = (name, fourCc) =>
            {
                var v = ReadDynamicProp(clauseDyn, name, Cc(fourCc));
                if (v != null && !v.IsNull)
                    dict[name] = v;
            };

            readField("ID", "id  ");
            readField("Person", "pers");
            readField("BuyingClub", "TObc");
            readField("SellingClub", "ljv2");
            readField("ClauseBuyoutCashValue", "l8RW");
            readField("ClauseBuyoutString", "toWf");
            readField("ClauseDescriptionString", "QtdR");
            readField("ClauseDescriptionTitle", "uvu6");
            readField("ClauseNumberMonthsLeft", "9MvO");
            readField("ClauseNumberPaymentsLeft", "3ywI");
            readField("ClauseProgressString", "a8X2");
            readField("ClauseValueString", "87te");
            readField("ClauseType", "m aH");
            readField("ExpiryDate", "TLed");
            readField("HumanIsBuying", "TOhb");
            readField("ClauseStartDate", "liBe");
            readField("ShouldShowBuyClauseButton", "L1xU");
            readField("ShouldShowSellClauseButton", "ZwHt");
            readField("ShouldShowBuyBackClauseButton", "jy13");
            return dict;
        }

        private void TransferIntelReadClauses(
            InteropReference clausesRef,
            InteropReference clubRef,
            TransferIntelClubNameCache clubNameCache,
            Action<string, List<string>, List<string>> onComplete)
        {
            int completedFlag = 0;
            Action<string, List<string>, List<string>> completeOnce = (sJson, inL, outL) =>
            {
                if (Interlocked.Exchange(ref completedFlag, 1) == 0)
                    onComplete(sJson, inL, outL);
            };

            if (clausesRef == null)
            {
                completeOnce(TransferIntelEmptyClausesSummaryJson(), new List<string>(), new List<string>());
                return;
            }

            var containerProps = new List<string>(TransferIntelHelper.ClubClausesContainerProps);
            BindObjPropsWithContext(clausesRef, containerProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, cScope) =>
            {
                try
                {
                    long allCount = TvToLongOrDyn(cVals.GetValueOrDefault("TransferClausesAllCount")) ?? 0;
                    long inCount = TvToLongOrDyn(cVals.GetValueOrDefault("TransferClausesInCount")) ?? 0;
                    long inSellableCount = TvToLongOrDyn(cVals.GetValueOrDefault("TransferClausesInSellableCount")) ?? 0;
                    long inSellableTotalValue = TvToMoneyLong(cVals.GetValueOrDefault("TransferClausesInSellableTotalValue"));
                    long outCount = TvToLongOrDyn(cVals.GetValueOrDefault("TransferClausesOutCount")) ?? 0;
                    long outBuyableCount = TvToLongOrDyn(cVals.GetValueOrDefault("TransferClausesOutBuyableCount")) ?? 0;
                    long outBuyableTotalValue = TvToMoneyLong(cVals.GetValueOrDefault("TransferClausesOutBuyableTotalValue"));

                    var inTvList = TryGetTypedList(cVals.GetValueOrDefault("TransferClausesIn"));
                    var outTvList = TryGetTypedList(cVals.GetValueOrDefault("TransferClausesOut"));

                    int rawInLen = inTvList != null ? inTvList.Count : 0;
                    int rawOutLen = outTvList != null ? outTvList.Count : 0;
                    if (inCount <= 0 && rawInLen > 0) inCount = rawInLen;
                    if (outCount <= 0 && rawOutLen > 0) outCount = rawOutLen;
                    if (allCount <= 0 && (inCount > 0 || outCount > 0)) allCount = inCount + outCount;

                    int takeInPersons = Math.Min(rawInLen, TransferIntelHelper.MaxClausePersonsPerBucket);
                    int takeOutPersons = Math.Min(rawOutLen, TransferIntelHelper.MaxClausePersonsPerBucket);
                    var slots = new List<TransferIntelClauseSlot>(takeInPersons + takeOutPersons);

                    if (inTvList != null)
                    {
                        for (int i = 0; i < takeInPersons; i++)
                        {
                            TypedValue raw = null;
                            try { raw = inTvList[i]; } catch { }
                            if (raw == null || raw.IsNull) continue;
                            slots.Add(new TransferIntelClauseSlot
                            {
                                RawTv = raw,
                                ItemRef = AsLiveRef(raw),
                                Bucket = "in",
                                LocalIndex = i
                            });
                        }
                    }

                    if (outTvList != null)
                    {
                        for (int i = 0; i < takeOutPersons; i++)
                        {
                            TypedValue raw = null;
                            try { raw = outTvList[i]; } catch { }
                            if (raw == null || raw.IsNull) continue;
                            slots.Add(new TransferIntelClauseSlot
                            {
                                RawTv = raw,
                                ItemRef = AsLiveRef(raw),
                                Bucket = "out",
                                LocalIndex = i
                            });
                        }
                    }

                    if (slots.Count == 0)
                    {
                        string emptySummary = TransferIntelFormatClausesSummaryJson(
                            allCount, inCount, inSellableCount, inSellableTotalValue,
                            outCount, outBuyableCount, outBuyableTotalValue, 0, 0);
                        completeOnce(emptySummary, new List<string>(), new List<string>());
                        return;
                    }

                    // Step 1: Bind ONLY the 5 real ClubTransferClausesPersonReference properties
                    var personEntries = new TransferIntelClausePersonEntry[slots.Count];
                    var personContainerProps = new List<string>(TransferIntelHelper.ClausePersonProps);

                    BoundedAsyncWindow.Run(
                        slots.Count,
                        BoundedAsyncWindow.DefaultBindWindow,
                        (slotIdx, finishSlot) =>
                        {
                            var slot = slots[slotIdx];
                            int slotDoneFlag = 0;
                            Action completeSlot = () =>
                            {
                                if (Interlocked.Exchange(ref slotDoneFlag, 1) == 0)
                                    finishSlot();
                            };

                            try
                            {
                                Action<Dictionary<string, TypedValue>> consumePersonVals = pVals =>
                                {
                                    try
                                    {
                                        var pTv = pVals.GetValueOrDefault("Person");
                                        personEntries[slotIdx] = new TransferIntelClausePersonEntry
                                        {
                                            Bucket = slot.Bucket,
                                            LocalIndex = slot.LocalIndex,
                                            ContainerRef = slot.ItemRef,
                                            PersonTv = pTv,
                                            PersonRef = AsLiveRef(pTv),
                                            HasBuySell = TvToBool(pVals.GetValueOrDefault("HasClausesThatCanBeBoughtSold")),
                                            ClausesList = TryGetTypedList(pVals.GetValueOrDefault("TransferPersonClauses")),
                                            ClausesCount = TvToLongOrDyn(pVals.GetValueOrDefault("TransferPersonClausesCount")) ?? 0,
                                            SingleClauseType = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("TransferPersonSingleClauseType")))
                                        };
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("TransferIntelReadClauses person entry error: " + ex.Message);
                                    }
                                    completeSlot();
                                };

                                if (slot.ItemRef != null)
                                {
                                    BindObjPropsWithContext(slot.ItemRef, personContainerProps, 320, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pVals, pScope) =>
                                    {
                                        consumePersonVals(pVals ?? new Dictionary<string, TypedValue>());
                                    });
                                    return;
                                }

                                DynamicReference pDyn = null;
                                try { pDyn = slot.RawTv?.Get()?.TryCast<DynamicReference>(); } catch { }
                                if (pDyn != null)
                                {
                                    var dVals = new Dictionary<string, TypedValue>(5);
                                    var vPers = ReadDynamicProp(pDyn, "Person", Cc("pers"));
                                    if (vPers != null && !vPers.IsNull) dVals["Person"] = vPers;
                                    var vHas = ReadDynamicProp(pDyn, "HasClausesThatCanBeBoughtSold", Cc("gyzv"));
                                    if (vHas != null && !vHas.IsNull) dVals["HasClausesThatCanBeBoughtSold"] = vHas;
                                    var vList = ReadDynamicProp(pDyn, "TransferPersonClauses", Cc("iyOo"));
                                    if (vList != null && !vList.IsNull) dVals["TransferPersonClauses"] = vList;
                                    var vCnt = ReadDynamicProp(pDyn, "TransferPersonClausesCount", Cc("gqak"));
                                    if (vCnt != null && !vCnt.IsNull) dVals["TransferPersonClausesCount"] = vCnt;
                                    var vType = ReadDynamicProp(pDyn, "TransferPersonSingleClauseType", Cc("huVJ"));
                                    if (vType != null && !vType.IsNull) dVals["TransferPersonSingleClauseType"] = vType;
                                    consumePersonVals(dVals);
                                    return;
                                }
                            }
                            catch { }
                            completeSlot();
                        },
                        () =>
                        {
                            try
                            {
                                // Step 2: Prioritize HasClausesThatCanBeBoughtSold == true first per bucket, then unpack clauses
                                var prioritizedPersons = personEntries
                                    .Where(e => e != null)
                                    .OrderBy(e => e.Bucket == "in" ? 0 : 1)
                                    .ThenByDescending(e => e.HasBuySell)
                                    .ThenBy(e => e.LocalIndex)
                                    .ToList();

                                var unpacked = new List<TransferIntelUnpackedClause>(64);
                                int inUnpacked = 0;
                                int outUnpacked = 0;
                                int orderCounter = 0;

                                for (int i = 0; i < prioritizedPersons.Count; i++)
                                {
                                    var entry = prioritizedPersons[i];
                                    bool isIn = entry.Bucket == "in";
                                    int currentBucketCnt = isIn ? inUnpacked : outUnpacked;
                                    if (currentBucketCnt >= TransferIntelHelper.MaxClausesPerBucket)
                                        continue;

                                    if (entry.ClausesList != null && entry.ClausesList.Count > 0)
                                    {
                                        for (int ci = 0; ci < entry.ClausesList.Count; ci++)
                                        {
                                            if ((isIn ? inUnpacked : outUnpacked) >= TransferIntelHelper.MaxClausesPerBucket)
                                                break;

                                            TypedValue clauseTv = null;
                                            try { clauseTv = entry.ClausesList[ci]; } catch { }
                                            if (clauseTv == null || clauseTv.IsNull) continue;

                                            DynamicReference clauseDyn = null;
                                            try { clauseDyn = clauseTv.Get()?.TryCast<DynamicReference>(); } catch { }

                                            unpacked.Add(new TransferIntelUnpackedClause
                                            {
                                                Bucket = entry.Bucket,
                                                OrderIndex = orderCounter++,
                                                ClauseSubIndex = ci,
                                                PersonEntry = entry,
                                                RawClauseTv = clauseTv,
                                                ClauseInteropRef = clauseDyn == null ? AsLiveRef(clauseTv) : null,
                                                BoundDict = clauseDyn != null ? TransferIntelReadClauseDynamicDict(clauseDyn) : null,
                                                IsSummaryFallback = false
                                            });
                                            if (isIn) inUnpacked++; else outUnpacked++;
                                        }
                                    }
                                    else if (entry.PersonRef != null
                                        || !string.IsNullOrEmpty(entry.SingleClauseType)
                                        || entry.ClausesCount > 0
                                        || entry.HasBuySell)
                                    {
                                        // Fallback summary row when TransferPersonClauses is empty
                                        unpacked.Add(new TransferIntelUnpackedClause
                                        {
                                            Bucket = entry.Bucket,
                                            OrderIndex = orderCounter++,
                                            ClauseSubIndex = 0,
                                            PersonEntry = entry,
                                            IsSummaryFallback = true
                                        });
                                        if (isIn) inUnpacked++; else outUnpacked++;
                                    }
                                }

                                if (unpacked.Count == 0)
                                {
                                    string noneSummary = TransferIntelFormatClausesSummaryJson(
                                        allCount, inCount, inSellableCount, inSellableTotalValue,
                                        outCount, outBuyableCount, outBuyableTotalValue, 0, 0);
                                    completeOnce(noneSummary, new List<string>(), new List<string>());
                                    return;
                                }

                                // Step 3: Async bind ONLY for non-DynamicReference clause items (InteropReference fallback)
                                var asyncClauses = unpacked
                                    .Where(u => !u.IsSummaryFallback && u.BoundDict == null && u.RawClauseTv != null)
                                    .ToList();

                                Action finalizeAfterUnpack = () =>
                                {
                                    try
                                    {
                                        TransferIntelResolveAndEmitClauses(
                                            unpacked,
                                            clubRef,
                                            clubNameCache,
                                            allCount,
                                            inCount,
                                            inSellableCount,
                                            inSellableTotalValue,
                                            outCount,
                                            outBuyableCount,
                                            outBuyableTotalValue,
                                            completeOnce);
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("TransferIntelReadClauses finalize error: " + ex.Message);
                                        completeOnce(TransferIntelEmptyClausesSummaryJson(), new List<string>(), new List<string>());
                                    }
                                };

                                if (asyncClauses.Count == 0)
                                {
                                    finalizeAfterUnpack();
                                    return;
                                }

                                var itemProps = new List<string>(TransferIntelHelper.ClauseItemProps);
                                BoundedAsyncWindow.Run(
                                    asyncClauses.Count,
                                    BoundedAsyncWindow.DefaultBindWindow,
                                    (aIdx, finishAsync) =>
                                    {
                                        var target = asyncClauses[aIdx];
                                        int aFlag = 0;
                                        Action doneAsync = () =>
                                        {
                                            if (Interlocked.Exchange(ref aFlag, 1) == 0)
                                                finishAsync();
                                        };
                                        try
                                        {
                                            ReadDynamicOrInteropProps(target.RawClauseTv, itemProps, 320, dict =>
                                            {
                                                target.BoundDict = dict ?? new Dictionary<string, TypedValue>();
                                                doneAsync();
                                            });
                                        }
                                        catch
                                        {
                                            target.BoundDict = new Dictionary<string, TypedValue>();
                                            doneAsync();
                                        }
                                    },
                                    finalizeAfterUnpack);
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("TransferIntelReadClauses unpack error: " + ex.Message);
                                completeOnce(TransferIntelEmptyClausesSummaryJson(), new List<string>(), new List<string>());
                            }
                        });
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("TransferIntelReadClauses container error: " + ex.Message);
                    completeOnce(TransferIntelEmptyClausesSummaryJson(), new List<string>(), new List<string>());
                }
            });
        }

        private void TransferIntelResolveAndEmitClauses(
            List<TransferIntelUnpackedClause> unpacked,
            InteropReference clubRef,
            TransferIntelClubNameCache clubNameCache,
            long allCount,
            long inCount,
            long inSellableCount,
            long inSellableTotalValue,
            long outCount,
            long outBuyableCount,
            long outBuyableTotalValue,
            Action<string, List<string>, List<string>> completeOnce)
        {
            var parsedList = new List<TransferIntelParsedClause>(unpacked.Count);
            var personNameCache = new TransferIntelClubNameCache();
            var unresolvedPersons = new Dictionary<string, InteropReference>(StringComparer.Ordinal);
            var unresolvedClubs = new Dictionary<string, InteropReference>(StringComparer.Ordinal);
            bool ramReady = _ramEngine != null && _ramEngine.IsReady;

            Action<InteropReference, Action<string, long>> tryResolvePersonSync = (pRef, apply) =>
            {
                if (pRef == null) return;
                string pid = SafePersistentId(pRef);
                if (personNameCache.TryGet(pid, out string cachedName, out long cachedUid))
                {
                    apply(cachedName, cachedUid);
                    return;
                }
                int dbIdx = ExtractCategoryDbIndex(pRef, EntityCategory.Person);
                if (ramReady && dbIdx >= 0 && _ramEngine.TryReadPersonNameAndUidRam(dbIdx, out long rUid, out string rName))
                {
                    personNameCache.Put(pid, rName, rUid);
                    apply(rName, rUid);
                    return;
                }
                if (!string.IsNullOrEmpty(pid) && !unresolvedPersons.ContainsKey(pid))
                    unresolvedPersons[pid] = pRef;
            };

            Action<InteropReference, Action<string, long>> tryResolveClubSync = (cRef, apply) =>
            {
                if (cRef == null) return;
                string cid = SafePersistentId(cRef);
                if (clubNameCache != null && clubNameCache.TryGet(cid, out string cachedName, out long cachedUid))
                {
                    apply(cachedName, cachedUid);
                    return;
                }
                int dbIdx = ExtractCategoryDbIndex(cRef, EntityCategory.Club);
                if (ramReady && dbIdx >= 0 && _ramEngine.TryReadClubNameAndUidRam(dbIdx, out long rUid, out string rName))
                {
                    if (clubNameCache != null) clubNameCache.Put(cid, rName, rUid);
                    apply(rName, rUid);
                    return;
                }
                if (!string.IsNullOrEmpty(cid) && !unresolvedClubs.ContainsKey(cid))
                    unresolvedClubs[cid] = cRef;
            };

            for (int i = 0; i < unpacked.Count; i++)
            {
                var u = unpacked[i];
                var pEntry = u.PersonEntry;
                var parsed = new TransferIntelParsedClause
                {
                    Bucket = u.Bucket,
                    OrderIndex = u.OrderIndex
                };

                if (u.IsSummaryFallback)
                {
                    string idStr = $"{u.Bucket}_p{MiniJson.Num(pEntry.LocalIndex)}";
                    string clauseCacheKey = $"clause_{u.Bucket}_{MiniJson.Num(pEntry.LocalIndex)}_{idStr}";
                    if (pEntry.ContainerRef != null)
                        CacheEntity(clauseCacheKey, pEntry.ContainerRef);

                    parsed.Id = idStr;
                    parsed.ClauseRefKey = clauseCacheKey;
                    parsed.PersonRef = pEntry.PersonRef;
                    parsed.PlayerName = TransferIntelCleanStr(TvToStrOrDyn(pEntry.PersonTv));
                    parsed.ClauseType = pEntry.SingleClauseType ?? "";
                    parsed.Title = pEntry.ClausesCount > 1
                        ? $"{MiniJson.Num(pEntry.ClausesCount)} điều khoản chuyển nhượng"
                        : "Điều khoản chuyển nhượng";
                    parsed.Description = !string.IsNullOrEmpty(pEntry.SingleClauseType)
                        ? pEntry.SingleClauseType
                        : parsed.Title;
                    parsed.CanBuy = pEntry.HasBuySell && u.Bucket == "out";
                    parsed.CanSell = pEntry.HasBuySell && u.Bucket == "in";
                    parsed.Direction = TransferIntelHelper.ClassifyClauseDirection(
                        u.Bucket, u.Bucket == "out", false, parsed.Title, parsed.Description);
                    parsed.PriorityActionable = pEntry.HasBuySell;
                }
                else
                {
                    var iVals = u.BoundDict ?? new Dictionary<string, TypedValue>();
                    string idStr = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ID")));
                    if (string.IsNullOrEmpty(idStr))
                        idStr = $"{u.Bucket}_{MiniJson.Num(pEntry.LocalIndex)}_{MiniJson.Num(u.ClauseSubIndex)}";

                    string clauseCacheKey = $"clause_{u.Bucket}_{MiniJson.Num(pEntry.LocalIndex)}_{MiniJson.Num(u.ClauseSubIndex)}_{idStr}";
                    InteropReference actionRef = u.ClauseInteropRef ?? pEntry.ContainerRef;
                    if (actionRef != null)
                        CacheEntity(clauseCacheKey, actionRef);

                    string title = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseDescriptionTitle")));
                    string desc = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseDescriptionString")));
                    string progress = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseProgressString")));
                    string valueStr = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseValueString")));
                    string buyoutStr = TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseBuyoutString")));
                    string clauseType = FirstNonEmptyText(
                        TransferIntelCleanStr(TvToStrOrDyn(iVals.GetValueOrDefault("ClauseType"))),
                        pEntry.SingleClauseType);

                    var rawCashTv = iVals.GetValueOrDefault("ClauseBuyoutCashValue");
                    long? rawCash = TvToLongOrDyn(rawCashTv);
                    if (!rawCash.HasValue || rawCash.Value <= 0)
                    {
                        long moneyCash = TvToMoneyLong(rawCashTv);
                        if (moneyCash > 0) rawCash = moneyCash;
                    }
                    long buyoutCash = TransferIntelHelper.ParseClauseBuyoutValue(rawCash, buyoutStr, valueStr);

                    string expiryDate = TransferIntelFormatDate(iVals.GetValueOrDefault("ExpiryDate"));
                    string startDate = TransferIntelFormatDate(iVals.GetValueOrDefault("ClauseStartDate"));
                    long monthsLeft = TvToLongOrDyn(iVals.GetValueOrDefault("ClauseNumberMonthsLeft")) ?? 0;
                    long paymentsLeft = TvToLongOrDyn(iVals.GetValueOrDefault("ClauseNumberPaymentsLeft")) ?? 0;

                    bool humanIsBuying = TvToBool(iVals.GetValueOrDefault("HumanIsBuying"));
                    bool canBuy = TvToBool(iVals.GetValueOrDefault("ShouldShowBuyClauseButton"));
                    bool canSell = TvToBool(iVals.GetValueOrDefault("ShouldShowSellClauseButton"));
                    bool canBuyBack = TvToBool(iVals.GetValueOrDefault("ShouldShowBuyBackClauseButton"));

                    string direction = TransferIntelHelper.ClassifyClauseDirection(
                        u.Bucket, humanIsBuying, canBuyBack, title, desc);

                    var personTv = iVals.GetValueOrDefault("Person") ?? pEntry.PersonTv;
                    var buyingTv = iVals.GetValueOrDefault("BuyingClub");
                    var sellingTv = iVals.GetValueOrDefault("SellingClub");

                    parsed.Id = idStr;
                    parsed.ClauseRefKey = clauseCacheKey;
                    parsed.Direction = direction;
                    parsed.PersonRef = AsLiveRef(personTv) ?? pEntry.PersonRef;
                    parsed.PlayerName = TransferIntelCleanStr(TvToStrOrDyn(personTv));
                    parsed.BuyingClubRef = AsLiveRef(buyingTv);
                    parsed.BuyingClubName = TransferIntelCleanStr(TvToStrOrDyn(buyingTv));
                    parsed.SellingClubRef = AsLiveRef(sellingTv);
                    parsed.SellingClubName = TransferIntelCleanStr(TvToStrOrDyn(sellingTv));
                    parsed.ClauseType = clauseType;
                    parsed.Title = title;
                    parsed.Description = desc;
                    parsed.Progress = progress;
                    parsed.ValueStr = valueStr;
                    parsed.BuyoutStr = buyoutStr;
                    parsed.BuyoutCash = buyoutCash;
                    parsed.ExpiryDate = expiryDate;
                    parsed.StartDate = startDate;
                    parsed.MonthsLeft = monthsLeft;
                    parsed.PaymentsLeft = paymentsLeft;
                    parsed.HumanIsBuying = humanIsBuying;
                    parsed.CanBuy = canBuy;
                    parsed.CanSell = canSell;
                    parsed.CanBuyBack = canBuyBack;
                    parsed.PriorityActionable = canBuy || canSell || canBuyBack || pEntry.HasBuySell;
                }

                if (parsed.PersonRef != null)
                {
                    tryResolvePersonSync(parsed.PersonRef, (pName, pUid) =>
                    {
                        if (!string.IsNullOrEmpty(pName)) parsed.PlayerName = pName;
                        if (pUid > 0) parsed.PlayerUid = pUid;
                    });
                }
                if (parsed.BuyingClubRef != null)
                {
                    tryResolveClubSync(parsed.BuyingClubRef, (cName, cUid) =>
                    {
                        if (!string.IsNullOrEmpty(cName)) parsed.BuyingClubName = cName;
                        if (cUid > 0) parsed.BuyingClubUid = cUid;
                    });
                }
                if (parsed.SellingClubRef != null)
                {
                    tryResolveClubSync(parsed.SellingClubRef, (cName, cUid) =>
                    {
                        if (!string.IsNullOrEmpty(cName)) parsed.SellingClubName = cName;
                        if (cUid > 0) parsed.SellingClubUid = cUid;
                    });
                }

                parsedList.Add(parsed);
            }

            Action serializeAll = () =>
            {
                var ordered = parsedList
                    .OrderByDescending(c => c.PriorityActionable)
                    .ThenBy(c => c.OrderIndex)
                    .ToList();

                var inJsons = new List<string>();
                var outJsons = new List<string>();

                for (int i = 0; i < ordered.Count; i++)
                {
                    var c = ordered[i];
                    if (c.PersonRef != null)
                    {
                        string pid = SafePersistentId(c.PersonRef);
                        if (personNameCache.TryGet(pid, out string pName, out long pUid))
                        {
                            if (!string.IsNullOrEmpty(pName)) c.PlayerName = pName;
                            if (pUid > 0) c.PlayerUid = pUid;
                        }
                        int pDbIdx = ExtractCategoryDbIndex(c.PersonRef, EntityCategory.Person);
                        c.PlayerRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, c.PlayerUid, pDbIdx, $"cl_{MiniJson.Num(i)}");
                        CacheEntity(c.PlayerRefKey, c.PersonRef);
                        if (c.PlayerUid > 0) CacheEntity($"p_{MiniJson.Num(c.PlayerUid)}", c.PersonRef);
                    }

                    if (c.BuyingClubRef != null && clubNameCache != null)
                    {
                        string cid = SafePersistentId(c.BuyingClubRef);
                        if (clubNameCache.TryGet(cid, out string cName, out long cUid))
                        {
                            if (!string.IsNullOrEmpty(cName)) c.BuyingClubName = cName;
                            if (cUid > 0) c.BuyingClubUid = cUid;
                        }
                    }

                    if (c.SellingClubRef != null && clubNameCache != null)
                    {
                        string cid = SafePersistentId(c.SellingClubRef);
                        if (clubNameCache.TryGet(cid, out string cName, out long cUid))
                        {
                            if (!string.IsNullOrEmpty(cName)) c.SellingClubName = cName;
                            if (cUid > 0) c.SellingClubUid = cUid;
                        }
                    }

                    var sb = new StringBuilder(512);
                    sb.Append("{");
                    sb.Append($"\"id\":{MiniJson.Esc(c.Id)},");
                    sb.Append($"\"clauseRefKey\":{MiniJson.Esc(c.ClauseRefKey)},");
                    sb.Append($"\"direction\":{MiniJson.Esc(c.Direction)},");
                    sb.Append($"\"bucket\":{MiniJson.Esc(c.Bucket)},");
                    sb.Append($"\"playerName\":{MiniJson.Esc(c.PlayerName)},");
                    sb.Append($"\"playerUid\":{MiniJson.Num(c.PlayerUid)},");
                    sb.Append($"\"playerRefKey\":{MiniJson.Esc(c.PlayerRefKey)},");
                    sb.Append($"\"buyingClub\":{MiniJson.Esc(c.BuyingClubName)},");
                    sb.Append($"\"buyingClubUid\":{MiniJson.Num(c.BuyingClubUid)},");
                    sb.Append($"\"sellingClub\":{MiniJson.Esc(c.SellingClubName)},");
                    sb.Append($"\"sellingClubUid\":{MiniJson.Num(c.SellingClubUid)},");
                    sb.Append($"\"clauseType\":{MiniJson.Esc(c.ClauseType)},");
                    sb.Append($"\"title\":{MiniJson.Esc(c.Title)},");
                    sb.Append($"\"description\":{MiniJson.Esc(c.Description)},");
                    sb.Append($"\"progress\":{MiniJson.Esc(c.Progress)},");
                    sb.Append($"\"valueString\":{MiniJson.Esc(c.ValueStr)},");
                    sb.Append($"\"buyoutString\":{MiniJson.Esc(c.BuyoutStr)},");
                    sb.Append($"\"buyoutCashValue\":{MiniJson.Num(c.BuyoutCash)},");
                    sb.Append($"\"expiryDate\":{MiniJson.Esc(c.ExpiryDate)},");
                    sb.Append($"\"startDate\":{MiniJson.Esc(c.StartDate)},");
                    sb.Append($"\"monthsLeft\":{MiniJson.Num(c.MonthsLeft)},");
                    sb.Append($"\"paymentsLeft\":{MiniJson.Num(c.PaymentsLeft)},");
                    sb.Append($"\"humanIsBuying\":{(c.HumanIsBuying ? "true" : "false")},");
                    sb.Append($"\"canBuyClause\":{(c.CanBuy ? "true" : "false")},");
                    sb.Append($"\"canSellClause\":{(c.CanSell ? "true" : "false")},");
                    sb.Append($"\"canBuyBackClause\":{(c.CanBuyBack ? "true" : "false")}");
                    sb.Append("}");

                    if (c.Bucket == "in") inJsons.Add(sb.ToString());
                    else outJsons.Add(sb.ToString());
                }

                string summaryJson = TransferIntelFormatClausesSummaryJson(
                    allCount, inCount, inSellableCount, inSellableTotalValue,
                    outCount, outBuyableCount, outBuyableTotalValue,
                    inJsons.Count, outJsons.Count);
                completeOnce(summaryJson, inJsons, outJsons);
            };

            var missingPersons = unresolvedPersons.ToList();
            var missingClubs = unresolvedClubs.ToList();
            int batchRem = (missingPersons.Count > 0 ? 1 : 0) + (missingClubs.Count > 0 ? 1 : 0);
            if (batchRem == 0)
            {
                serializeAll();
                return;
            }

            Action onBatchDone = () =>
            {
                if (Interlocked.Decrement(ref batchRem) == 0)
                    serializeAll();
            };

            if (missingPersons.Count > 0)
            {
                var pProps = new List<string> { "UniqueId", "Name", "FullName" };
                BoundedAsyncWindow.Run(
                    missingPersons.Count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        var kv = missingPersons[idx];
                        BindObjPropsWithContext(kv.Value, pProps, 260, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pVals, _) =>
                        {
                            try
                            {
                                long uid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;
                                string name = FirstNonEmptyText(
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("Name"))),
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("FullName"))));
                                if (!string.IsNullOrEmpty(name) || uid > 0)
                                    personNameCache.Put(kv.Key, name, uid);
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    onBatchDone);
            }

            if (missingClubs.Count > 0)
            {
                BoundedAsyncWindow.Run(
                    missingClubs.Count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        var kv = missingClubs[idx];
                        TransferIntelResolveClubLabel(kv.Value, clubRef, clubNameCache, (cName, cUid) =>
                        {
                            finishSlot();
                        });
                    },
                    onBatchDone);
            }
        }

        // ==================== Section 1B: TransferRoom + Agent TDD + DoF Targets ====================
        private void TransferIntelReadMarketFeed(
            InteropReference transferRoomRef,
            TypedValue dofTargetsTv,
            InteropReference clubRef,
            TransferIntelClubNameCache clubNameCache,
            Action<long, long, long, string, List<string>, List<string>, bool> onComplete)
        {
            long oppCount = 0;
            long advCount = 0;
            long actCount = 0;
            string countdown = "";

            var offeredCandidates = new List<TransferIntelCandidateRef>();
            var dofCandidates = new List<TransferIntelCandidateRef>();
            var offeredSeen = new HashSet<string>(StringComparer.Ordinal);
            var dofSeen = new HashSet<string>(StringComparer.Ordinal);
            var candLock = new object();

            Action<Il2CppSystem.Collections.Generic.List<TypedValue>, string, string, bool, int> collectFromList =
                (tvList, srcKey, srcLabel, isDof, cap) =>
                {
                    if (tvList == null || tvList.Count == 0) return;
                    lock (candLock)
                    {
                        var dest = isDof ? dofCandidates : offeredCandidates;
                        var seen = isDof ? dofSeen : offeredSeen;
                        for (int i = 0; i < tvList.Count && dest.Count < cap; i++)
                        {
                            var iref = TransferIntelExtractCandidateRef(tvList[i]);
                            if (iref == null) continue;
                            string pid = SafePersistentId(iref);
                            if (!string.IsNullOrEmpty(pid) && !seen.Add(pid)) continue;
                            dest.Add(new TransferIntelCandidateRef
                            {
                                Ref = iref,
                                Source = srcKey,
                                SourceLabel = srcLabel
                            });
                        }
                    }
                };

            // Pre-extract direct DoF targets list if already a list
            var directDofList = TryGetTypedList(dofTargetsTv);
            if (directDofList != null)
                collectFromList(directDofList, "dof_target", "Mục tiêu DoF", true, TransferIntelHelper.MaxDofTargets);

            var dofContainerRef = directDofList == null ? AsLiveRef(dofTargetsTv) : null;

            int gatherRem = 1;
            Action finishGather = () =>
            {
                if (Interlocked.Decrement(ref gatherRem) != 0)
                    return;

                int enrichRem = 2;
                var offeredJsons = new List<string>();
                var dofJsons = new List<string>();
                int anyRamUsed = 0;

                Action finishEnrich = () =>
                {
                    if (Interlocked.Decrement(ref enrichRem) == 0)
                    {
                        onComplete(oppCount, advCount, actCount, countdown, offeredJsons, dofJsons, Volatile.Read(ref anyRamUsed) != 0);
                    }
                };

                TransferIntelEnrichCandidates(offeredCandidates, clubRef, clubNameCache, (cards, ramUsed) =>
                {
                    if (ramUsed) Volatile.Write(ref anyRamUsed, 1);
                    offeredJsons = cards
                        .OrderByDescending(c => c.Pa)
                        .ThenByDescending(c => c.Ca)
                        .ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                        .Select(c => c.Json)
                        .ToList();
                    finishEnrich();
                });

                TransferIntelEnrichCandidates(dofCandidates, clubRef, clubNameCache, (cards, ramUsed) =>
                {
                    if (ramUsed) Volatile.Write(ref anyRamUsed, 1);
                    dofJsons = cards
                        .OrderByDescending(c => c.Pa)
                        .ThenByDescending(c => c.Ca)
                        .ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
                        .Select(c => c.Json)
                        .ToList();
                    finishEnrich();
                });
            };

            // 1) Bind TransferRoomReference
            if (transferRoomRef != null)
            {
                Interlocked.Increment(ref gatherRem);
                var trProps = new List<string>(TransferIntelHelper.TransferRoomProps);
                BindObjPropsWithContext(transferRoomRef, trProps, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (trVals, trScope) =>
                {
                    try
                    {
                        oppCount = TvToLongOrDyn(trVals.GetValueOrDefault("PitchOpportunitiesTotalCount")) ?? 0;
                        advCount = TvToLongOrDyn(trVals.GetValueOrDefault("HumanAdvertsTotalCount")) ?? 0;
                        actCount = TvToLongOrDyn(trVals.GetValueOrDefault("PitchActivitiesTotalCount")) ?? 0;

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("TransferRoomOfferedPlayers")),
                            "transfer_room",
                            "TransferRoom chào bán",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("PitchOpportunitiesList")),
                            "pitch_opportunity",
                            "Cơ hội TransferRoom",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("PitchOpportunitiesTopOpportunitiesList")),
                            "pitch_opportunity",
                            "Cơ hội nổi bật",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("HumanAdvertsResponsesList")),
                            "advert_response",
                            "Phản hồi Quảng cáo",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("HumanAdvertsListTopRecommendations")),
                            "transfer_room",
                            "Đề xuất TransferRoom",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);

                        collectFromList(
                            TryGetTypedList(trVals.GetValueOrDefault("HumanAdvertsList")),
                            "transfer_room",
                            "Quảng cáo TransferRoom",
                            false,
                            TransferIntelHelper.MaxOfferedPlayers);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("TransferIntelReadMarketFeed TransferRoom error: " + ex.Message);
                    }
                    finishGather();
                });
            }

            // 2) Bind Manager TDD Agent Offered Players & Deadline Day Countdown
            if (_cachedMgrRef != null)
            {
                Interlocked.Increment(ref gatherRem);
                var mgrProps = new List<string>(TransferIntelHelper.ManagerTddProps);
                BindObjPropsWithContext(_cachedMgrRef, mgrProps, 450, false, _cachedMgrRef, _cachedTeamRef, clubRef, (mVals, mScope) =>
                {
                    try
                    {
                        var cdTv = mVals.GetValueOrDefault("HumanTransferDeadlineDayCountdown");
                        string cdStr = TransferIntelCleanStr(TvToStrOrDyn(cdTv));
                        if (string.IsNullOrEmpty(cdStr))
                        {
                            var cdNum = TvToLongOrDyn(cdTv);
                            if (cdNum.HasValue && cdNum.Value > 0)
                                cdStr = MiniJson.Num(cdNum.Value);
                        }
                        countdown = cdStr;

                        var tddTv = mVals.GetValueOrDefault("HumanPlayersOfferedByVariousAgentsOnTDD");
                        var tddList = TryGetTypedList(tddTv);
                        if (tddList != null)
                        {
                            collectFromList(tddList, "agent_tdd", "Agent chào bán", false, TransferIntelHelper.MaxOfferedPlayers);
                            finishGather();
                            return;
                        }

                        var tddRef = AsLiveRef(tddTv);
                        if (tddRef != null)
                        {
                            var tddSubProps = new List<string> { "TddAgentOfferedPlayerReferenceList", "Person" };
                            BindObjPropsWithContext(tddRef, tddSubProps, 350, false, _cachedMgrRef, _cachedTeamRef, clubRef, (tVals, tScope) =>
                            {
                                try
                                {
                                    var subList = TryGetTypedList(tVals.GetValueOrDefault("TddAgentOfferedPlayerReferenceList"));
                                    if (subList != null)
                                        collectFromList(subList, "agent_tdd", "Agent chào bán", false, TransferIntelHelper.MaxOfferedPlayers);

                                    var singleP = AsLiveRef(tVals.GetValueOrDefault("Person"));
                                    if (singleP != null)
                                    {
                                        lock (candLock)
                                        {
                                            string pid = SafePersistentId(singleP);
                                            if (offeredCandidates.Count < TransferIntelHelper.MaxOfferedPlayers
                                                && (string.IsNullOrEmpty(pid) || offeredSeen.Add(pid)))
                                            {
                                                offeredCandidates.Add(new TransferIntelCandidateRef
                                                {
                                                    Ref = singleP,
                                                    Source = "agent_tdd",
                                                    SourceLabel = "Agent chào bán"
                                                });
                                            }
                                        }
                                    }
                                }
                                catch { }
                                finishGather();
                            });
                            return;
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("TransferIntelReadMarketFeed manager TDD error: " + ex.Message);
                    }
                    finishGather();
                });
            }

            // 3) If DofTransferTargets was a container InteropReference instead of a direct list
            if (dofContainerRef != null)
            {
                Interlocked.Increment(ref gatherRem);
                var dofProps = new List<string> { "List", "Players", "Items", "Person" };
                BindObjPropsWithContext(dofContainerRef, dofProps, 350, false, _cachedMgrRef, _cachedTeamRef, clubRef, (dVals, dScope) =>
                {
                    try
                    {
                        var foundList = FirstNonEmptyTvList(
                            dVals.GetValueOrDefault("List"),
                            dVals.GetValueOrDefault("Players"),
                            dVals.GetValueOrDefault("Items"));
                        if (foundList != null)
                            collectFromList(foundList, "dof_target", "Mục tiêu DoF", true, TransferIntelHelper.MaxDofTargets);

                        var singleP = AsLiveRef(dVals.GetValueOrDefault("Person"));
                        if (singleP != null)
                        {
                            lock (candLock)
                            {
                                string pid = SafePersistentId(singleP);
                                if (dofCandidates.Count < TransferIntelHelper.MaxDofTargets
                                    && (string.IsNullOrEmpty(pid) || dofSeen.Add(pid)))
                                {
                                    dofCandidates.Add(new TransferIntelCandidateRef
                                    {
                                        Ref = singleP,
                                        Source = "dof_target",
                                        SourceLabel = "Mục tiêu DoF"
                                    });
                                }
                            }
                        }
                    }
                    catch { }
                    finishGather();
                });
            }

            finishGather();
        }

        private void TransferIntelEnrichCandidates(
            List<TransferIntelCandidateRef> candidates,
            InteropReference clubRef,
            TransferIntelClubNameCache clubNameCache,
            Action<List<TransferIntelPlayerCard>, bool> onComplete)
        {
            if (candidates == null || candidates.Count == 0)
            {
                onComplete(new List<TransferIntelPlayerCard>(), false);
                return;
            }

            var cards = new TransferIntelPlayerCard[candidates.Count];
            var personProps = new List<string>(TransferIntelHelper.OfferedPlayerLiteProps);
            var unwrapProps = new List<string> { "Person", "Player", "UniqueId", "Name" };
            int ramHits = 0;

            BoundedAsyncWindow.Run(
                candidates.Count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    var cand = candidates[idx];
                    if (cand == null || cand.Ref == null)
                    {
                        finishSlot();
                        return;
                    }

                    Action<InteropReference> enrichPersonRef = resolvedPerson =>
                    {
                        if (resolvedPerson == null)
                        {
                            finishSlot();
                            return;
                        }

                        BindObjPropsWithContext(resolvedPerson, personProps, 420, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pVals, pScope) =>
                        {
                            try
                            {
                                long uid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;
                                string name = FirstNonEmptyText(
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("Name"))),
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("FullName"))));
                                if (string.IsNullOrEmpty(name))
                                {
                                    finishSlot();
                                    return;
                                }

                                int dbIdx = ExtractCategoryDbIndex(resolvedPerson, EntityCategory.Person);
                                int ca = (int)(TvToLongOrDyn(pVals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0);
                                int pa = (int)(TvToLongOrDyn(pVals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0);
                                int prof = 0;
                                int amb = 0;
                                int cons = 0;
                                int imp = 0;
                                int inj = 0;

                                if (_ramEngine != null && _ramEngine.IsReady && uid > 0)
                                {
                                    int ramIdx = dbIdx;
                                    if (ramIdx < 0)
                                        _ramEngine.TryFindPersonDbIdxByUid(uid, out ramIdx);
                                    if (ramIdx >= 0 && _ramEngine.TryReadPlayerDynamicsRam(ramIdx, uid, out var ramDyn) && ramDyn != null)
                                    {
                                        if (ramDyn.Ca > 0) ca = ramDyn.Ca;
                                        if (ramDyn.Pa > 0) pa = ramDyn.Pa;
                                        prof = ramDyn.Professionalism;
                                        amb = ramDyn.Ambition;
                                        cons = ramDyn.Consistency;
                                        imp = ramDyn.ImportantMatches;
                                        inj = ramDyn.InjuryProneness;
                                        if (dbIdx < 0) dbIdx = ramIdx;
                                        Interlocked.Increment(ref ramHits);
                                    }
                                }

                                string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"ti_{MiniJson.Num(idx)}");
                                CacheEntity(refKey, resolvedPerson);

                                long age = TvToLongOrDyn(pVals.GetValueOrDefault("Age")) ?? 0;
                                string pos = FirstNonEmptyText(
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("PositionCombinedString"))),
                                    TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("NaturalPositionShortString"))));
                                string nat = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("NationalityText")));
                                var tvrTv = pVals.GetValueOrDefault("TransferValueRange");
                                string valRange = TransferIntelCleanStr(TvToTransferValueRange(tvrTv));
                                long estValMax = TvToTransferValueMax(tvrTv, valRange);
                                bool isTarget = TvToBool(pVals.GetValueOrDefault("PersonIsTransferTarget"))
                                    || string.Equals(cand.Source, "dof_target", StringComparison.Ordinal);

                                var clubTv = pVals.GetValueOrDefault("Club");
                                if (clubTv == null || clubTv.IsNull)
                                    clubTv = pVals.GetValueOrDefault("CurrentClub");
                                string pClubName = TransferIntelCleanStr(TvToStrOrDyn(clubTv));
                                var pClubRef = AsLiveRef(clubTv);

                                Action<string, long> emitCard = (finalClubName, finalClubUid) =>
                                {
                                    int headroom = pa > ca ? (pa - ca) : 0;
                                    var sb = new StringBuilder(512);
                                    sb.Append("{");
                                    sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                    sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                    sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                    sb.Append($"\"age\":{MiniJson.Num(age)},");
                                    sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                    sb.Append($"\"club\":{MiniJson.Esc(finalClubName ?? "")},");
                                    sb.Append($"\"clubUid\":{MiniJson.Num(finalClubUid)},");
                                    sb.Append($"\"nationality\":{MiniJson.Esc(nat)},");
                                    sb.Append($"\"valueRange\":{MiniJson.Esc(valRange)},");
                                    sb.Append($"\"estimatedValueMax\":{MiniJson.Num(estValMax)},");
                                    sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                    sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                    sb.Append($"\"headroom\":{MiniJson.Num(headroom)},");
                                    sb.Append($"\"professionalism\":{MiniJson.Num(prof)},");
                                    sb.Append($"\"ambition\":{MiniJson.Num(amb)},");
                                    sb.Append($"\"consistency\":{MiniJson.Num(cons)},");
                                    sb.Append($"\"importantMatches\":{MiniJson.Num(imp)},");
                                    sb.Append($"\"injuryProneness\":{MiniJson.Num(inj)},");
                                    sb.Append($"\"source\":{MiniJson.Esc(cand.Source)},");
                                    sb.Append($"\"sourceLabel\":{MiniJson.Esc(cand.SourceLabel)},");
                                    sb.Append($"\"isTransferTarget\":{(isTarget ? "true" : "false")}");
                                    sb.Append("}");

                                    cards[idx] = new TransferIntelPlayerCard
                                    {
                                        Uid = uid,
                                        Ca = ca,
                                        Pa = pa,
                                        Name = name,
                                        Json = sb.ToString()
                                    };
                                    finishSlot();
                                };

                                if (pClubRef != null && string.IsNullOrEmpty(pClubName))
                                {
                                    TransferIntelResolveClubLabel(pClubRef, clubRef, clubNameCache, (resolvedClubName, resolvedClubUid) =>
                                    {
                                        emitCard(resolvedClubName, resolvedClubUid);
                                    });
                                }
                                else
                                {
                                    emitCard(pClubName, 0);
                                }
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("TransferIntelEnrichCandidates person error: " + ex.Message);
                                finishSlot();
                            }
                        });
                    };

                    if (ExtractCategoryDbIndex(cand.Ref, EntityCategory.Person) >= 0)
                    {
                        enrichPersonRef(cand.Ref);
                        return;
                    }

                    // Wrapper reference (e.g. TddAgentOfferedPlayersReference / PitchOpportunity / DoF target wrapper)
                    BindObjPropsWithContext(cand.Ref, unwrapProps, 300, false, _cachedMgrRef, _cachedTeamRef, clubRef, (wVals, wScope) =>
                    {
                        try
                        {
                            var unwrapped = AsLiveRef(wVals.GetValueOrDefault("Person"))
                                ?? AsLiveRef(wVals.GetValueOrDefault("Player"));
                            if (unwrapped != null)
                            {
                                enrichPersonRef(unwrapped);
                                return;
                            }

                            long directUid = TvToLong(wVals.GetValueOrDefault("UniqueId")) ?? 0;
                            string directName = TransferIntelCleanStr(TvToStrOrDyn(wVals.GetValueOrDefault("Name")));
                            if (directUid > 0 || !string.IsNullOrEmpty(directName))
                            {
                                enrichPersonRef(cand.Ref);
                                return;
                            }
                        }
                        catch { }
                        finishSlot();
                    });
                },
                () =>
                {
                    var dedup = new List<TransferIntelPlayerCard>();
                    var seenUids = new HashSet<long>();
                    for (int i = 0; i < cards.Length; i++)
                    {
                        var c = cards[i];
                        if (c == null) continue;
                        if (c.Uid > 0 && !seenUids.Add(c.Uid)) continue;
                        dedup.Add(c);
                    }
                    onComplete(dedup, Volatile.Read(ref ramHits) > 0);
                });
        }

        // ==================== Section 2: Selected Person Agent Intel ====================
        private void TransferIntelReadAgentIntel(
            string personRefKey,
            InteropReference clubRef,
            TransferIntelClubNameCache clubNameCache,
            Action<string, bool> onComplete)
        {
            int completedFlag = 0;
            Action<string, bool> completeOnce = (json, ramUsed) =>
            {
                if (Interlocked.Exchange(ref completedFlag, 1) == 0)
                    onComplete(json, ramUsed);
            };

            ResolveEntity("ref", personRefKey, (personRef, rErr) =>
            {
                if (personRef == null)
                {
                    completeOnce("null", false);
                    return;
                }

                var props = new List<string>(TransferIntelHelper.SelectedPersonAgentProps);
                BindObjPropsWithContext(personRef, props, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pVals, pScope) =>
                {
                    try
                    {
                        long uid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;
                        string personName = FirstNonEmptyText(
                            TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("Name"))),
                            TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("FullName"))));
                        long age = TvToLongOrDyn(pVals.GetValueOrDefault("Age")) ?? 0;
                        string pos = FirstNonEmptyText(
                            TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("PositionCombinedString"))),
                            TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("NaturalPositionShortString"))));

                        int dbIdx = ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                        int ca = (int)(TvToLongOrDyn(pVals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0);
                        int pa = (int)(TvToLongOrDyn(pVals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0);
                        bool usedRam = false;

                        if (_ramEngine != null && _ramEngine.IsReady && uid > 0)
                        {
                            int ramIdx = dbIdx;
                            if (ramIdx < 0)
                                _ramEngine.TryFindPersonDbIdxByUid(uid, out ramIdx);
                            if (ramIdx >= 0 && _ramEngine.TryReadPlayerDynamicsRam(ramIdx, uid, out var ramDyn) && ramDyn != null)
                            {
                                if (ramDyn.Ca > 0) ca = ramDyn.Ca;
                                if (ramDyn.Pa > 0) pa = ramDyn.Pa;
                                if (dbIdx < 0) dbIdx = ramIdx;
                                usedRam = true;
                            }
                        }

                        string resolvedPersonKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, personRefKey);
                        CacheEntity(resolvedPersonKey, personRef);

                        var tvrTv = pVals.GetValueOrDefault("TransferValueRange");
                        string valueRange = TransferIntelCleanStr(TvToTransferValueRange(tvrTv));
                        long estimatedValueMax = TvToTransferValueMax(tvrTv, valueRange);

                        string transferConfidence = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("TransferConfidence")));
                        string transferStatusDetails = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("TransferStatusDetails")));
                        long activeOffersCount = TvToLongOrDyn(pVals.GetValueOrDefault("ActiveTransferOffersCount")) ?? 0;
                        bool isTransferTarget = TvToBool(pVals.GetValueOrDefault("PersonIsTransferTarget"));
                        bool canMakeOffer = TvToBool(pVals.GetValueOrDefault("CanHumanMakeTransferOffer"));
                        bool canChangeOffer = TvToBool(pVals.GetValueOrDefault("CanHumanChangeTransferOffer"));
                        string agentSaleBio = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("PlayerAgentSaleBio")));
                        string agentOfferToClubsInfo = TransferIntelCleanStr(TvToStrOrDyn(pVals.GetValueOrDefault("AgentOfferToClubsInfo")));

                        var clubTv = pVals.GetValueOrDefault("Club");
                        if (clubTv == null || clubTv.IsNull)
                            clubTv = pVals.GetValueOrDefault("CurrentClub");
                        string pClubName = TransferIntelCleanStr(TvToStrOrDyn(clubTv));
                        long pClubUid = 0;
                        var pClubRef = AsLiveRef(clubTv);

                        var agentRef = AsLiveRef(pVals.GetValueOrDefault("Agent"));
                        var demandsRef = AsLiveRef(pVals.GetValueOrDefault("PlayerAgentDemands"));
                        var intermediaryRef = AsLiveRef(pVals.GetValueOrDefault("IntermediaryOfferDataSet"));

                        string agentJson = "null";
                        string demandsJson = "null";
                        string intermediaryJson = "null";

                        int subRem = 1;
                        Action finishSub = () =>
                        {
                            if (Interlocked.Decrement(ref subRem) != 0)
                                return;

                            var sb = new StringBuilder(1024);
                            sb.Append("{");
                            sb.Append($"\"personRefKey\":{MiniJson.Esc(resolvedPersonKey)},");
                            sb.Append($"\"personUid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"personName\":{MiniJson.Esc(personName)},");
                            sb.Append($"\"age\":{MiniJson.Num(age)},");
                            sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                            sb.Append($"\"club\":{MiniJson.Esc(pClubName)},");
                            sb.Append($"\"clubUid\":{MiniJson.Num(pClubUid)},");
                            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                            sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                            sb.Append($"\"valueRange\":{MiniJson.Esc(valueRange)},");
                            sb.Append($"\"estimatedValueMax\":{MiniJson.Num(estimatedValueMax)},");
                            sb.Append($"\"transferConfidence\":{MiniJson.Esc(transferConfidence)},");
                            sb.Append($"\"transferStatusDetails\":{MiniJson.Esc(transferStatusDetails)},");
                            sb.Append($"\"activeTransferOffersCount\":{MiniJson.Num(activeOffersCount)},");
                            sb.Append($"\"isTransferTarget\":{(isTransferTarget ? "true" : "false")},");
                            sb.Append($"\"canMakeTransferOffer\":{(canMakeOffer ? "true" : "false")},");
                            sb.Append($"\"canChangeTransferOffer\":{(canChangeOffer ? "true" : "false")},");
                            sb.Append($"\"agentSaleBio\":{MiniJson.Esc(agentSaleBio)},");
                            sb.Append($"\"agentOfferToClubsInfo\":{MiniJson.Esc(agentOfferToClubsInfo)},");
                            sb.Append($"\"agent\":{agentJson},");
                            sb.Append($"\"demands\":{demandsJson},");
                            sb.Append($"\"intermediary\":{intermediaryJson}");
                            sb.Append("}");
                            completeOnce(sb.ToString(), usedRam);
                        };

                        if (pClubRef != null && string.IsNullOrEmpty(pClubName))
                        {
                            Interlocked.Increment(ref subRem);
                            TransferIntelResolveClubLabel(pClubRef, clubRef, clubNameCache, (cName, cUid) =>
                            {
                                if (!string.IsNullOrEmpty(cName)) pClubName = cName;
                                pClubUid = cUid;
                                finishSub();
                            });
                        }

                        Action<InteropReference, Action> readAgentProfile = (aRef, onAgentDone) =>
                        {
                            if (aRef == null)
                            {
                                onAgentDone();
                                return;
                            }
                            var aProps = new List<string>(TransferIntelHelper.AgentProfileProps);
                            BindObjPropsWithContext(aRef, aProps, 400, false, _cachedMgrRef, _cachedTeamRef, clubRef, (aVals, aScope) =>
                            {
                                try
                                {
                                    long aUid = TvToLong(aVals.GetValueOrDefault("UniqueId")) ?? 0;
                                    string aName = FirstNonEmptyText(
                                        TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("Name"))),
                                        TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("FullName"))));
                                    int aDbIdx = ExtractCategoryDbIndex(aRef, EntityCategory.Person);
                                    string aRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, aUid, aDbIdx, "agent");
                                    CacheEntity(aRefKey, aRef);

                                    double feePct = TvToDouble(aVals.GetValueOrDefault("AgentFeePercentage")) ?? 0.0;
                                    long ability = TvToLongOrDyn(aVals.GetValueOrDefault("AgentAbility")) ?? 0;
                                    string scope = TransferIntelHelper.FormatAgentScope(TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("AgentScope"))));
                                    string area = TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("AgentAreaCoveredByScope")));
                                    string avgResp = TransferIntelHelper.SanitizeAgentResponseTime(TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("AgentAverageResponseTime"))));
                                    string country = TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("AgentBasedCountry")));
                                    long clientCount = TvToLongOrDyn(aVals.GetValueOrDefault("AgentClientCount")) ?? 0;
                                    string desc = TransferIntelCleanStr(TvToStrOrDyn(aVals.GetValueOrDefault("AgentDescription")));

                                    if (!string.IsNullOrEmpty(aName) || aUid > 0 || feePct > 0 || ability > 0)
                                    {
                                        var asb = new StringBuilder(384);
                                        asb.Append("{");
                                        asb.Append($"\"refKey\":{MiniJson.Esc(aRefKey)},");
                                        asb.Append($"\"uid\":{MiniJson.Num(aUid)},");
                                        asb.Append($"\"name\":{MiniJson.Esc(aName)},");
                                        asb.Append($"\"feePercentage\":{MiniJson.Num(feePct)},");
                                        asb.Append($"\"ability\":{MiniJson.Num(ability)},");
                                        asb.Append($"\"scope\":{MiniJson.Esc(scope)},");
                                        asb.Append($"\"areaCovered\":{MiniJson.Esc(area)},");
                                        asb.Append($"\"averageResponseTime\":{MiniJson.Esc(avgResp)},");
                                        asb.Append($"\"basedCountry\":{MiniJson.Esc(country)},");
                                        asb.Append($"\"clientCount\":{MiniJson.Num(clientCount)},");
                                        asb.Append($"\"description\":{MiniJson.Esc(desc)}");
                                        asb.Append("}");
                                        agentJson = asb.ToString();
                                    }
                                }
                                catch { }
                                onAgentDone();
                            });
                        };

                        if (agentRef != null)
                        {
                            Interlocked.Increment(ref subRem);
                            readAgentProfile(agentRef, finishSub);
                        }

                        if (demandsRef != null)
                        {
                            Interlocked.Increment(ref subRem);
                            var dProps = new List<string>(TransferIntelHelper.AgentDemandsProps);
                            BindObjPropsWithContext(demandsRef, dProps, 450, false, _cachedMgrRef, _cachedTeamRef, clubRef, (dVals, dScope) =>
                            {
                                try
                                {
                                    string interest = TransferIntelCleanStr(TvToStrOrDyn(dVals.GetValueOrDefault("AgentPlayerDemandsInterestLevelString")));
                                    bool isRenewal = TvToBool(dVals.GetValueOrDefault("AgentPlayerDemandsIsContractRenewal"));
                                    string dateStr = TransferIntelFormatDate(dVals.GetValueOrDefault("Date"));
                                    var items = TransferIntelExtractDemandStrings(dVals.GetValueOrDefault("AgentPlayerDemandsStrings"));

                                    var dsb = new StringBuilder(384);
                                    dsb.Append("{");
                                    dsb.Append($"\"interestLevel\":{MiniJson.Esc(interest)},");
                                    dsb.Append($"\"isContractRenewal\":{(isRenewal ? "true" : "false")},");
                                    dsb.Append($"\"date\":{MiniJson.Esc(dateStr)},");
                                    dsb.Append("\"items\":[");
                                    for (int i = 0; i < items.Count; i++)
                                    {
                                        if (i > 0) dsb.Append(',');
                                        dsb.Append(MiniJson.Esc(items[i]));
                                    }
                                    dsb.Append("]}");
                                    demandsJson = dsb.ToString();

                                    // Fallback Agent ref from PlayerAgentDemands if Person.Agent was null
                                    if (agentRef == null)
                                    {
                                        var fallbackAgent = AsLiveRef(dVals.GetValueOrDefault("Agent"));
                                        if (fallbackAgent != null)
                                        {
                                            readAgentProfile(fallbackAgent, finishSub);
                                            return;
                                        }
                                    }
                                }
                                catch { }
                                finishSub();
                            });
                        }

                        if (intermediaryRef != null)
                        {
                            Interlocked.Increment(ref subRem);
                            var imProps = new List<string>(TransferIntelHelper.IntermediaryProps);
                            BindObjPropsWithContext(intermediaryRef, imProps, 350, false, _cachedMgrRef, _cachedTeamRef, clubRef, (imVals, imScope) =>
                            {
                                try
                                {
                                    long minVal = TvToMoneyLong(imVals.GetValueOrDefault("IntermediaryOffersMinValue"));
                                    long maxVal = TvToMoneyLong(imVals.GetValueOrDefault("IntermediaryOffersMaxValue"));
                                    string minMaxStr = TransferIntelCleanStr(TvToStrOrDyn(imVals.GetValueOrDefault("IntermediaryOffersMinMaxString")));
                                    string expectedDate = TransferIntelFormatDate(imVals.GetValueOrDefault("IntermediaryOffersDateOffersWillBeReceived"));
                                    string offerType = TransferIntelCleanStr(TvToStrOrDyn(imVals.GetValueOrDefault("TransferOfferType")));

                                    if (minVal > 0 || maxVal > 0 || !string.IsNullOrEmpty(minMaxStr) || !string.IsNullOrEmpty(expectedDate))
                                    {
                                        var isb = new StringBuilder(256);
                                        isb.Append("{");
                                        isb.Append($"\"minValue\":{MiniJson.Num(minVal)},");
                                        isb.Append($"\"maxValue\":{MiniJson.Num(maxVal)},");
                                        isb.Append($"\"minMaxString\":{MiniJson.Esc(minMaxStr)},");
                                        isb.Append($"\"expectedDate\":{MiniJson.Esc(expectedDate)},");
                                        isb.Append($"\"offerType\":{MiniJson.Esc(offerType)}");
                                        isb.Append("}");
                                        intermediaryJson = isb.ToString();
                                    }
                                }
                                catch { }
                                finishSub();
                            });
                        }

                        finishSub();
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("TransferIntelReadAgentIntel error: " + ex.Message);
                        completeOnce("null", false);
                    }
                });
            });
        }

        // ==================== Domain-prefixed Private Helpers ====================
        private void TransferIntelResolveClubLabel(
            InteropReference targetClubRef,
            InteropReference contextClubRef,
            TransferIntelClubNameCache cache,
            Action<string, long> onResolved)
        {
            if (targetClubRef == null)
            {
                onResolved("", 0);
                return;
            }

            string cacheKey = SafePersistentId(targetClubRef);
            if (cache != null && cache.TryGet(cacheKey, out string cachedName, out long cachedUid))
            {
                onResolved(cachedName, cachedUid);
                return;
            }

            int clubDbIdx = ExtractCategoryDbIndex(targetClubRef, EntityCategory.Club);
            if (_ramEngine != null && _ramEngine.IsReady && clubDbIdx >= 0
                && _ramEngine.TryReadClubNameAndUidRam(clubDbIdx, out long ramUid, out string ramName))
            {
                if (cache != null && !string.IsNullOrEmpty(ramName))
                    cache.Put(cacheKey, ramName, ramUid);
                onResolved(ramName, ramUid);
                return;
            }

            var props = new List<string> { "Name", "UniqueId" };
            BindObjPropsWithContext(targetClubRef, props, 280, false, _cachedMgrRef, _cachedTeamRef, contextClubRef, (vals, scope) =>
            {
                string cName = "";
                long cUid = 0;
                try
                {
                    cName = TransferIntelCleanStr(TvToStrOrDyn(vals.GetValueOrDefault("Name")));
                    cUid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                    if (cache != null && !string.IsNullOrEmpty(cName))
                        cache.Put(cacheKey, cName, cUid);
                }
                catch { }
                onResolved(cName, cUid);
            });
        }

        private InteropReference TransferIntelExtractCandidateRef(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = AsLiveRef(tv);
            if (direct != null) return direct;

            try
            {
                var dyn = tv.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    var fromPerson = AsLiveRef(ReadDynamicProp(dyn, "Person", Cc("pers")));
                    if (fromPerson != null) return fromPerson;
                    var fromPlayer = AsLiveRef(ReadDynamicProp(dyn, "Player", Cc("plyr")));
                    if (fromPlayer != null) return fromPlayer;
                }
            }
            catch { }

            return null;
        }

        private List<string> TransferIntelExtractDemandStrings(TypedValue tv)
        {
            var items = new List<string>();
            if (tv == null || tv.IsNull) return items;

            var list = TryGetTypedList(tv);
            if (list != null)
            {
                for (int i = 0; i < list.Count && items.Count < 30; i++)
                {
                    var el = list[i];
                    if (el == null || el.IsNull) continue;
                    string text = TransferIntelCleanStr(TvToStrOrDyn(el));
                    if (string.IsNullOrEmpty(text))
                    {
                        try
                        {
                            var dyn = el.Get()?.TryCast<DynamicReference>();
                            if (dyn != null)
                            {
                                text = FirstNonEmptyText(
                                    TransferIntelCleanStr(TvToStr(ReadDynamicProp(dyn, "Text", Cc("text")))),
                                    TransferIntelCleanStr(TvToStr(ReadDynamicProp(dyn, "Description", Cc("desc")))),
                                    TransferIntelCleanStr(TvToStr(ReadDynamicProp(dyn, "Name", Cc("name")))),
                                    TransferIntelCleanStr(TvToStr(ReadDynamicProp(dyn, "DisplayValue"))));
                            }
                        }
                        catch { }
                    }
                    if (!string.IsNullOrEmpty(text) && !items.Contains(text))
                        items.Add(text);
                }
                return items;
            }

            string single = TransferIntelCleanStr(TvToStrOrDyn(tv));
            if (!string.IsNullOrEmpty(single))
                items.Add(single);

            return items;
        }

        private static string TransferIntelCleanStr(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string clean = MiniJson.CleanRichText(DynamicValueHelper.SanitizeText(raw));
            if (string.IsNullOrWhiteSpace(clean) || DynamicValueHelper.IsRawTypeNameDump(clean))
                return "";
            return clean;
        }

        private static string TransferIntelFormatDate(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            string raw = FormatDateOrStr(tv);
            if (TransferIntelHelper.IsSentinelDate(raw))
                return "";
            if (GameDateFormatHelper.TryNormalizeDateString(raw, out string clean))
                return TransferIntelHelper.IsSentinelDate(clean) ? "" : clean;
            string cleaned = TransferIntelCleanStr(raw);
            return TransferIntelHelper.IsSentinelDate(cleaned) ? "" : cleaned;
        }

        private static string TransferIntelFormatClausesSummaryJson(
            long allCount,
            long inCount,
            long inSellableCount,
            long inSellableTotalValue,
            long outCount,
            long outBuyableCount,
            long outBuyableTotalValue,
            int loadedInCount,
            int loadedOutCount)
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"allCount\":{MiniJson.Num(allCount)},");
            sb.Append($"\"inCount\":{MiniJson.Num(inCount)},");
            sb.Append($"\"inSellableCount\":{MiniJson.Num(inSellableCount)},");
            sb.Append($"\"inSellableTotalValue\":{MiniJson.Num(inSellableTotalValue)},");
            sb.Append($"\"outCount\":{MiniJson.Num(outCount)},");
            sb.Append($"\"outBuyableCount\":{MiniJson.Num(outBuyableCount)},");
            sb.Append($"\"outBuyableTotalValue\":{MiniJson.Num(outBuyableTotalValue)},");
            sb.Append($"\"loadedInCount\":{MiniJson.Num(loadedInCount)},");
            sb.Append($"\"loadedOutCount\":{MiniJson.Num(loadedOutCount)}");
            sb.Append("}");
            return sb.ToString();
        }

        private static string TransferIntelEmptyClausesSummaryJson()
        {
            return TransferIntelFormatClausesSummaryJson(0, 0, 0, 0, 0, 0, 0, 0, 0);
        }

        private static string TransferIntelBuildErrorJson(string error)
        {
            var sb = new StringBuilder(384);
            sb.Append("{\"ok\":false,");
            sb.Append($"\"error\":{MiniJson.Esc(error ?? "Transfer intel unavailable")},");
            sb.Append($"\"clausesSummary\":{TransferIntelEmptyClausesSummaryJson()},");
            sb.Append("\"clausesIn\":[],\"clausesOut\":[],");
            sb.Append("\"transferRoom\":{\"opportunitiesCount\":0,\"advertsCount\":0,\"activitiesCount\":0,\"deadlineDayCountdown\":\"\",\"offeredPlayers\":[],\"dofTargets\":[]},");
            sb.Append("\"agentIntel\":null}");
            return sb.ToString();
        }
    }
}
