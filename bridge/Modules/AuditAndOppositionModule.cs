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
    internal static class ActiveBanHelper
    {
        public struct ActiveBanEntry
        {
            public bool IsActive;
            public long Duration;
            public long ExplicitRemaining;
            public string DurationText;
            public string ScopeKey;
        }

        /// <summary>
        /// Parses remaining ban matches for an ACTIVE ban entry.
        /// Recognizes parenthesized remaining counts such as "2 trận (còn 1)", "2 matches (1 remaining)", "3 games (2 left)".
        /// Falls back to explicit remaining -> duration -> leading number in durationText -> 1 (minimum for an active ban).
        /// </summary>
        public static long ParseRemainingMatches(long explicitRemaining, long fallbackDuration, string durationText)
        {
            if (explicitRemaining > 0) return explicitRemaining;

            string s = DynamicValueHelper.SanitizeText(durationText);
            if (!string.IsNullOrWhiteSpace(s))
            {
                int openParen = s.IndexOf('(');
                int closeParen = openParen >= 0 ? s.IndexOf(')', openParen + 1) : -1;
                if (openParen >= 0 && closeParen > openParen + 1)
                {
                    string inner = s.Substring(openParen + 1, closeParen - openParen - 1).Trim();
                    string lowerInner = inner.ToLowerInvariant();
                    if (lowerInner.Contains("còn") || lowerInner.Contains("remain") || lowerInner.Contains("left"))
                    {
                        long innerNum = ExtractFirstPositiveInt(inner);
                        if (innerNum > 0) return innerNum;
                    }
                }
            }

            if (fallbackDuration > 0) return fallbackDuration;

            if (!string.IsNullOrWhiteSpace(s))
            {
                long firstNum = ExtractFirstPositiveInt(s);
                if (firstNum > 0) return firstNum;
            }

            return 1;
        }

        private static long ExtractFirstPositiveInt(string text)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            long val = 0;
            bool inNum = false;
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (c >= '0' && c <= '9')
                {
                    inNum = true;
                    val = val * 10 + (c - '0');
                    if (val > 999) return 999;
                }
                else if (inNum)
                {
                    break;
                }
            }
            return val;
        }

        /// <summary>
        /// Computes total active remaining suspension matches across all competition ban entries.
        /// Entries with IsActive == false (e.g. yellow-card progress or historical season bans) are strictly ignored.
        /// Duplicate entries for the same competition scope take the maximum remaining matches.
        /// </summary>
        public static long ComputeActiveBanMatches(IEnumerable<ActiveBanEntry> entries)
        {
            if (entries == null) return 0;

            var byScope = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            long unscopedTotal = 0;

            foreach (var entry in entries)
            {
                if (!entry.IsActive) continue;
                long remaining = ParseRemainingMatches(entry.ExplicitRemaining, entry.Duration, entry.DurationText);
                if (remaining <= 0) remaining = 1;

                string scope = (entry.ScopeKey ?? "").Trim();
                if (scope.Length == 0)
                {
                    unscopedTotal += remaining;
                }
                else if (!byScope.TryGetValue(scope, out long prev) || remaining > prev)
                {
                    byScope[scope] = remaining;
                }
            }

            long total = unscopedTotal;
            foreach (var kv in byScope) total += kv.Value;
            return total;
        }
    }

    internal static class ClubAuditHelper
    {
        public const int MaxAuditPlayers = 45;

        public static readonly string[] AuditPlayerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "Condition", "Sharpness", "Fatigue",
            "Morale", "MoraleString",
            "IsInjured", "CurrentInjury", "BansOverview", "BanOverviewDefault", "InjuryProneness",
            "ContextContractWeeklyWage", "TransferValueRange", "FullContract",
            "HierarchyOverallHappinessLevel", "HappinessNegativesCount", "IsUnhappy"
        };

        public static readonly string[] AuditContractProps = new[]
        {
            "EndDate", "EndDateShortText",
            "MinimumFeeReleaseClauseValue",
            "WillLeaveAtEndOfContract",
            "IsContractExpiringSoon"
        };

        public static int ClampPlayerCount(int rawCount)
        {
            if (rawCount <= 0) return 0;
            return rawCount > MaxAuditPlayers ? MaxAuditPlayers : rawCount;
        }

        public static long ParseMoneyValue(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = DynamicValueHelper.SanitizeText(raw);
            if (string.IsNullOrEmpty(s)) return 0;

            string trimmed = s.Trim();
            if (trimmed == "-" || trimmed == "--" || trimmed.Equals("none", StringComparison.OrdinalIgnoreCase)
                || trimmed.Equals("n/a", StringComparison.OrdinalIgnoreCase)
                || trimmed.IndexOf("not for sale", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return 0;
            }

            double multiplier = 1.0;
            string work = trimmed.Replace("\u00A0", " ").Trim();

            int slashIdx = work.IndexOf('/');
            if (slashIdx > 0) work = work.Substring(0, slashIdx).Trim();

            int numStart = -1;
            int numEnd = -1;
            bool isNeg = false;
            for (int i = 0; i < work.Length; i++)
            {
                char c = work[i];
                if (c >= '0' && c <= '9')
                {
                    if (numStart < 0)
                    {
                        numStart = i;
                        if (i > 0 && work[i - 1] == '-') isNeg = true;
                    }
                    numEnd = i;
                }
                else if (numStart >= 0 && (c == '.' || c == ','))
                {
                    if (i + 1 < work.Length && work[i + 1] >= '0' && work[i + 1] <= '9')
                        numEnd = i;
                    else
                        break;
                }
                else if (numStart >= 0)
                {
                    break;
                }
            }

            if (numStart < 0 || numEnd < numStart || isNeg) return 0;

            string numPart = work.Substring(numStart, numEnd - numStart + 1);
            int afterIdx = numEnd + 1;
            while (afterIdx < work.Length && work[afterIdx] == ' ') afterIdx++;
            if (afterIdx < work.Length)
            {
                char suf = char.ToUpperInvariant(work[afterIdx]);
                if (suf == 'B') multiplier = 1_000_000_000.0;
                else if (suf == 'M') multiplier = 1_000_000.0;
                else if (suf == 'K') multiplier = 1_000.0;
            }

            int lastComma = numPart.LastIndexOf(',');
            int lastDot = numPart.LastIndexOf('.');
            if (lastComma >= 0 && lastDot >= 0)
            {
                if (lastComma > lastDot)
                    numPart = numPart.Replace(".", "").Replace(',', '.');
                else
                    numPart = numPart.Replace(",", "");
            }
            else if (lastComma >= 0)
            {
                int digitsAfter = numPart.Length - lastComma - 1;
                int commaCount = 0;
                for (int i = 0; i < numPart.Length; i++) if (numPart[i] == ',') commaCount++;
                if (commaCount == 1 && digitsAfter <= 2 && multiplier > 1.0)
                    numPart = numPart.Replace(',', '.');
                else
                    numPart = numPart.Replace(",", "");
            }
            else if (lastDot >= 0)
            {
                int digitsAfter = numPart.Length - lastDot - 1;
                int dotCount = 0;
                for (int i = 0; i < numPart.Length; i++) if (numPart[i] == '.') dotCount++;
                if (dotCount > 1 || (dotCount == 1 && digitsAfter == 3 && multiplier == 1.0))
                    numPart = numPart.Replace(".", "");
            }

            if (!double.TryParse(numPart, NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed)
                || double.IsNaN(parsed) || double.IsInfinity(parsed) || parsed <= 0.0)
            {
                return 0;
            }

            double scaled = parsed * multiplier;
            if (scaled >= (double)long.MaxValue) return long.MaxValue;
            return (long)Math.Round(scaled);
        }

        public static long ParseTransferValueMax(string rangeText)
        {
            if (string.IsNullOrWhiteSpace(rangeText)) return 0;
            string s = DynamicValueHelper.SanitizeText(rangeText);
            if (string.IsNullOrEmpty(s)) return 0;
            if (s.IndexOf("not for sale", StringComparison.OrdinalIgnoreCase) >= 0) return 0;

            string[] parts = s.Split(new[] { '-', '\u2013', '\u2014' }, StringSplitOptions.RemoveEmptyEntries);
            long maxVal = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                long v = ParseMoneyValue(parts[i]);
                if (v > maxVal) maxVal = v;
            }
            return maxVal;
        }

        public static int ComputeContractMonthsLeft(string contractExpiryRaw, string gameDateRaw, bool isExpiringSoonFallback = false)
        {
            if (!string.IsNullOrWhiteSpace(contractExpiryRaw)
                && !string.IsNullOrWhiteSpace(gameDateRaw)
                && GameDateFormatHelper.TryParseToIsoDate(contractExpiryRaw, out string endIso)
                && GameDateFormatHelper.TryParseToIsoDate(gameDateRaw, out string gameIso)
                && DateWriteHelper.TryParseIsoDate(endIso, out int ey, out int em, out int ed, out _)
                && DateWriteHelper.TryParseIsoDate(gameIso, out int gy, out int gm, out int gd, out _))
            {
                int months = (ey - gy) * 12 + (em - gm);
                if (ed < gd) months--;
                return months < 0 ? 0 : months;
            }

            return isExpiringSoonFallback ? 6 : -1;
        }

        /// <summary>
        /// Morale below this (on FM27's 0-20 scale, 13 = "Tốt") plus a negative happiness factor counts as unhappy.
        /// Nearly every player has at least one minor negative factor, so a negative alone is not unhappiness:
        /// FM27 itself disables "Remove all unhappiness" for those players.
        /// </summary>
        public const long NegativesUnhappyMoraleCeiling = 9;

        public static bool ComputeIsUnhappy(long? hierarchyHappinessLevel, long happinessNegativesCount, long morale)
        {
            if (hierarchyHappinessLevel.HasValue && hierarchyHappinessLevel.Value < 0) return true;
            if (morale > 0 && morale <= 5) return true;
            if (happinessNegativesCount > 0 && morale > 0 && morale <= NegativesUnhappyMoraleCeiling) return true;
            return false;
        }
    }

    internal static class OppositionHelper
    {
        public const int MaxOppositionPlayers = 35;

        public static readonly string[] OppositionClubProps = new[]
        {
            "UniqueId", "Name", "Reputation", "MainTeam", "Teams"
        };

        public static readonly string[] OppositionTeamProps = new[]
        {
            "Players", "Manager"
        };

        public static readonly string[] OppositionManagerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "NonPlayerCurrentAbility"
        };

        public static readonly string[] OppositionPlayerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "Condition", "Sharpness", "Fatigue",
            "Morale", "MoraleString",
            "IsInjured", "CurrentInjury", "BansOverview", "BanOverviewDefault",
            "AttributeComposure", "AttributeBravery", "AttributeConcentration", "AttributeAnticipation",
            "AttributePace", "AttributeAcceleration", "AttributeFinishing",
            "ImportantMatches", "Consistency", "Dirtiness", "InjuryProneness"
        };

        // [v7.3.3] 12 Native metadata props (uses active BansOverview/BanOverviewDefault instead of historical SuspensionsCount)
        public static readonly string[] OppositionPlayerLiteMetaProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "MoraleString", "IsInjured", "CurrentInjury", "BansOverview", "BanOverviewDefault"
        };

        public static int ClampAttr(long? raw)
        {
            if (!raw.HasValue) return 0;
            long v = raw.Value;
            if (v < 0) return 0;
            if (v > 20) return 20;
            return (int)v;
        }

        public static int ClampPlayerCount(int rawCount)
        {
            if (rawCount <= 0) return 0;
            return rawCount > MaxOppositionPlayers ? MaxOppositionPlayers : rawCount;
        }

        public static bool IsWeakLink(
            int composure,
            int bravery,
            int concentration,
            int importantMatches,
            int consistency,
            int dirtiness,
            long condition,
            long morale)
        {
            if (condition > 0 && condition < 7500) return true;
            if (morale > 0 && morale <= 6) return true;
            if (dirtiness >= 15) return true;
            if (importantMatches > 0 && importantMatches <= 8) return true;
            if (composure > 0 && bravery > 0 && composure <= 9 && bravery <= 9) return true;
            if (concentration > 0 && consistency > 0 && concentration <= 9 && consistency <= 9) return true;
            return false;
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== /api/club/audit (v5.0 Save Health & Squad Audit) ====================
        private void HandleClubAudit(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"clubName\":\"\",\"gameDate\":\"\",\"count\":0,\"players\":[]}}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                EnsureGameDateIsoThen(gameDate =>
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);

                        bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                        var clubProps = new List<string> { "Name", "UniqueId", "MainTeam", "Teams" };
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
                                    onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                    return;
                                }

                                ResolveTeamPlayersListThen(teamRef, clubRef, list =>
                                {
                                    try
                                    {
                                        int rawCount = list != null ? list.Count : 0;
                                        int count = ClubAuditHelper.ClampPlayerCount(rawCount);
                                        if (count == 0)
                                        {
                                            onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                            return;
                                        }

                                        var items = new string[count];
                                        var pProps = new List<string>(ClubAuditHelper.AuditPlayerProps);
                                        var cProps = new List<string>(ClubAuditHelper.AuditContractProps);

                                        BoundedAsyncWindow.Run(
                                            count,
                                            BoundedAsyncWindow.DefaultBindWindow,
                                            (idx, finishAuditIfDone) =>
                                            {
                                                InteropReference pref = null;
                                                try { pref = list[idx]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                if (pref == null)
                                                {
                                                    finishAuditIfDone();
                                                    return;
                                                }
                                                CaptureSaveGuid(pref);

                                                BindObjPropsWithContext(pref, pProps, 750, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
                                            {
                                                try
                                                {
                                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                    int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"audit_{MiniJson.Num(idx)}");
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
                                                    long morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;
                                                    string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                                                    if (string.IsNullOrEmpty(moraleText)) moraleText = TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                                                    bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                                                    long suspensions = ExtractActiveSuspensionCount(vals);
                                                    int injuryProneness = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")));
                                                    long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

                                                    var tvrTv = vals.GetValueOrDefault("TransferValueRange");
                                                    string valueText = TvToTransferValueRange(tvrTv);
                                                    long marketValue = TvToTransferValueMax(tvrTv, valueText);

                                                    long? hierHappiness = TvToLongOrDyn(vals.GetValueOrDefault("HierarchyOverallHappinessLevel"));
                                                    long negCount = TvToLongOrDyn(vals.GetValueOrDefault("HappinessNegativesCount")) ?? 0;
                                                    bool unhappy = TvToBool(vals.GetValueOrDefault("IsUnhappy"))
                                                        || ClubAuditHelper.ComputeIsUnhappy(hierHappiness, negCount, morale);

                                                    var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                                                    InteropReference injuryRef = null;
                                                    string syncInjuryText = isInjured
                                                        ? ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out injuryRef)
                                                        : "";

                                                    Action<string, int, long, bool, string> emitAuditPlayer = (contractExpiry, contractMonthsLeft, releaseClause, willLeave, injuryText) =>
                                                    {
                                                        var sb = new StringBuilder(512);
                                                        sb.Append("{");
                                                        sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                                        sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                        sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                        sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                        sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                        sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                                        sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                        sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                        sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                                        sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                                        sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                                        sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                                                        sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                                                        sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                                                        sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                                                        sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                                                        sb.Append($"\"injuryProneness\":{MiniJson.Num(injuryProneness)},");
                                                        sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                                                        sb.Append($"\"marketValue\":{MiniJson.Num(marketValue)},");
                                                        sb.Append($"\"valueText\":{MiniJson.Esc(valueText)},");
                                                        sb.Append($"\"releaseClause\":{MiniJson.Num(releaseClause)},");
                                                        sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                                                        sb.Append($"\"contractMonthsLeft\":{MiniJson.Num(contractMonthsLeft)},");
                                                        sb.Append($"\"willLeave\":{(willLeave ? "true" : "false")},");
                                                        sb.Append($"\"happinessNegatives\":{MiniJson.Num(negCount)},");
                                                        sb.Append($"\"unhappy\":{(unhappy ? "true" : "false")}");
                                                        sb.Append("}");
                                                        items[idx] = sb.ToString();
                                                        finishAuditIfDone();
                                                    };

                                                    int subPending = (contractRef != null ? 1 : 0) + (injuryRef != null ? 1 : 0);
                                                    if (subPending == 0)
                                                    {
                                                        emitAuditPlayer("", -1, 0, false, syncInjuryText);
                                                        return;
                                                    }

                                                    string resolvedExpiry = "";
                                                    int resolvedMonthsLeft = -1;
                                                    long resolvedReleaseClause = 0;
                                                    bool resolvedWillLeave = false;
                                                    string resolvedInjText = syncInjuryText;

                                                    Action subDone = () =>
                                                    {
                                                        if (Interlocked.Decrement(ref subPending) == 0)
                                                            emitAuditPlayer(resolvedExpiry, resolvedMonthsLeft, resolvedReleaseClause, resolvedWillLeave, resolvedInjText);
                                                    };

                                                    if (contractRef != null)
                                                    {
                                                        BindObjPropsWithContext(contractRef, cProps, 280, false, _cachedMgrRef, teamRef, clubRef, (cv, ____) =>
                                                        {
                                                            try
                                                            {
                                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                                if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                                                    resolvedExpiry = parsedEndIso;
                                                                else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                                                    resolvedExpiry = parsedShortIso;
                                                                else
                                                                    resolvedExpiry = !string.IsNullOrEmpty(shortText) ? shortText : endRaw;

                                                                bool expSoon = TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                                resolvedMonthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(resolvedExpiry, gameDate, expSoon);
                                                                resolvedReleaseClause = TvToMoneyLong(cv.GetValueOrDefault("MinimumFeeReleaseClauseValue"));
                                                                resolvedWillLeave = TvToBool(cv.GetValueOrDefault("WillLeaveAtEndOfContract"));
                                                            }
                                                            catch { }
                                                            subDone();
                                                        });
                                                    }

                                                    if (injuryRef != null)
                                                    {
                                                        BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, _cachedMgrRef, teamRef, clubRef, (iv, ____) =>
                                                        {
                                                            try { resolvedInjText = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                                            subDone();
                                                        });
                                                    }
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"HandleClubAudit player[{idx}] error: {ex.Message}");
                                                    items[idx] = null;
                                                    finishAuditIfDone();
                                                }
                                            });
                                            },
                                            () =>
                                            {
                                                var valid = items.Where(x => x != null).ToList();
                                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":{MiniJson.Num(valid.Count)},\"players\":[{string.Join(",", valid)}]}}");
                                            });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("HandleClubAudit players error: " + ex);
                                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleClubAudit club error: " + ex);
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                            }
                        });
                    });
                });
            });
        }

        // ==================== /api/opposition (v5.0 Opposition Scout + v6.3.2 RAM Turbo Read) ====================
        private void HandleOpposition(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"players\":[]}}");
                return;
            }

            var sw = Stopwatch.StartNew();
            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (oppClubRef, rErr) =>
                {
                    if (oppClubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"count\":0,\"players\":[]}}");
                        return;
                    }
                    CaptureSaveGuid(oppClubRef);

                    var clubProps = new List<string>(OppositionHelper.OppositionClubProps);
                    BindObjPropsWithContext(oppClubRef, clubProps, 500, false, _cachedMgrRef, _cachedTeamRef, oppClubRef, (cVals, _) =>
                    {
                        try
                        {
                            long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;
                            string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                            long clubRep = TvToLongOrDyn(cVals.GetValueOrDefault("Reputation")) ?? 0;
                            int clubDbIdx = ExtractCategoryDbIndex(oppClubRef, EntityCategory.Club);
                            string resolvedClubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, clubDbIdx, string.IsNullOrWhiteSpace(clubRefKey) ? "club" : clubRefKey.Trim());
                            CacheEntity(resolvedClubRefKey, oppClubRef);
                            if (clubUid > 0) CacheEntity($"c_{MiniJson.Num(clubUid)}", oppClubRef);

                            var oppMainTeam = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            if (oppMainTeam == null)
                            {
                                var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (teams != null && teams.Count > 0)
                                    oppMainTeam = teams[0]?.Get()?.TryCast<InteropReference>();
                            }

                            if (oppMainTeam == null)
                            {
                                string emptyClubJson = $"{{\"refKey\":{MiniJson.Esc(resolvedClubRefKey)},\"uid\":{MiniJson.Num(clubUid)},\"name\":{MiniJson.Esc(clubName)},\"reputation\":{MiniJson.Num(clubRep)},\"managerName\":\"\",\"managerCa\":0}}";
                                onDone($"{{\"ok\":true,\"club\":{emptyClubJson},\"count\":0,\"players\":[]}}");
                                return;
                            }

                            var teamProps = new List<string>(OppositionHelper.OppositionTeamProps);
                            BindObjPropsWithContext(oppMainTeam, teamProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (tVals, __) =>
                            {
                                try
                                {
                                    var mgrRef = tVals.GetValueOrDefault("Manager")?.Get()?.TryCast<InteropReference>();
                                    var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    int count = OppositionHelper.ClampPlayerCount(list != null ? list.Count : 0);

                                    string managerName = "";
                                    long managerCa = 0;
                                    var playerJsons = new string[count];
                                    int ramHits = 0;

                                    int totalPending = (mgrRef != null ? 1 : 0) + count;
                                    Action emitOpposition = () =>
                                    {
                                        sw.Stop();
                                        var valid = playerJsons.Where(x => x != null).ToList();
                                        int finalRamHits = Volatile.Read(ref ramHits);
                                        string ramJson = $"{{\"used\":{(finalRamHits > 0 ? "true" : "false")},\"ramHits\":{MiniJson.Num(finalRamHits)},\"total\":{MiniJson.Num(valid.Count)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)}}}";
                                        string clubJson = $"{{\"refKey\":{MiniJson.Esc(resolvedClubRefKey)},\"uid\":{MiniJson.Num(clubUid)},\"name\":{MiniJson.Esc(clubName)},\"reputation\":{MiniJson.Num(clubRep)},\"managerName\":{MiniJson.Esc(managerName)},\"managerCa\":{MiniJson.Num(managerCa)}}}";
                                        onDone($"{{\"ok\":true,\"club\":{clubJson},\"count\":{MiniJson.Num(valid.Count)},\"ramTurbo\":{ramJson},\"players\":[{string.Join(",", valid)}]}}");
                                    };

                                    if (totalPending == 0)
                                    {
                                        emitOpposition();
                                        return;
                                    }

                                    Action partDone = () =>
                                    {
                                        if (Interlocked.Decrement(ref totalPending) == 0)
                                            emitOpposition();
                                    };

                                    if (mgrRef != null)
                                    {
                                        var mgrProps = new List<string>(OppositionHelper.OppositionManagerProps);
                                        BindObjPropsWithContext(mgrRef, mgrProps, 400, false, _cachedMgrRef, oppMainTeam, oppClubRef, (mv, ___) =>
                                        {
                                            try
                                            {
                                                long mUid = TvToLong(mv.GetValueOrDefault("UniqueId")) ?? 0;
                                                string mName = TvToStr(mv.GetValueOrDefault("Name"));
                                                if (string.IsNullOrEmpty(mName)) mName = TvToStr(mv.GetValueOrDefault("NameSortOrder"));
                                                managerName = mName;
                                                managerCa = TvToLong(mv.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                                int mDbIdx = ExtractCategoryDbIndex(mgrRef, EntityCategory.Person);
                                                if (mDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, mUid, mDbIdx), mgrRef);
                                                if (mUid > 0) CacheEntity($"p_{MiniJson.Num(mUid)}", mgrRef);
                                            }
                                            catch { }
                                            finally { partDone(); }
                                        });
                                    }

                                    Action<int, InteropReference, Dictionary<string, TypedValue>, RamOppositionPlayerSnapshot, Action> finishOppositionPlayer = (idx, pref, vals, ramSnap, completeItem) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                            string pRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"opp_{MiniJson.Num(idx)}");
                                            CacheEntity(pRefKey, pref);
                                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                                            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                            string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                                            bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                                            long ca, pa, condition, sharpness, fatigue, morale;
                                            int composure, bravery, concentration, anticipation, pace, acceleration, finishing;
                                            int importantMatches, consistency, dirtiness, injuryProneness;

                                            if (ramSnap != null)
                                            {
                                                ca = ramSnap.Ca;
                                                pa = ramSnap.Pa;
                                                condition = ramSnap.Condition;
                                                sharpness = ramSnap.Sharpness;
                                                fatigue = ramSnap.Fatigue;
                                                morale = ramSnap.Morale;
                                                composure = ramSnap.Composure;
                                                bravery = ramSnap.Bravery;
                                                concentration = ramSnap.Concentration;
                                                anticipation = ramSnap.Anticipation;
                                                pace = ramSnap.Pace;
                                                acceleration = ramSnap.Acceleration;
                                                finishing = ramSnap.Finishing;
                                                importantMatches = ramSnap.ImportantMatches;
                                                consistency = ramSnap.Consistency;
                                                dirtiness = ramSnap.Dirtiness;
                                                injuryProneness = ramSnap.InjuryProneness;
                                            }
                                            else
                                            {
                                                ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                                                sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                                                fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                                                morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;

                                                composure = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeComposure")));
                                                bravery = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeBravery")));
                                                concentration = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeConcentration")));
                                                anticipation = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeAnticipation")));
                                                pace = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributePace")));
                                                acceleration = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeAcceleration")));
                                                finishing = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeFinishing")));
                                                importantMatches = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")));
                                                consistency = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Consistency")));
                                                dirtiness = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Dirtiness")));
                                                injuryProneness = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")));
                                            }

                                            string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                                            if (string.IsNullOrEmpty(moraleText))
                                            {
                                                moraleText = ramSnap != null
                                                    ? morale.ToString(CultureInfo.InvariantCulture)
                                                    : TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                                            }
                                            bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                                            long suspensions = ExtractActiveSuspensionCount(vals);

                                            InteropReference injuryRef = null;
                                            string syncInjText = isInjured
                                                ? ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out injuryRef)
                                                : "";

                                            Action<string> emitOppPlayer = injuryText =>
                                            {
                                                var sb = new StringBuilder(512);
                                                sb.Append("{");
                                                sb.Append($"\"refKey\":{MiniJson.Esc(pRefKey)},");
                                                sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                                sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                                sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                                sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                                sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                                                sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                                                sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                                                sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                                                sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                                                sb.Append($"\"composure\":{MiniJson.Num(composure)},");
                                                sb.Append($"\"bravery\":{MiniJson.Num(bravery)},");
                                                sb.Append($"\"concentration\":{MiniJson.Num(concentration)},");
                                                sb.Append($"\"anticipation\":{MiniJson.Num(anticipation)},");
                                                sb.Append($"\"pace\":{MiniJson.Num(pace)},");
                                                sb.Append($"\"acceleration\":{MiniJson.Num(acceleration)},");
                                                sb.Append($"\"finishing\":{MiniJson.Num(finishing)},");
                                                sb.Append($"\"importantMatches\":{MiniJson.Num(importantMatches)},");
                                                sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
                                                sb.Append($"\"dirtiness\":{MiniJson.Num(dirtiness)},");
                                                sb.Append($"\"injuryProneness\":{MiniJson.Num(injuryProneness)}");
                                                sb.Append("}");
                                                playerJsons[idx] = sb.ToString();
                                                completeItem();
                                            };

                                            if (injuryRef != null)
                                            {
                                                BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, _cachedMgrRef, oppMainTeam, oppClubRef, (iv, ____) =>
                                                {
                                                    string txt = syncInjText;
                                                    try { txt = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                                    emitOppPlayer(txt);
                                                });
                                            }
                                            else
                                            {
                                                emitOppPlayer(syncInjText);
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleOpposition player[{idx}] error: {ex.Message}");
                                            playerJsons[idx] = null;
                                            completeItem();
                                        }
                                    };

                                    bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                                    var liteProps = useRamTurbo ? new List<string>(OppositionHelper.OppositionPlayerLiteMetaProps) : null;
                                    List<string> fullProps = useRamTurbo ? null : new List<string>(OppositionHelper.OppositionPlayerProps);

                                    BoundedAsyncWindow.Run(
                                        count,
                                        BoundedAsyncWindow.DefaultBindWindow,
                                        (idx, winDone) =>
                                        {
                                            InteropReference pref = null;
                                            try { pref = list[idx]?.Get()?.TryCast<InteropReference>(); } catch { }
                                            if (pref == null)
                                            {
                                                partDone();
                                                winDone();
                                                return;
                                            }

                                            int itemDone = 0;
                                            Action completeItem = () =>
                                            {
                                                if (Interlocked.Exchange(ref itemDone, 1) == 0)
                                                {
                                                    partDone();
                                                    winDone();
                                                }
                                            };

                                            CaptureSaveGuid(pref);
                                            if (useRamTurbo)
                                            {
                                                BindObjPropsWithContext(pref, liteProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (vals, ___) =>
                                                {
                                                    bool handedOff = false;
                                                    try
                                                    {
                                                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                        int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                        if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                                            && _ramEngine.TryReadOppositionPlayerRam(dbIdx, uid, out var ramSnap))
                                                        {
                                                            Interlocked.Increment(ref ramHits);
                                                            handedOff = true;
                                                            finishOppositionPlayer(idx, pref, vals, ramSnap, completeItem);
                                                        }
                                                        else
                                                        {
                                                            var fallbackProps = fullProps ?? (fullProps = new List<string>(OppositionHelper.OppositionPlayerProps));
                                                            handedOff = true;
                                                            BindObjPropsWithContext(pref, fallbackProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (fVals, ____) =>
                                                            {
                                                                finishOppositionPlayer(idx, pref, fVals, null, completeItem);
                                                            });
                                                        }
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        handedOff = false;
                                                        Plugin.WriteLog($"HandleOpposition RAM player[{idx}] error: {ex.Message}");
                                                        playerJsons[idx] = null;
                                                    }
                                                    finally
                                                    {
                                                        if (!handedOff)
                                                            completeItem();
                                                    }
                                                });
                                            }
                                            else
                                            {
                                                BindObjPropsWithContext(pref, fullProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (vals, ___) =>
                                                {
                                                    finishOppositionPlayer(idx, pref, vals, null, completeItem);
                                                });
                                            }
                                        },
                                        null);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleOpposition team error: " + ex);
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"players\":[]}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleOpposition club error: " + ex);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"players\":[]}}");
                        }
                    });
                });
            });
        }
    }
}
