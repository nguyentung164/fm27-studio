using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.Specialized;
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
    internal static class ScoutAttrWhitelist
    {
        public const int MaxAttrFiltersPerQuery = 20;

        // 47 visible Player Attribute* properties (FM27 PersonReference, ctx=[human])
        private static readonly HashSet<string> PlayerVisibleAttrs = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            // Technical (14)
            "AttributeCorners", "AttributeCrossing", "AttributeDribbling", "AttributeFinishing",
            "AttributeFirstTouch", "AttributeFreeKicks", "AttributeHeading", "AttributeLongShots",
            "AttributeLongThrows", "AttributeMarking", "AttributePassing", "AttributePenaltyTaking",
            "AttributeTackling", "AttributeTechnique",
            // Mental (14)
            "AttributeAggression", "AttributeAnticipation", "AttributeBravery", "AttributeComposure",
            "AttributeConcentration", "AttributeDecisions", "AttributeDetermination", "AttributeFlair",
            "AttributeLeadership", "AttributeMovement", "AttributePositioning", "AttributeTeamwork",
            "AttributeVision", "AttributeWorkRate",
            // Physical (8)
            "AttributeAcceleration", "AttributeAgility", "AttributeBalance", "AttributeJumpingReach",
            "AttributeNaturalFitness", "AttributePace", "AttributeStamina", "AttributeStrength",
            // Goalkeeping (11)
            "AttributeAerialReach", "AttributeCommandOfArea", "AttributeCommunication", "AttributeEccentricity",
            "AttributeHandling", "AttributeKicking", "AttributeOneOnOnes", "AttributeReflexes",
            "AttributeRushingOut", "AttributeTendencyToPunch", "AttributeThrowing"
        };

        // 22 Staff / NonPlayer attribute properties (FM27 PersonReference, ctx=[])
        private static readonly HashSet<string> StaffAttrs = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "Attacking", "Defending", "GoalkeepingCoaching", "Tactical", "Technical",
            "Possession", "WorkingWithYoungster", "Adaptability", "Determination", "Authority",
            "PeopleManagement", "Motivating", "JudgingPlayerAbility", "JudgingPlayerPotential",
            "JudgingStaffAbility", "Negotiating", "TacticalKnowledge", "CoachingFitness",
            "Physiotherapy", "SportsScience", "AnalysingData", "SetPieces"
        };

        private static readonly Dictionary<string, string> CanonicalPlayerMap;
        private static readonly Dictionary<string, string> CanonicalStaffMap;

        static ScoutAttrWhitelist()
        {
            CanonicalPlayerMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var a in PlayerVisibleAttrs) CanonicalPlayerMap[a] = a;

            CanonicalStaffMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var a in StaffAttrs) CanonicalStaffMap[a] = a;
            // Alias plural -> FM27 canonical singular
            CanonicalStaffMap["WorkingWithYoungsters"] = "WorkingWithYoungster";
        }

        public static int PlayerVisibleAttrCount => PlayerVisibleAttrs.Count;
        public static int StaffAttrCount => StaffAttrs.Count;

        public static bool TryNormalizeAttr(string rawName, out string canonicalName, out bool isPlayerAttr)
        {
            canonicalName = null;
            isPlayerAttr = false;
            if (string.IsNullOrWhiteSpace(rawName)) return false;

            string key = rawName.Trim();
            if (CanonicalPlayerMap.TryGetValue(key, out string pCanon))
            {
                canonicalName = pCanon;
                isPlayerAttr = true;
                return true;
            }
            if (CanonicalStaffMap.TryGetValue(key, out string sCanon))
            {
                canonicalName = sCanon;
                isPlayerAttr = false;
                return true;
            }
            return false;
        }

        public static bool ParseAttrsQuery(
            string rawAttrs,
            out List<(string attr, int minVal, bool isPlayerAttr)> parsed,
            out string err)
        {
            parsed = new List<(string, int, bool)>();
            err = null;
            if (string.IsNullOrWhiteSpace(rawAttrs)) return true;

            string[] parts = rawAttrs.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
            var byName = new Dictionary<string, (int minVal, bool isPlayerAttr)>(StringComparer.Ordinal);
            var order = new List<string>();

            for (int i = 0; i < parts.Length; i++)
            {
                string token = parts[i].Trim();
                if (token.Length == 0) continue;

                int colon = token.IndexOf(':');
                if (colon <= 0 || colon + 1 >= token.Length)
                {
                    err = $"Invalid attrs entry '{token}' (expected AttrName:MinValue)";
                    parsed.Clear();
                    return false;
                }

                string rawName = token.Substring(0, colon).Trim();
                string rawMin = token.Substring(colon + 1).Trim();

                if (!TryNormalizeAttr(rawName, out string canon, out bool isPlayer))
                {
                    err = $"Unsupported scout attribute '{rawName}'";
                    parsed.Clear();
                    return false;
                }

                if (!int.TryParse(rawMin, NumberStyles.Integer, CultureInfo.InvariantCulture, out int minVal)
                    || minVal < 1 || minVal > 20)
                {
                    err = $"Invalid attribute minimum '{rawMin}' for '{canon}' (expected 1..20)";
                    parsed.Clear();
                    return false;
                }

                if (byName.TryGetValue(canon, out var prev))
                {
                    if (minVal > prev.minVal)
                        byName[canon] = (minVal, isPlayer);
                }
                else
                {
                    if (order.Count >= MaxAttrFiltersPerQuery)
                    {
                        err = $"Too many attribute filters (max {MaxAttrFiltersPerQuery})";
                        parsed.Clear();
                        return false;
                    }
                    order.Add(canon);
                    byName[canon] = (minVal, isPlayer);
                }
            }

            for (int i = 0; i < order.Count; i++)
            {
                string name = order[i];
                var info = byName[name];
                parsed.Add((name, info.minVal, info.isPlayerAttr));
            }
            return true;
        }
    }

    internal sealed class ScoutFilterCriteria
    {
        public string Query = "";
        public long? MinCa;
        public long? MaxCa;
        public long? MinPa;
        public long? MaxPa;
        public long? MinAge;
        public long? MaxAge;
        public bool FreeAgentOnly;
        public string Role = ""; // "" | "player" | "staff" | "gk"
        public string Position = "";
        public long? MinGap;
        public long? MaxWage;
        public int? ContractExpiringMonths;
        public string Nationality = "";
        public string Gender = ""; // "" | "male" | "female"
        public string Newgen = ""; // "" | "only" | "exclude"
        public long? MinConsistency;
        public long? MinImportantMatches;
        public long? MinProfessionalism;
        public long? MaxInjuryProneness;
        public List<(string attr, int minVal, bool isPlayerAttr)> AttrFilters;
    }

    internal static class ScoutFilterHelper
    {
        public static long? ParseOptionalLong(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return null;
            if (long.TryParse(s.Trim(), NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long v))
                return v;
            return null;
        }

        public static int? ParseOptionalPositiveInt(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return null;
            if (int.TryParse(s.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int v) && v > 0)
                return v;
            return null;
        }

        public static bool ParseBoolFlag(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            return t == "1" || t.Equals("true", StringComparison.OrdinalIgnoreCase) || t.Equals("yes", StringComparison.OrdinalIgnoreCase);
        }

        public static long EffectivePotential(long pa)
        {
            if (pa >= 0) return pa;
            switch (pa)
            {
                case -10: return 185;
                case -95: return 175;
                case -9: return 165;
                case -85: return 155;
                case -8: return 145;
                case -75: return 135;
                case -7: return 125;
                case -65: return 115;
                case -6: return 105;
                case -55: return 95;
                case -5: return 85;
                case -45: return 75;
                case -4: return 70;
                case -35: return 60;
                case -3: return 55;
                case -25: return 45;
                case -2: return 40;
                case -15: return 30;
                case -1: return 25;
                default: return pa;
            }
        }

        public static bool MatchesPerson(
            ScoutFilterCriteria f,
            int dbIdx,
            long uid,
            string name,
            long ca,
            long pa,
            long age,
            string position,
            string nationality,
            bool isPlayer,
            bool isNonPlayer,
            bool isUnemployed,
            bool isGoalkeeper)
        {
            if (f == null) return true;

            if (!string.IsNullOrEmpty(f.Query))
            {
                string q = f.Query;
                bool qMatch = (!string.IsNullOrEmpty(name) && name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0)
                    || uid.ToString(CultureInfo.InvariantCulture).Contains(q)
                    || dbIdx.ToString(CultureInfo.InvariantCulture) == q
                    || (!string.IsNullOrEmpty(nationality) && nationality.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0)
                    || (!string.IsNullOrEmpty(position) && position.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0);
                if (!qMatch) return false;
            }

            long effPa = EffectivePotential(pa);
            if (f.MinCa.HasValue && ca < f.MinCa.Value) return false;
            if (f.MaxCa.HasValue && ca > f.MaxCa.Value) return false;
            if (f.MinPa.HasValue && effPa < f.MinPa.Value) return false;
            if (f.MaxPa.HasValue && effPa > f.MaxPa.Value) return false;
            if (f.MinAge.HasValue && age < f.MinAge.Value) return false;
            if (f.MaxAge.HasValue && age > f.MaxAge.Value) return false;

            if (f.FreeAgentOnly && !isUnemployed) return false;

            if (!string.IsNullOrEmpty(f.Role))
            {
                string role = f.Role.Trim().ToLowerInvariant();
                if (role == "player")
                {
                    if (!isPlayer) return false;
                }
                else if (role == "staff")
                {
                    if (!isNonPlayer) return false;
                }
                else if (role == "gk" || role == "goalkeeper")
                {
                    bool posGk = !string.IsNullOrEmpty(position)
                        && SimilarityHelper.ExtractPositionTokens(position).Contains("GK");
                    if (!isGoalkeeper && !posGk) return false;
                }
            }

            if (!string.IsNullOrEmpty(f.Position))
            {
                if (string.IsNullOrEmpty(position)) return false;
                var filterTokens = SimilarityHelper.ExtractPositionTokens(f.Position);
                var personTokens = SimilarityHelper.ExtractPositionTokens(position);
                bool anyPos = false;
                if (filterTokens.Count > 0 && personTokens.Count > 0)
                {
                    foreach (string fTok in filterTokens)
                    {
                        if (personTokens.Contains(fTok)) { anyPos = true; break; }
                        if (fTok == "D" && (personTokens.Contains("DL") || personTokens.Contains("DC") || personTokens.Contains("DR"))) { anyPos = true; break; }
                        if (fTok == "WB" && (personTokens.Contains("WBL") || personTokens.Contains("WBR"))) { anyPos = true; break; }
                        if (fTok == "M" && (personTokens.Contains("ML") || personTokens.Contains("MC") || personTokens.Contains("MR"))) { anyPos = true; break; }
                        if (fTok == "AM" && (personTokens.Contains("AML") || personTokens.Contains("AMC") || personTokens.Contains("AMR"))) { anyPos = true; break; }
                        if ((fTok == "DL" || fTok == "DC" || fTok == "DR") && personTokens.Contains("D")) { anyPos = true; break; }
                        if ((fTok == "WBL" || fTok == "WBR") && personTokens.Contains("WB")) { anyPos = true; break; }
                        if ((fTok == "ML" || fTok == "MC" || fTok == "MR") && personTokens.Contains("M")) { anyPos = true; break; }
                        if ((fTok == "AML" || fTok == "AMC" || fTok == "AMR") && personTokens.Contains("AM")) { anyPos = true; break; }
                    }
                }
                else
                {
                    string[] tokens = f.Position.Split(new[] { ',', '|' }, StringSplitOptions.RemoveEmptyEntries);
                    for (int i = 0; i < tokens.Length; i++)
                    {
                        string tok = tokens[i].Trim();
                        if (tok.Length == 0) continue;
                        if (position.IndexOf(tok, StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            anyPos = true;
                            break;
                        }
                    }
                }
                if (!anyPos) return false;
            }

            return true;
        }

        public static bool MatchesPersonExtended(
            ScoutFilterCriteria f,
            int dbIdx,
            long uid,
            string name,
            long ca,
            long pa,
            long age,
            string position,
            string nationality,
            string nationalitiesAll,
            bool isPlayer,
            bool isNonPlayer,
            bool isUnemployed,
            bool isGoalkeeper,
            bool isFemale,
            long wage,
            long consistency,
            long importantMatches,
            long professionalism,
            long injuryProneness,
            bool isNewgen = false)
        {
            if (!MatchesPerson(f, dbIdx, uid, name, ca, pa, age, position, nationality, isPlayer, isNonPlayer, isUnemployed, isGoalkeeper))
                return false;

            if (f == null) return true;

            if (!string.IsNullOrEmpty(f.Newgen))
            {
                string ng = f.Newgen.Trim().ToLowerInvariant();
                if (ng == "only" || ng == "true" || ng == "1")
                {
                    if (!isNewgen) return false;
                }
                else if (ng == "exclude" || ng == "false" || ng == "0" || ng == "real")
                {
                    if (isNewgen) return false;
                }
            }

            long effPa = EffectivePotential(pa);
            if (f.MinGap.HasValue && (effPa - ca) < f.MinGap.Value) return false;
            if (f.MaxWage.HasValue && wage > f.MaxWage.Value) return false;

            if (!string.IsNullOrEmpty(f.Nationality))
            {
                string[] natTokens = f.Nationality.Split(new[] { ',', '|' }, StringSplitOptions.RemoveEmptyEntries);
                bool anyNat = false;
                for (int i = 0; i < natTokens.Length; i++)
                {
                    string tok = natTokens[i].Trim();
                    if (tok.Length == 0) continue;
                    if ((!string.IsNullOrEmpty(nationality) && nationality.IndexOf(tok, StringComparison.OrdinalIgnoreCase) >= 0)
                        || (!string.IsNullOrEmpty(nationalitiesAll) && nationalitiesAll.IndexOf(tok, StringComparison.OrdinalIgnoreCase) >= 0))
                    {
                        anyNat = true;
                        break;
                    }
                }
                if (!anyNat) return false;
            }

            if (!string.IsNullOrEmpty(f.Gender))
            {
                string g = f.Gender.Trim().ToLowerInvariant();
                if (g == "female" || g == "f" || g == "women" || g == "woman")
                {
                    if (!isFemale) return false;
                }
                else if (g == "male" || g == "m" || g == "men" || g == "man")
                {
                    if (isFemale) return false;
                }
            }

            if (f.MinConsistency.HasValue && consistency < f.MinConsistency.Value) return false;
            if (f.MinImportantMatches.HasValue && importantMatches < f.MinImportantMatches.Value) return false;
            if (f.MinProfessionalism.HasValue && professionalism < f.MinProfessionalism.Value) return false;
            if (f.MaxInjuryProneness.HasValue && injuryProneness > f.MaxInjuryProneness.Value) return false;

            return true;
        }

        public static bool IsContractExpiringWithinMonths(
            string contractEndRaw,
            bool isContractExpiringSoon,
            string gameDateRaw,
            int months)
        {
            if (months <= 0) return true;

            if (!string.IsNullOrWhiteSpace(contractEndRaw)
                && !string.IsNullOrWhiteSpace(gameDateRaw)
                && GameDateFormatHelper.TryParseToIsoDate(contractEndRaw, out string endIso)
                && GameDateFormatHelper.TryParseToIsoDate(gameDateRaw, out string gameIso)
                && DateWriteHelper.TryParseIsoDate(endIso, out int ey, out int em, out int ed, out _)
                && DateWriteHelper.TryParseIsoDate(gameIso, out int gy, out int gm, out int gd, out _))
            {
                var endDt = new System.DateTime(ey, em, ed);
                var cutoff = new System.DateTime(gy, gm, gd).AddMonths(months);
                return endDt <= cutoff;
            }

            return isContractExpiringSoon;
        }

        public static bool MatchesAttrFilters(
            List<(string attr, int minVal, bool isPlayerAttr)> filters,
            Dictionary<string, long> values)
        {
            if (filters == null || filters.Count == 0) return true;
            if (values == null) return false;
            for (int i = 0; i < filters.Count; i++)
            {
                var req = filters[i];
                if (!values.TryGetValue(req.attr, out long actual) || actual < req.minVal)
                    return false;
            }
            return true;
        }
    }

    internal sealed class SmartScoutHit
    {
        public long Uid;
        public long Ca;
        public long EffectivePa;
        public long Age;
        public long Reputation;
        public string RefKey;
        public string Json;
    }

    internal static class SmartScoutHelper
    {
        public const int DefaultLimit = 80;
        public const int MaxLimit = 150;
        public const int MinLimit = 1;
        public const int WaveSize = 60;
        public const int Stage0SoftBudgetMs = 4500;
        public const int TotalSoftBudgetMs = 11500;
        public const int MaxEliteClubsToHarvest = 42;
        public const int MaxElitePlayersToInspect = 900;
        public const int MaxElitePlayersPerClub = 28;
        public const int EliteClubMinReputation = 6500;
        public const int StandardTargetScanRows = 1400;
        public const int ExpandedTargetScanRows = 2000;
        public const int AdaptiveChunkSize = 20;
        public const int MinBandsBeforeEarlyStop = 3;

        public static readonly int[] PlayerProbeAnchors = new[]
        {
            5000, 10000, 16000, 22000, 28000, 35000, 42000, 50000,
            58000, 66000, 74000, 82000, 95000, 115000, 140000
        };

        public static readonly int[] StaffProbeAnchors = new[]
        {
            0, 500, 1200, 2500, 4500, 7500, 11000, 16000, 24000, 34000
        };

        public static int ClampLimit(int? raw)
        {
            int v = raw ?? DefaultLimit;
            if (v < MinLimit) return MinLimit;
            if (v > MaxLimit) return MaxLimit;
            return v;
        }

        public static bool IsStaffRole(ScoutFilterCriteria filter)
        {
            return filter != null
                && string.Equals((filter.Role ?? "").Trim(), "staff", StringComparison.OrdinalIgnoreCase);
        }

        public static bool ShouldRunEliteClubStage(ScoutFilterCriteria filter)
        {
            if (filter == null) return true;
            if (filter.FreeAgentOnly) return false;
            if (IsStaffRole(filter)) return false;
            return true;
        }

        public static int[] SelectProbeAnchors(ScoutFilterCriteria filter)
        {
            return IsStaffRole(filter) ? StaffProbeAnchors : PlayerProbeAnchors;
        }

        public static int ComputeTargetScanRows(ScoutFilterCriteria filter)
        {
            if (filter == null) return StandardTargetScanRows;
            string role = (filter.Role ?? "").Trim().ToLowerInvariant();
            bool isGk = role == "gk" || role == "goalkeeper";
            bool hasContract = filter.ContractExpiringMonths.HasValue && filter.ContractExpiringMonths.Value > 0;
            bool hasAttrs = filter.AttrFilters != null && filter.AttrFilters.Count > 0;
            if (filter.FreeAgentOnly || hasContract || isGk || hasAttrs)
                return ExpandedTargetScanRows;
            return StandardTargetScanRows;
        }

        public static int ResolveBandBucket(int dbIdx, bool isStaff)
        {
            int[] anchors = isStaff ? StaffProbeAnchors : PlayerProbeAnchors;
            int bucket = 0;
            for (int i = 0; i < anchors.Length; i++)
            {
                if (dbIdx >= anchors[i]) bucket = anchors[i];
                else break;
            }
            return bucket;
        }

        private sealed class SmartBandCursor
        {
            public int Anchor;
            public double Score;
            public int ActivePlayers;
            public int StaffRows;
            public int AgeMatches;
            public int MaxCa;
            public int NextFwd;
            public int MaxFwd;
            public int NextBack;
            public int MinBack;
            public int Quota;
            public int Emitted;
            public int ChunkSize;
        }

        public static List<int> BuildSmartScanIndices(
            IList<BandProbeStats> probes,
            ScoutFilterCriteria filter,
            int targetCount,
            int safeUpperBound)
        {
            var result = new List<int>();
            if (probes == null || probes.Count == 0 || targetCount <= 0 || safeUpperBound < 0)
                return result;

            int desired = targetCount > safeUpperBound + 1 ? safeUpperBound + 1 : targetCount;
            result.Capacity = desired;

            // Merge duplicate anchors first so dead vs live is evaluated on combined samples
            var mergedByAnchor = new Dictionary<int, BandProbeStats>();
            for (int i = 0; i < probes.Count; i++)
            {
                var p = probes[i];
                if (p.Anchor < 0 || p.Anchor > safeUpperBound) continue;
                if (mergedByAnchor.TryGetValue(p.Anchor, out var existing))
                {
                    existing.Samples += p.Samples;
                    existing.ValidRows += p.ValidRows;
                    existing.ActivePlayers += p.ActivePlayers;
                    existing.AgeMatches += p.AgeMatches;
                    if (p.MaxCa > existing.MaxCa) existing.MaxCa = p.MaxCa;
                    mergedByAnchor[p.Anchor] = existing;
                }
                else
                {
                    mergedByAnchor[p.Anchor] = p;
                }
            }

            var liveByAnchor = new Dictionary<int, BandProbeStats>();
            var deadAnchors = new List<int>();
            foreach (var kv in mergedByAnchor)
            {
                if (kv.Value.ValidRows > 0)
                    liveByAnchor[kv.Key] = kv.Value;
                else
                    deadAnchors.Add(kv.Key);
            }

            if (liveByAnchor.Count == 0)
                return result;

            deadAnchors.Sort();

            bool isStaff = IsStaffRole(filter);
            bool preferYoung = !isStaff && (
                (filter?.MaxAge.HasValue == true && filter.MaxAge.Value <= 23)
                || (filter?.MinGap.HasValue == true && filter.MinGap.Value >= 15));
            bool preferHighCa = (filter?.MinCa.HasValue == true && filter.MinCa.Value >= 145)
                || (filter?.MinPa.HasValue == true && filter.MinPa.Value >= 155);

            bool anyActiveBand = false;
            bool anyAgeMatchBand = false;
            bool anyStaffBand = false;
            foreach (var kv in liveByAnchor)
            {
                var p = kv.Value;
                if (p.ActivePlayers > 0) anyActiveBand = true;
                if (p.AgeMatches > 0) anyAgeMatchBand = true;
                if (p.ValidRows - p.ActivePlayers > 0) anyStaffBand = true;
            }

            var cursors = new List<SmartBandCursor>(liveByAnchor.Count);
            foreach (var kv in liveByAnchor)
            {
                var p = kv.Value;
                int staffRows = Math.Max(0, p.ValidRows - p.ActivePlayers);

                if (isStaff)
                {
                    if (anyStaffBand && staffRows <= 0) continue;
                }
                else
                {
                    if (anyActiveBand && p.ActivePlayers <= 0) continue;
                }

                double denom = Math.Max(1, p.Samples > 0 ? p.Samples : p.ValidRows);
                double score;

                if (isStaff)
                {
                    double staffRate = (double)staffRows / denom;
                    score = staffRows * 50.0 + staffRate * 60.0;
                    if (p.Anchor <= 2500) score += 55.0;
                    else if (p.Anchor <= 7500) score += 35.0;
                    else if (p.Anchor <= 16000) score += 15.0;
                    else score += 5.0;

                    int clampedCa = Math.Min(200, Math.Max(0, p.MaxCa));
                    score += clampedCa * (preferHighCa ? 0.75 : 0.25);
                    if (score < 1.0) score = 1.0;
                }
                else if (p.ActivePlayers > 0)
                {
                    double activeRate = (double)p.ActivePlayers / denom;
                    double ageMatchRate = (double)p.AgeMatches / denom;
                    int clampedCa = Math.Min(200, Math.Max(0, p.MaxCa));

                    score = p.ActivePlayers * 35.0 + activeRate * 40.0;
                    if (preferYoung)
                    {
                        score += p.AgeMatches * 55.0 + ageMatchRate * 60.0;
                        if (p.Anchor >= 42000 && p.Anchor <= 82000) score += 50.0;
                        else if (p.Anchor >= 28000 && p.Anchor < 42000) score += 15.0;
                        else if (p.Anchor < 16000) score -= 20.0;
                        score += clampedCa * (preferHighCa ? 0.80 : 0.25);
                    }
                    else
                    {
                        score += p.AgeMatches * 20.0 + ageMatchRate * 20.0;
                        if (p.Anchor >= 16000 && p.Anchor <= 82000) score += 20.0;
                        else if (p.Anchor >= 5000 && p.Anchor < 16000) score += 5.0;
                        if (preferHighCa)
                        {
                            score += clampedCa * 1.40;
                            if (clampedCa >= 140) score += 60.0;
                        }
                        else
                        {
                            score += clampedCa * 0.25;
                        }
                    }
                    if (score < 1.0) score = 1.0;
                }
                else
                {
                    score = 10.0 + ((double)p.ValidRows / denom) * 10.0;
                    if (preferYoung && p.Anchor >= 42000 && p.Anchor <= 82000)
                        score += 20.0;
                    else if (p.Anchor >= 16000 && p.Anchor <= 82000)
                        score += 10.0;
                }

                int maxFwd = safeUpperBound;
                for (int di = 0; di < deadAnchors.Count; di++)
                {
                    if (deadAnchors[di] > p.Anchor)
                    {
                        maxFwd = Math.Min(safeUpperBound, deadAnchors[di] - 1);
                        break;
                    }
                }

                int minBack = isStaff
                    ? Math.Max(0, p.Anchor - 400)
                    : (p.Anchor >= 5000 ? Math.Max(5000, p.Anchor - 2000) : Math.Max(0, p.Anchor - 500));

                cursors.Add(new SmartBandCursor
                {
                    Anchor = p.Anchor,
                    Score = score,
                    ActivePlayers = p.ActivePlayers,
                    StaffRows = staffRows,
                    AgeMatches = p.AgeMatches,
                    MaxCa = p.MaxCa,
                    NextFwd = p.Anchor,
                    MaxFwd = maxFwd,
                    NextBack = p.Anchor - 1,
                    MinBack = minBack,
                    ChunkSize = AdaptiveChunkSize
                });
            }

            if (cursors.Count == 0)
                return result;

            cursors.Sort((a, b) =>
            {
                int cmp = b.Score.CompareTo(a.Score);
                if (cmp != 0) return cmp;
                if (isStaff)
                {
                    cmp = b.StaffRows.CompareTo(a.StaffRows);
                    if (cmp != 0) return cmp;
                    cmp = b.MaxCa.CompareTo(a.MaxCa);
                    if (cmp != 0) return cmp;
                    return a.Anchor.CompareTo(b.Anchor);
                }
                if (preferHighCa && !preferYoung)
                {
                    cmp = b.MaxCa.CompareTo(a.MaxCa);
                    if (cmp != 0) return cmp;
                }
                if (preferYoung)
                {
                    cmp = b.AgeMatches.CompareTo(a.AgeMatches);
                    if (cmp != 0) return cmp;
                }
                cmp = b.ActivePlayers.CompareTo(a.ActivePlayers);
                if (cmp != 0) return cmp;
                cmp = b.MaxCa.CompareTo(a.MaxCa);
                if (cmp != 0) return cmp;
                return a.Anchor.CompareTo(b.Anchor);
            });

            if (cursors.Count > 12)
                cursors.RemoveRange(12, cursors.Count - 12);

            double totalWeight = 0.0;
            var weights = new double[cursors.Count];
            for (int i = 0; i < cursors.Count; i++)
            {
                var c = cursors[i];
                double w = c.Score;
                if (preferYoung && anyAgeMatchBand)
                {
                    if (c.AgeMatches > 0) w *= 2.0;
                    else w *= 0.40;
                }
                weights[i] = w;
                totalWeight += w;
            }

            int assigned = 0;
            for (int i = 0; i < cursors.Count; i++)
            {
                int q = totalWeight > 0.0
                    ? (int)Math.Floor(desired * (weights[i] / totalWeight))
                    : (desired / cursors.Count);
                if (q < 1 && assigned < desired) q = 1;
                cursors[i].Quota = q;
                assigned += q;
            }

            int leftover = desired - assigned;
            for (int i = 0; leftover > 0 && i < cursors.Count; i++)
            {
                cursors[i].Quota++;
                leftover--;
            }
            for (int i = cursors.Count - 1; leftover < 0 && i >= 0; i--)
            {
                int cut = Math.Min(-leftover, Math.Max(0, cursors[i].Quota - 1));
                cursors[i].Quota -= cut;
                leftover += cut;
            }

            var used = new HashSet<int>();

            // Round-robin pass respecting per-band quotas in compact mini-chunks
            while (result.Count < desired)
            {
                bool progressed = false;
                for (int i = 0; i < cursors.Count && result.Count < desired; i++)
                {
                    var c = cursors[i];
                    if (c.Emitted >= c.Quota) continue;

                    int want = Math.Min(c.ChunkSize, Math.Min(c.Quota - c.Emitted, desired - result.Count));
                    int taken = 0;
                    while (taken < want)
                    {
                        int candidate = -1;
                        if (c.NextFwd <= c.MaxFwd)
                            candidate = c.NextFwd++;
                        else if (c.NextBack >= c.MinBack)
                            candidate = c.NextBack--;
                        else
                            break;

                        if (candidate >= 0 && candidate <= safeUpperBound && used.Add(candidate))
                        {
                            result.Add(candidate);
                            taken++;
                            c.Emitted++;
                            progressed = true;
                        }
                    }
                }
                if (!progressed) break;
            }

            // Backfill from remaining non-exhausted live cursors if any band hit its bounds early
            while (result.Count < desired)
            {
                bool progressed = false;
                for (int i = 0; i < cursors.Count && result.Count < desired; i++)
                {
                    var c = cursors[i];
                    int want = Math.Min(c.ChunkSize, desired - result.Count);
                    int taken = 0;
                    while (taken < want)
                    {
                        int candidate = -1;
                        if (c.NextFwd <= c.MaxFwd)
                            candidate = c.NextFwd++;
                        else if (c.NextBack >= c.MinBack)
                            candidate = c.NextBack--;
                        else
                            break;

                        if (candidate >= 0 && candidate <= safeUpperBound && used.Add(candidate))
                        {
                            result.Add(candidate);
                            taken++;
                            progressed = true;
                        }
                    }
                }
                if (!progressed) break;
            }

            return result;
        }

        public static int CompareScoutResults(SmartScoutHit a, SmartScoutHit b, ScoutFilterCriteria filter)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            bool prioritizePotential =
                (filter?.MaxAge.HasValue == true && filter.MaxAge.Value <= 22)
                || (filter?.MinGap.HasValue == true && filter.MinGap.Value > 0);

            int cmp;
            if (prioritizePotential)
            {
                cmp = b.EffectivePa.CompareTo(a.EffectivePa);
                if (cmp != 0) return cmp;
                cmp = b.Ca.CompareTo(a.Ca);
                if (cmp != 0) return cmp;
                cmp = a.Age.CompareTo(b.Age);
                if (cmp != 0) return cmp;
                cmp = b.Reputation.CompareTo(a.Reputation);
                if (cmp != 0) return cmp;
                return a.Uid.CompareTo(b.Uid);
            }

            cmp = b.Ca.CompareTo(a.Ca);
            if (cmp != 0) return cmp;
            cmp = b.EffectivePa.CompareTo(a.EffectivePa);
            if (cmp != 0) return cmp;
            cmp = b.Reputation.CompareTo(a.Reputation);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }
    }

    internal sealed partial class BridgeController
    {
        internal static bool ParseScoutFilterCriteria(NameValueCollection qs, out ScoutFilterCriteria filter, out string error)
        {
            filter = null;
            error = null;
            if (!ScoutAttrWhitelist.ParseAttrsQuery(qs?["attrs"], out var parsedAttrs, out string attrsErr))
            {
                error = attrsErr;
                return false;
            }
            filter = new ScoutFilterCriteria
            {
                Query = (qs?["query"] ?? qs?["q"] ?? "").Trim(),
                MinCa = ScoutFilterHelper.ParseOptionalLong(qs?["minCa"]),
                MaxCa = ScoutFilterHelper.ParseOptionalLong(qs?["maxCa"]),
                MinPa = ScoutFilterHelper.ParseOptionalLong(qs?["minPa"]),
                MaxPa = ScoutFilterHelper.ParseOptionalLong(qs?["maxPa"]),
                MinAge = ScoutFilterHelper.ParseOptionalLong(qs?["minAge"]),
                MaxAge = ScoutFilterHelper.ParseOptionalLong(qs?["maxAge"]),
                FreeAgentOnly = ScoutFilterHelper.ParseBoolFlag(qs?["freeAgent"]),
                Role = (qs?["role"] ?? "").Trim(),
                Position = (qs?["position"] ?? "").Trim(),
                MinGap = ScoutFilterHelper.ParseOptionalLong(qs?["minGap"]),
                MaxWage = ScoutFilterHelper.ParseOptionalLong(qs?["maxWage"]),
                ContractExpiringMonths = ScoutFilterHelper.ParseOptionalPositiveInt(qs?["contractExpiringMonths"]),
                Nationality = (qs?["nationality"] ?? "").Trim(),
                Gender = (qs?["gender"] ?? "").Trim().ToLowerInvariant(),
                Newgen = (qs?["newgen"] ?? "").Trim().ToLowerInvariant(),
                MinConsistency = ScoutFilterHelper.ParseOptionalLong(qs?["minConsistency"]),
                MinImportantMatches = ScoutFilterHelper.ParseOptionalLong(qs?["minImportantMatches"]),
                MinProfessionalism = ScoutFilterHelper.ParseOptionalLong(qs?["minProfessionalism"]),
                MaxInjuryProneness = ScoutFilterHelper.ParseOptionalLong(qs?["maxInjuryProneness"]),
                AttrFilters = parsedAttrs.Count > 0 ? parsedAttrs : null
            };
            return true;
        }

        // ==================== /api/scan (Database Search & Scout Filters) ====================
        private void HandleScan(string kind, int startIdx, int count, ScoutFilterCriteria filter, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }
            EnsureSaveGuidThen(
                () => EnsureContextRefsThen(() =>
                {
                    if (filter != null && filter.ContractExpiringMonths.HasValue && filter.ContractExpiringMonths.Value > 0)
                    {
                        EnsureGameDateIsoThen(_ => RunScanInternal(kind, startIdx, count, filter, onDone));
                    }
                    else
                    {
                        RunScanInternal(kind, startIdx, count, filter, onDone);
                    }
                }),
                guidErr => onDone($"{{\"error\":{MiniJson.Esc(guidErr)}}}"));
        }

        private static readonly List<string> PersonScanProps = new List<string>
        {
            "UniqueId", "Name", "NameSortOrder",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
            "Age", "PositionCombinedString", "NaturalPositionShortString",
            "NationalityText", "NationalitiesText",
            "IsPlayer", "IsNonPlayer", "IsUnemployed", "IsInjured", "IsGoalkeeper", "IsPersonFemale", "Regenerated",
            "TransferValueRange", "ContextContractWeeklyWage",
            "PlayerWorldReputation", "NonPlayerWorldReputation",
            "Personality", "Consistency", "ImportantMatches",
            "InjuryProneness", "AttributeProfessionalism",
            "ContractClub", "FullContract"
        };

        private void InspectPersonForScout(
            InteropReference personRef,
            int knownDbIdx,
            string fallbackClubName,
            ScoutFilterCriteria filter,
            string currentGameDateIso,
            List<string> requestedAttrProps,
            Func<long, bool> claimUid,
            Action<SmartScoutHit, InteropReference> onDone)
        {
            if (personRef == null)
            {
                onDone(null, null);
                return;
            }

            bool hasAttrFilters = requestedAttrProps != null && requestedAttrProps.Count > 0;
            bool needContractFilter = filter?.ContractExpiringMonths != null && filter.ContractExpiringMonths.Value > 0;

            try
            {
                // [CRITICAL-3] TransferValueRange / IsUnemployed / FullContract require [human] sibling context!
                BindObjPropsWithContext(personRef, PersonScanProps, 500, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, __) =>
                {
                    bool delegatedPhase2 = false;
                    SmartScoutHit immediateHit = null;
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

                        if (uid <= 0 || string.IsNullOrEmpty(name))
                            return;

                        if (claimUid != null && !claimUid(uid))
                            return;

                        int dbIdx = knownDbIdx >= 0 ? knownDbIdx : ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                        string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx);

                        long pca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                        long ppa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                        long nca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                        long npa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                        bool isPlayerProp = TvToBool(vals.GetValueOrDefault("IsPlayer"));
                        bool isNonPlayerProp = TvToBool(vals.GetValueOrDefault("IsNonPlayer"));
                        bool isPlayer = isPlayerProp || IsPlayerAbilities(pca, ppa);
                        bool isNonPlayer = isNonPlayerProp || !isPlayer;
                        long effCa = isPlayer ? pca : nca;
                        long effPa = isPlayer ? ppa : npa;

                        long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                        string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                        if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                        string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
                        string natsAll = TvToStr(vals.GetValueOrDefault("NationalitiesText"));
                        var clubRef = vals.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                        var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                        bool isUnemployed = TvToBool(vals.GetValueOrDefault("IsUnemployed"))
                            || (clubRef == null && string.IsNullOrEmpty(fallbackClubName));
                        bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                        bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));
                        bool isFemale = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));
                        bool isNewgen = TvToBool(vals.GetValueOrDefault("Regenerated"));

                        long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                        // FM27 returns sentinel 108 (>20) on non-player Consistency/ImportantMatches/InjuryProneness.
                        long consistency = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("Consistency")), isPlayer);
                        long impMatches = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")), isPlayer);
                        long injProne = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")), isPlayer);
                        long prof = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("AttributeProfessionalism")));

                        if (!ScoutFilterHelper.MatchesPersonExtended(
                            filter, dbIdx, uid, name, effCa, effPa, age, pos, nat, natsAll,
                            isPlayer, isNonPlayer, isUnemployed, isGk, isFemale,
                            wage, consistency, impMatches, prof, injProne, isNewgen))
                        {
                            return;
                        }

                        // If contractExpiringMonths is active and person has no contractRef (free agent), exclude unless they have a contract expiring
                        if (needContractFilter && contractRef == null)
                            return;

                        // [HIGH-6] Decode DynamicReference TransferValueRange properly
                        string valRange = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                        long pRep = TvToLongOrDyn(vals.GetValueOrDefault("PlayerWorldReputation")) ?? 0;
                        long npRep = TvToLongOrDyn(vals.GetValueOrDefault("NonPlayerWorldReputation")) ?? 0;
                        long rep = isPlayer ? pRep : npRep;
                        string personality = TvToStrOrDyn(vals.GetValueOrDefault("Personality"));
                        long effPotential = ScoutFilterHelper.EffectivePotential(effPa);

                        Func<string, string, Dictionary<string, long>, SmartScoutHit> buildHit = (clubName, contractExpiry, attrMap) =>
                        {
                            var sb = new StringBuilder(512);
                            sb.Append("{");
                            sb.Append($"\"index\":{MiniJson.Num(dbIdx)},");
                            sb.Append($"\"kind\":{(isPlayer ? "\"player\"" : "\"staff\"")},");
                            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"ca\":{MiniJson.Num(effCa)},");
                            sb.Append($"\"pa\":{MiniJson.Num(effPa)},");
                            sb.Append($"\"age\":{MiniJson.Num(age)},");
                            sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                            sb.Append($"\"nationality\":{MiniJson.Esc(nat)},");
                            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                            sb.Append($"\"isPlayer\":{(isPlayer ? "true" : "false")},");
                            sb.Append($"\"isNonPlayer\":{(isNonPlayer ? "true" : "false")},");
                            sb.Append($"\"isUnemployed\":{(isUnemployed ? "true" : "false")},");
                            sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                            sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                            sb.Append($"\"isFemale\":{(isFemale ? "true" : "false")},");
                            sb.Append($"\"isNewgen\":{(isNewgen ? "true" : "false")},");
                            sb.Append($"\"value\":{MiniJson.Esc(valRange)},");
                            sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                            sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                            sb.Append($"\"reputation\":{MiniJson.Num(rep)},");
                            sb.Append($"\"personality\":{MiniJson.Esc(personality)},");
                            sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
                            sb.Append($"\"importantMatches\":{MiniJson.Num(impMatches)},");
                            sb.Append($"\"injuryProneness\":{MiniJson.Num(injProne)},");
                            sb.Append($"\"professionalism\":{MiniJson.Num(prof)}");
                            if (attrMap != null && attrMap.Count > 0)
                            {
                                sb.Append(",\"attrValues\":{");
                                bool firstA = true;
                                foreach (var kv in attrMap)
                                {
                                    if (!firstA) sb.Append(",");
                                    firstA = false;
                                    sb.Append($"{MiniJson.Esc(kv.Key)}:{MiniJson.Num(kv.Value)}");
                                }
                                sb.Append("}");
                            }
                            sb.Append("}");
                            return new SmartScoutHit
                            {
                                Uid = uid,
                                Ca = effCa,
                                EffectivePa = effPotential,
                                Age = age,
                                Reputation = rep,
                                RefKey = refKey,
                                Json = sb.ToString()
                            };
                        };

                        bool needClubBind = clubRef != null && string.IsNullOrEmpty(fallbackClubName);
                        int subPending = (needClubBind ? 1 : 0)
                            + (contractRef != null ? 1 : 0)
                            + (hasAttrFilters ? 1 : 0);

                        if (subPending == 0)
                        {
                            immediateHit = buildHit(fallbackClubName ?? "", "", null);
                            return;
                        }

                        delegatedPhase2 = true;
                        string resolvedClubName = fallbackClubName ?? "";
                        string resolvedContractExpiry = "";
                        string resolvedContractIso = "";
                        bool resolvedExpiringSoon = false;
                        bool wasBogusContractSentinel = false;
                        Dictionary<string, long> resolvedAttrs = null;

                        Action subDone = () =>
                        {
                            if (Interlocked.Decrement(ref subPending) == 0)
                            {
                                SmartScoutHit phase2Hit = null;
                                try
                                {
                                    bool passContract = !needContractFilter
                                        || (!wasBogusContractSentinel && ScoutFilterHelper.IsContractExpiringWithinMonths(
                                            !string.IsNullOrEmpty(resolvedContractIso) ? resolvedContractIso : resolvedContractExpiry,
                                            resolvedExpiringSoon,
                                            currentGameDateIso,
                                            filter.ContractExpiringMonths.Value));
                                    bool passAttrs = !hasAttrFilters
                                        || ScoutFilterHelper.MatchesAttrFilters(filter.AttrFilters, resolvedAttrs);

                                    if (passContract && passAttrs)
                                    {
                                        phase2Hit = buildHit(resolvedClubName, resolvedContractExpiry, resolvedAttrs);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"InspectPersonForScout phase2[{dbIdx}] error: {ex.Message}");
                                }
                                finally
                                {
                                    onDone(phase2Hit, phase2Hit != null ? personRef : null);
                                }
                            }
                        };

                        if (needClubBind)
                        {
                            try
                            {
                                BindObjProps(clubRef, new List<string> { "Name" }, 220, false, (cv, ___) =>
                                {
                                    try
                                    {
                                        string cn = TvToStr(cv.GetValueOrDefault("Name"));
                                        if (!string.IsNullOrEmpty(cn)) resolvedClubName = cn;
                                    }
                                    catch { }
                                    subDone();
                                });
                            }
                            catch { subDone(); }
                        }

                        if (contractRef != null)
                        {
                            try
                            {
                                var cProps = needContractFilter
                                    ? new List<string> { "EndDate", "EndDateShortText", "IsContractExpiringSoon" }
                                    : new List<string> { "EndDateShortText", "EndDate" };
                                BindObjPropsWithContext(contractRef, cProps, 250, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cv, ___) =>
                                {
                                    try
                                    {
                                        string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                        string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                        if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                            resolvedContractIso = parsedEndIso;
                                        else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                            resolvedContractIso = parsedShortIso;
                                        string rawExpiry = !string.IsNullOrEmpty(resolvedContractIso)
                                            ? resolvedContractIso
                                            : (!string.IsNullOrEmpty(shortText) ? shortText : endRaw);
                                        string sanitized = SimilarityHelper.SanitizeContractExpiry(rawExpiry);
                                        wasBogusContractSentinel = !string.IsNullOrWhiteSpace(rawExpiry) && string.IsNullOrEmpty(sanitized);
                                        resolvedContractExpiry = sanitized;
                                        resolvedContractIso = SimilarityHelper.SanitizeContractExpiry(resolvedContractIso);
                                        if (needContractFilter)
                                            resolvedExpiringSoon = !wasBogusContractSentinel && TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                    }
                                    catch { }
                                    subDone();
                                });
                            }
                            catch { subDone(); }
                        }

                        if (hasAttrFilters)
                        {
                            try
                            {
                                // Phase 2: bind ONLY the requested visible/staff attributes ONLY on Phase-1 matches!
                                BindObjPropsWithContext(personRef, requestedAttrProps, 400, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (av, ___) =>
                                {
                                    try
                                    {
                                        var map = new Dictionary<string, long>(requestedAttrProps.Count, StringComparer.Ordinal);
                                        for (int ai = 0; ai < requestedAttrProps.Count; ai++)
                                        {
                                            string an = requestedAttrProps[ai];
                                            var atv = av.GetValueOrDefault(an);
                                            long val = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(atv) ?? TvToLongOrDyn(atv));
                                            map[an] = val;
                                        }
                                        resolvedAttrs = map;
                                    }
                                    catch { }
                                    subDone();
                                });
                            }
                            catch { subDone(); }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"InspectPersonForScout[{knownDbIdx}] error: {ex.Message}");
                    }
                    finally
                    {
                        if (!delegatedPhase2) onDone(immediateHit, immediateHit != null ? personRef : null);
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"InspectPersonForScout bind[{knownDbIdx}] error: {ex.Message}");
                onDone(null, null);
            }
        }

        private void RunScanInternal(string kind, int startIdx, int count, ScoutFilterCriteria filter, Action<string> onDone)
        {
            EntityCategory cat = ParseScanCategory(kind);
            int safeUpper = RefKeyHelper.SafeScanUpperBound(cat);
            if (startIdx < 0) startIdx = 0;
            if (startIdx > safeUpper)
            {
                onDone($"{{\"type\":{MiniJson.Esc(RefKeyHelper.CategoryKindString(cat))},\"start\":{MiniJson.Num(startIdx)},\"count\":0,\"items\":[]}}");
                return;
            }
            count = Math.Max(1, Math.Min(count, 80));
            if (startIdx + count - 1 > safeUpper)
                count = Math.Max(1, safeUpper - startIdx + 1);
            string q = (filter?.Query ?? "").Trim();
            string currentGameDateIso = _cachedGameDateIso ?? "";
            bool hasAttrFilters = filter?.AttrFilters != null && filter.AttrFilters.Count > 0;
            List<string> requestedAttrProps = hasAttrFilters ? filter.AttrFilters.Select(a => a.attr).ToList() : null;

            List<string> props = null;
            switch (cat)
            {
                case EntityCategory.Club:
                    props = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget", "IsWomenFootballRelated", "Gender" };
                    break;
                case EntityCategory.Competition:
                case EntityCategory.NationalTeam:
                    props = new List<string> { "UniqueId", "Name", "Reputation", "IsWomenFootballRelated", "Gender" };
                    break;
                case EntityCategory.Nation:
                    // [HIGH-5] NationReference does NOT accept "Reputation"
                    props = new List<string> { "UniqueId", "Name" };
                    break;
                default:
                    break;
            }

            var results = new string[count];
            int rem = count;

            Action finishScanIfReady = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    try
                    {
                        var valid = results.Where(x => x != null).ToList();
                        onDone($"{{\"type\":{MiniJson.Esc(RefKeyHelper.CategoryKindString(cat))},\"start\":{MiniJson.Num(startIdx)},\"count\":{MiniJson.Num(count)},\"items\":[{string.Join(",", valid)}]}}");
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                }
            };

            for (int i = 0; i < count; i++)
            {
                int slot = i;
                int dbIdx = startIdx + i;
                InteropReference r;
                try
                {
                    r = CreateDbRef(cat, dbIdx);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"RunScanInternal CreateDbRef({cat}, {dbIdx}) error: {ex.Message}");
                    finishScanIfReady();
                    continue;
                }

                if (cat == EntityCategory.Person)
                {
                    InspectPersonForScout(r, dbIdx, "", filter, currentGameDateIso, requestedAttrProps, null, (hit, _) =>
                    {
                        if (hit != null) results[slot] = hit.Json;
                        finishScanIfReady();
                    });
                    continue;
                }

                BindObjProps(r, props, 500, false, (vals, __) =>
                {
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

                        if (uid > 0 && !string.IsNullOrEmpty(name))
                        {
                            string refKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx);

                            if (cat == EntityCategory.Club)
                            {
                                bool isFemale = ResolveIsFemaleFromProps(vals, cat);
                                bool match = GenderFlagHelper.MatchesGenderFilter(isFemale, filter?.Gender)
                                    && (string.IsNullOrEmpty(q)
                                    || name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                    || uid.ToString(CultureInfo.InvariantCulture).Contains(q)
                                    || dbIdx.ToString(CultureInfo.InvariantCulture) == q);
                                if (match)
                                {
                                    long rep = TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0;
                                    long bal = TvToLongOrDyn(vals.GetValueOrDefault("OverallBalance")) ?? 0;
                                    long tb = TvToLongOrDyn(vals.GetValueOrDefault("TransferBudget")) ?? 0;
                                    results[slot] = $"{{\"index\":{MiniJson.Num(dbIdx)},\"kind\":\"club\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(rep)},\"balance\":{MiniJson.Num(bal)},\"transferBudget\":{MiniJson.Num(tb)},\"isFemale\":{(isFemale ? "true" : "false")}}}";
                                }
                            }
                            else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
                            {
                                bool isFemale = cat != EntityCategory.Nation && ResolveIsFemaleFromProps(vals, cat);
                                bool match = (cat == EntityCategory.Nation || GenderFlagHelper.MatchesGenderFilter(isFemale, filter?.Gender))
                                    && (string.IsNullOrEmpty(q)
                                    || name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                    || uid.ToString(CultureInfo.InvariantCulture).Contains(q)
                                    || dbIdx.ToString(CultureInfo.InvariantCulture) == q);
                                if (match)
                                {
                                    long rep = cat == EntityCategory.Nation ? 0 : (TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0);
                                    string kindStr = RefKeyHelper.CategoryKindString(cat);
                                    results[slot] = $"{{\"index\":{MiniJson.Num(dbIdx)},\"kind\":{MiniJson.Esc(kindStr)},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(rep)},\"isFemale\":{(isFemale ? "true" : "false")}}}";
                                }
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"RunScanInternal[{dbIdx}] error: {ex.Message}");
                    }
                    finally
                    {
                        finishScanIfReady();
                    }
                });
            }
        }

        // ==================== /api/scout (v5.3 Genie Scout Smart Discovery) ====================
        private void HandleSmartScout(ScoutFilterCriteria filter, int limitRaw, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"type\":\"person\",\"smart\":true,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"start\":0,\"count\":0,\"items\":[]}}");
                return;
            }

            int limit = SmartScoutHelper.ClampLimit(limitRaw);

            EnsureSaveGuidThen(
                () => EnsureContextRefsThen(() =>
                {
                    Action<string> runWithGameDate = currentGameDateIso =>
                    {
                        var sw = Stopwatch.StartNew();
                        bool hasAttrFilters = filter?.AttrFilters != null && filter.AttrFilters.Count > 0;
                        List<string> requestedAttrProps = hasAttrFilters ? filter.AttrFilters.Select(a => a.attr).ToList() : null;
                        int safePersonUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Person);
                        int safeClubUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Club);
                        bool isStaffRole = SmartScoutHelper.IsStaffRole(filter);

                        var stateLock = new object();
                        var seenUids = new HashSet<long>();
                        var hits = new List<(SmartScoutHit hit, InteropReference pref)>();
                        int totalScanned = 0;
                        int eliteClubsScanned = 0;
                        int bandsScanned = 0;
                        bool usedRamTurbo = false;
                        long ramScanMs = 0;
                        int finishedFlag = 0;

                        Func<long, bool> claimUid = uid =>
                        {
                            lock (stateLock) return seenUids.Add(uid);
                        };

                        Action<SmartScoutHit, InteropReference> recordHit = (hit, pref) =>
                        {
                            if (hit == null) return;
                            lock (stateLock) hits.Add((hit, pref));
                        };

                        Action<string> finishScout = errMsg =>
                        {
                            if (Interlocked.Exchange(ref finishedFlag, 1) != 0) return;
                            try
                            {
                                int scannedSnap = Volatile.Read(ref totalScanned);
                                int eliteSnap = Volatile.Read(ref eliteClubsScanned);
                                int bandsSnap = Volatile.Read(ref bandsScanned);
                                long elapsedSnap = sw.ElapsedMilliseconds;
                                string ramMeta = $"\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},\"ramScanMs\":{MiniJson.Num(ramScanMs)},\"elapsedMs\":{MiniJson.Num(elapsedSnap)}";
                                if (!string.IsNullOrEmpty(errMsg))
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errMsg)},\"type\":\"person\",\"smart\":true,{ramMeta},\"scanned\":{MiniJson.Num(scannedSnap)},\"eliteClubsScanned\":{MiniJson.Num(eliteSnap)},\"bandsScanned\":{MiniJson.Num(bandsSnap)},\"start\":0,\"count\":0,\"items\":[]}}");
                                    return;
                                }

                                List<(SmartScoutHit hit, InteropReference pref)> finalHits;
                                lock (stateLock)
                                {
                                    finalHits = new List<(SmartScoutHit hit, InteropReference pref)>(hits);
                                }
                                finalHits.Sort((a, b) => SmartScoutHelper.CompareScoutResults(a.hit, b.hit, filter));
                                if (finalHits.Count > limit)
                                    finalHits.RemoveRange(limit, finalHits.Count - limit);

                                var itemJsons = new List<string>(finalHits.Count);
                                for (int i = 0; i < finalHits.Count; i++)
                                {
                                    var item = finalHits[i];
                                    if (item.pref != null && !string.IsNullOrEmpty(item.hit.RefKey))
                                    {
                                        CacheEntity(item.hit.RefKey, item.pref);
                                        if (item.hit.Uid > 0) CacheEntity($"p_{MiniJson.Num(item.hit.Uid)}", item.pref);
                                    }
                                    itemJsons.Add(item.hit.Json);
                                }

                                onDone($"{{\"ok\":true,\"type\":\"person\",\"smart\":true,{ramMeta},\"scanned\":{MiniJson.Num(scannedSnap)},\"eliteClubsScanned\":{MiniJson.Num(eliteSnap)},\"bandsScanned\":{MiniJson.Num(bandsSnap)},\"start\":0,\"count\":{MiniJson.Num(itemJsons.Count)},\"items\":[{string.Join(",", itemJsons)}]}}");
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"type\":\"person\",\"smart\":true,\"ramTurbo\":false,\"ramScanMs\":0,\"elapsedMs\":0,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"start\":0,\"count\":0,\"items\":[]}}");
                            }
                        };

                        // Stage 1: Adaptive Multi-Band Person DB Scan
                        Action runStage1Adaptive = () =>
                        {
                            if (isCancelled != null && isCancelled())
                            {
                                finishScout("Request timed out");
                                return;
                            }
                            if (sw.ElapsedMilliseconds >= SmartScoutHelper.TotalSoftBudgetMs)
                            {
                                finishScout(null);
                                return;
                            }

                            int stage0HitsCount;
                            lock (stateLock) stage0HitsCount = hits.Count;
                            if (stage0HitsCount >= limit)
                            {
                                finishScout(null);
                                return;
                            }

                            int[] selectedAnchors = SmartScoutHelper.SelectProbeAnchors(filter);
                            var probeAnchors = new List<int>(selectedAnchors.Length);
                            for (int ai = 0; ai < selectedAnchors.Length; ai++)
                            {
                                int a = selectedAnchors[ai];
                                if (a >= 0 && a <= safePersonUpper) probeAnchors.Add(a);
                            }

                            var probeStatsArr = new BandProbeStats[probeAnchors.Count];
                            var probeTasks = new List<(int anchorSlot, int dbIdx)>(probeAnchors.Count * 2);
                            for (int ai = 0; ai < probeAnchors.Count; ai++)
                            {
                                int anchor = probeAnchors[ai];
                                int secondIdx = Math.Min(safePersonUpper, anchor + 17);
                                int samples = secondIdx != anchor ? 2 : 1;
                                probeStatsArr[ai] = new BandProbeStats
                                {
                                    Anchor = anchor,
                                    Samples = samples
                                };
                                probeTasks.Add((ai, anchor));
                                if (samples == 2) probeTasks.Add((ai, secondIdx));
                            }

                            var probeProps = isStaffRole
                                ? new List<string> { "UniqueId", "IsPlayer", "IsNonPlayer", "Age", "PlayerCurrentAbility", "NonPlayerCurrentAbility" }
                                : new List<string> { "UniqueId", "IsPlayer", "Age", "PlayerCurrentAbility" };

                            long probeMaxAge = filter?.MaxAge.HasValue == true
                                ? filter.MaxAge.Value
                                : ((filter?.MinGap.HasValue == true && filter.MinGap.Value >= 15) ? 23L : 42L);
                            long probeMinAge = filter?.MinAge ?? 0L;

                            var probeLock = new object();
                            int probeRem = probeTasks.Count;

                            Action startAdaptiveWaves = () =>
                            {
                                if (isCancelled != null && isCancelled())
                                {
                                    finishScout("Request timed out");
                                    return;
                                }
                                if (sw.ElapsedMilliseconds >= SmartScoutHelper.TotalSoftBudgetMs)
                                {
                                    finishScout(null);
                                    return;
                                }

                                int targetScanRows = SmartScoutHelper.ComputeTargetScanRows(filter);
                                List<int> scanIndices = SmartScoutHelper.BuildSmartScanIndices(
                                    probeStatsArr, filter, targetScanRows, safePersonUpper);

                                // Tiny custom save fallback (< 5,000 persons): if every player probe was empty, scan [0..400)
                                if (scanIndices.Count == 0 && !isStaffRole)
                                {
                                    bool anyValidProbe = false;
                                    for (int ai = 0; ai < probeStatsArr.Length; ai++)
                                    {
                                        if (probeStatsArr[ai].ValidRows > 0) { anyValidProbe = true; break; }
                                    }
                                    if (!anyValidProbe)
                                    {
                                        int fallbackCount = Math.Min(400, safePersonUpper + 1);
                                        for (int idx = 0; idx < fallbackCount; idx++)
                                            scanIndices.Add(idx);
                                    }
                                }

                                if (scanIndices.Count == 0)
                                {
                                    finishScout(null);
                                    return;
                                }

                                var touchedBands = new HashSet<int>();

                                Action<int> runAdaptiveWave = null;
                                runAdaptiveWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishScout("Request timed out");
                                        return;
                                    }
                                    if (waveOffset >= scanIndices.Count || sw.ElapsedMilliseconds >= SmartScoutHelper.TotalSoftBudgetMs)
                                    {
                                        finishScout(null);
                                        return;
                                    }
                                    if (touchedBands.Count >= SmartScoutHelper.MinBandsBeforeEarlyStop)
                                    {
                                        int curHits;
                                        lock (stateLock) curHits = hits.Count;
                                        if (curHits >= limit)
                                        {
                                            finishScout(null);
                                            return;
                                        }
                                    }

                                    int waveCount = Math.Min(SmartScoutHelper.WaveSize, scanIndices.Count - waveOffset);
                                    for (int wi = 0; wi < waveCount; wi++)
                                        touchedBands.Add(SmartScoutHelper.ResolveBandBucket(scanIndices[waveOffset + wi], isStaffRole));
                                    Volatile.Write(ref bandsScanned, touchedBands.Count);

                                    int waveRem = waveCount;
                                    Action finishSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                        {
                                            if (!usedRamTurbo)
                                                Interlocked.Add(ref totalScanned, waveCount);
                                            runAdaptiveWave(waveOffset + waveCount);
                                        }
                                    };

                                    for (int i = 0; i < waveCount; i++)
                                    {
                                        int dbIdx = scanIndices[waveOffset + i];
                                        InteropReference pref;
                                        try
                                        {
                                            pref = CreateDbRef(EntityCategory.Person, dbIdx);
                                        }
                                        catch
                                        {
                                            finishSlot();
                                            continue;
                                        }
                                        InspectPersonForScout(pref, dbIdx, "", filter, currentGameDateIso, requestedAttrProps, claimUid, (hit, hRef) =>
                                        {
                                            recordHit(hit, hRef);
                                            finishSlot();
                                        });
                                    }
                                };

                                runAdaptiveWave(0);
                            };

                            if (probeRem == 0)
                            {
                                startAdaptiveWaves();
                                return;
                            }

                            Action finishProbeSlot = () =>
                            {
                                if (Interlocked.Decrement(ref probeRem) == 0)
                                    startAdaptiveWaves();
                            };

                            for (int pi = 0; pi < probeTasks.Count; pi++)
                            {
                                int anchorSlot = probeTasks[pi].anchorSlot;
                                int pDbIdx = probeTasks[pi].dbIdx;
                                InteropReference pRef;
                                try
                                {
                                    pRef = CreateDbRef(EntityCategory.Person, pDbIdx);
                                }
                                catch
                                {
                                    finishProbeSlot();
                                    continue;
                                }

                                try
                                {
                                    BindObjPropsWithContext(pRef, probeProps, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (pv, ___) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                            if (uid > 0)
                                            {
                                                long age = TvToLong(pv.GetValueOrDefault("Age")) ?? 0;
                                                long pca = TvToLong(pv.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                bool hasIp = pv.TryGetValue("IsPlayer", out var ipTv) && ipTv != null && !ipTv.IsNull;
                                                bool isP = hasIp ? TvToBool(ipTv) : (pca > 0);
                                                bool isActivePlayer = isP && age >= SimilarityHelper.MinMaxAge && age <= 48 && pca > 0;
                                                bool isAgeMatch = isActivePlayer && age <= probeMaxAge && age >= probeMinAge;
                                                long nca = isStaffRole ? (TvToLong(pv.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0) : 0;

                                                lock (probeLock)
                                                {
                                                    var st = probeStatsArr[anchorSlot];
                                                    st.ValidRows++;
                                                    if (isActivePlayer) st.ActivePlayers++;
                                                    if (isAgeMatch) st.AgeMatches++;
                                                    if (isStaffRole)
                                                    {
                                                        if (nca > st.MaxCa) st.MaxCa = (int)nca;
                                                    }
                                                    else if (isActivePlayer && pca > st.MaxCa)
                                                    {
                                                        st.MaxCa = (int)pca;
                                                    }
                                                    probeStatsArr[anchorSlot] = st;
                                                }
                                            }
                                        }
                                        catch { }
                                        finally
                                        {
                                            finishProbeSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    finishProbeSlot();
                                }
                            }
                        };

                        // [v6.2.0] RAM Turbo 119k World Scanner Fast Path (100% world coverage in ~25ms + fast finalist hydration)
                        EnsureRamEngineReady();
                        if (_ramEngine.IsReady && string.IsNullOrWhiteSpace(filter?.Query))
                        {
                            bool hasSparseStage2Filter = filter != null && (
                                filter.FreeAgentOnly
                                || !string.IsNullOrWhiteSpace(filter.Nationality)
                                || !string.IsNullOrWhiteSpace(filter.Gender)
                                || filter.MaxWage.HasValue
                                || (filter.ContractExpiringMonths.HasValue && filter.ContractExpiringMonths.Value > 0));
                            bool hasAgeFilter = filter != null && (filter.MinAge.HasValue || filter.MaxAge.HasValue);
                            int ramPoolCap = hasSparseStage2Filter
                                ? Math.Max(limit * 6, 480)
                                : (hasAgeFilter ? Math.Max(limit * 5, 360) : Math.Max(limit * 2, 120));

                            var ramScan = RamTurboScanner.ScanSmartScoutCandidates(_ramEngine, filter, ramPoolCap);
                            if (ramScan.Ok && ramScan.TotalPeopleScanned > 0)
                            {
                                usedRamTurbo = true;
                                ramScanMs = ramScan.ElapsedMs;
                                Volatile.Write(ref totalScanned, ramScan.TotalPeopleScanned);

                                if (ramScan.Candidates.Count == 0)
                                {
                                    finishScout(null);
                                    return;
                                }

                                var ramCandidates = ramScan.Candidates;
                                Action<int> runRamHydrationWave = null;
                                runRamHydrationWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishScout("Request timed out");
                                        return;
                                    }

                                    int curHits;
                                    lock (stateLock) curHits = hits.Count;
                                    if (curHits >= limit)
                                    {
                                        finishScout(null);
                                        return;
                                    }

                                    if (waveOffset >= ramCandidates.Count || sw.ElapsedMilliseconds >= SmartScoutHelper.TotalSoftBudgetMs)
                                    {
                                        if (curHits < limit
                                            && (hasSparseStage2Filter || hasAgeFilter)
                                            && ramScan.MatchedBeforeCap > ramCandidates.Count
                                            && sw.ElapsedMilliseconds < SmartScoutHelper.TotalSoftBudgetMs - 1500)
                                        {
                                            runStage1Adaptive();
                                        }
                                        else
                                        {
                                            finishScout(null);
                                        }
                                        return;
                                    }

                                    int waveCount = Math.Min(SmartScoutHelper.WaveSize, ramCandidates.Count - waveOffset);
                                    int waveRem = waveCount;
                                    Action finishRamSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                            runRamHydrationWave(waveOffset + waveCount);
                                    };

                                    for (int i = 0; i < waveCount; i++)
                                    {
                                        int dbIdx = ramCandidates[waveOffset + i].DbIdx;
                                        InteropReference pref;
                                        try
                                        {
                                            pref = CreateDbRef(EntityCategory.Person, dbIdx);
                                        }
                                        catch
                                        {
                                            finishRamSlot();
                                            continue;
                                        }
                                        InspectPersonForScout(pref, dbIdx, "", filter, currentGameDateIso, requestedAttrProps, claimUid, (hit, hRef) =>
                                        {
                                            recordHit(hit, hRef);
                                            finishRamSlot();
                                        });
                                    }
                                };

                                runRamHydrationWave(0);
                                return;
                            }
                        }

                        if (!SmartScoutHelper.ShouldRunEliteClubStage(filter))
                        {
                            runStage1Adaptive();
                            return;
                        }

                        // Stage 0: Elite Clubs Roster Harvest (MainTeam.Players from top-reputation clubs)
                        int ownClubDbIdx = ExtractCategoryDbIndex(_cachedClubRef, EntityCategory.Club);
                        List<int> clubIndices = SimilarityHelper.BuildEliteClubProbeIndices(ownClubDbIdx, safeClubUpper);
                        var clubProbes = new List<(int dbIdx, InteropReference clubRef)>(clubIndices.Count + 1);
                        for (int ci = 0; ci < clubIndices.Count; ci++)
                        {
                            int cDbIdx = clubIndices[ci];
                            try { clubProbes.Add((cDbIdx, CreateDbRef(EntityCategory.Club, cDbIdx))); }
                            catch { }
                        }
                        if (_cachedClubRef != null && ownClubDbIdx < 0)
                            clubProbes.Add((-1, _cachedClubRef));

                        if (clubProbes.Count == 0)
                        {
                            runStage1Adaptive();
                            return;
                        }

                        var clubProbeProps = new List<string> { "UniqueId", "Name", "Reputation", "MainTeam" };
                        var clubLock = new object();
                        var seenClubUids = new HashSet<long>();
                        var probedClubs = new List<(long uid, int dbIdx, string name, long rep, InteropReference clubRef, InteropReference mainTeamRef)>();

                        Action harvestSelectedClubs = () =>
                        {
                            if (isCancelled != null && isCancelled())
                            {
                                finishScout("Request timed out");
                                return;
                            }

                            List<(long uid, int dbIdx, string name, long rep, InteropReference clubRef, InteropReference mainTeamRef)> selectedClubs;
                            lock (clubLock)
                            {
                                probedClubs.Sort((a, b) =>
                                {
                                    bool aElite = a.rep >= SmartScoutHelper.EliteClubMinReputation;
                                    bool bElite = b.rep >= SmartScoutHelper.EliteClubMinReputation;
                                    int cmp = bElite.CompareTo(aElite);
                                    if (cmp != 0) return cmp;
                                    cmp = b.rep.CompareTo(a.rep);
                                    if (cmp != 0) return cmp;
                                    return a.uid.CompareTo(b.uid);
                                });
                                int takeClubs = Math.Min(SmartScoutHelper.MaxEliteClubsToHarvest, probedClubs.Count);
                                selectedClubs = probedClubs.GetRange(0, takeClubs);
                            }

                            if (selectedClubs.Count == 0 || sw.ElapsedMilliseconds >= SmartScoutHelper.Stage0SoftBudgetMs)
                            {
                                runStage1Adaptive();
                                return;
                            }

                            var teamPlayersProps = new List<string> { "Players" };
                            var eliteLock = new object();
                            var seenEliteKeys = new HashSet<string>(StringComparer.Ordinal);
                            var elitePlayers = new List<(InteropReference pref, int dbIdx, string clubName)>(SmartScoutHelper.MaxElitePlayersToInspect);
                            int teamsRem = selectedClubs.Count;

                            Action startElitePlayerWaves = () =>
                            {
                                if (elitePlayers.Count == 0 || sw.ElapsedMilliseconds >= SmartScoutHelper.Stage0SoftBudgetMs)
                                {
                                    runStage1Adaptive();
                                    return;
                                }

                                Action<int> runElitePlayerWave = null;
                                runElitePlayerWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishScout("Request timed out");
                                        return;
                                    }
                                    if (waveOffset >= elitePlayers.Count || sw.ElapsedMilliseconds >= SmartScoutHelper.Stage0SoftBudgetMs)
                                    {
                                        runStage1Adaptive();
                                        return;
                                    }

                                    int waveCount = Math.Min(SmartScoutHelper.WaveSize, elitePlayers.Count - waveOffset);
                                    int waveRem = waveCount;

                                    Action finishEliteSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                        {
                                            Interlocked.Add(ref totalScanned, waveCount);
                                            runElitePlayerWave(waveOffset + waveCount);
                                        }
                                    };

                                    for (int ei = 0; ei < waveCount; ei++)
                                    {
                                        var ep = elitePlayers[waveOffset + ei];
                                        InspectPersonForScout(ep.pref, ep.dbIdx, ep.clubName, filter, currentGameDateIso, requestedAttrProps, claimUid, (hit, hRef) =>
                                        {
                                            recordHit(hit, hRef);
                                            finishEliteSlot();
                                        });
                                    }
                                };

                                runElitePlayerWave(0);
                            };

                            Action finishTeamSlot = () =>
                            {
                                if (Interlocked.Decrement(ref teamsRem) == 0)
                                    startElitePlayerWaves();
                            };

                            for (int si = 0; si < selectedClubs.Count; si++)
                            {
                                var sc = selectedClubs[si];
                                try
                                {
                                    BindObjPropsWithContext(sc.mainTeamRef, teamPlayersProps, 400, false, _cachedMgrRef, sc.mainTeamRef, sc.clubRef, (tVals, ___) =>
                                    {
                                        try
                                        {
                                            var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                            int pCount = list != null ? Math.Min(SmartScoutHelper.MaxElitePlayersPerClub, list.Count) : 0;
                                            if (pCount > 0) Interlocked.Increment(ref eliteClubsScanned);
                                            for (int pi = 0; pi < pCount; pi++)
                                            {
                                                InteropReference pref = null;
                                                try { pref = list[pi]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                if (pref == null) continue;

                                                int pDbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                string dedupKey = pDbIdx >= 0 ? $"i_{MiniJson.Num(pDbIdx)}" : SafePersistentId(pref);
                                                lock (eliteLock)
                                                {
                                                    if (elitePlayers.Count >= SmartScoutHelper.MaxElitePlayersToInspect) break;
                                                    if (!string.IsNullOrEmpty(dedupKey) && !seenEliteKeys.Add(dedupKey)) continue;
                                                    elitePlayers.Add((pref, pDbIdx, sc.name));
                                                }
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleSmartScout stage0 team[{sc.dbIdx}] error: {ex.Message}");
                                        }
                                        finally
                                        {
                                            finishTeamSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    finishTeamSlot();
                                }
                            }
                        };

                        Action<int> runClubProbeWave = null;
                        runClubProbeWave = cOffset =>
                        {
                            if (isCancelled != null && isCancelled())
                            {
                                finishScout("Request timed out");
                                return;
                            }
                            if (cOffset >= clubProbes.Count || sw.ElapsedMilliseconds >= SmartScoutHelper.Stage0SoftBudgetMs)
                            {
                                harvestSelectedClubs();
                                return;
                            }

                            int cWaveCount = Math.Min(SimilarityHelper.EliteClubProbeWaveSize, clubProbes.Count - cOffset);
                            int cWaveRem = cWaveCount;

                            Action finishClubProbeSlot = () =>
                            {
                                if (Interlocked.Decrement(ref cWaveRem) == 0)
                                    runClubProbeWave(cOffset + cWaveCount);
                            };

                            for (int ci = 0; ci < cWaveCount; ci++)
                            {
                                var cp = clubProbes[cOffset + ci];
                                try
                                {
                                    BindObjPropsWithContext(cp.clubRef, clubProbeProps, 320, false, _cachedMgrRef, _cachedTeamRef, cp.clubRef, (cv, ___) =>
                                    {
                                        try
                                        {
                                            long cUid = TvToLong(cv.GetValueOrDefault("UniqueId")) ?? 0;
                                            string cName = TvToStr(cv.GetValueOrDefault("Name"));
                                            long cRep = TvToLongOrDyn(cv.GetValueOrDefault("Reputation")) ?? 0;
                                            var mainTeam = cv.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                            if (mainTeam != null && (cUid > 0 || !string.IsNullOrEmpty(cName)))
                                            {
                                                lock (clubLock)
                                                {
                                                    if (cUid <= 0 || seenClubUids.Add(cUid))
                                                    {
                                                        probedClubs.Add((cUid, cp.dbIdx, cName ?? "", cRep, cp.clubRef, mainTeam));
                                                    }
                                                }
                                            }
                                        }
                                        catch { }
                                        finally
                                        {
                                            finishClubProbeSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    finishClubProbeSlot();
                                }
                            }
                        };

                        runClubProbeWave(0);
                    };

                    if (filter != null && filter.ContractExpiringMonths.HasValue && filter.ContractExpiringMonths.Value > 0)
                        EnsureGameDateIsoThen(gd => runWithGameDate(gd ?? ""));
                    else
                        runWithGameDate(_cachedGameDateIso ?? "");
                }),
                guidErr => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"type\":\"person\",\"smart\":true,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"start\":0,\"count\":0,\"items\":[]}}"));
        }
    }
}
