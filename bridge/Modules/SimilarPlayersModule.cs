using System;
using System.Collections.Concurrent;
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
    internal sealed class SimilarAttrMatch
    {
        public string Key;
        public int SourceVal;
        public int TargetVal;
    }

    internal struct BandProbeStats
    {
        public int Anchor;
        public int Samples;
        public int ValidRows;
        public int ActivePlayers;
        public int AgeMatches;
        public int MaxCa;
    }

    internal static class SimilarityHelper
    {
        public const int DefaultMaxAge = 23;
        public const int DefaultActiveMaxAge = 42;
        public const int MinMaxAge = 14;
        public const int MaxMaxAge = 55;
        public const int UnlimitedAge = 99;
        public const int MinValidContractYear = 2020;
        public const int MaxValidContractYear = 2100;
        public const int DefaultLimit = 15;
        public const int MaxLimit = 25;
        public const int DefaultScanLimit = 420;
        public const int MinScanLimit = 60;
        public const int MaxScanLimit = 900;
        public const int MaxPhase2Candidates = 60;
        public const int WaveSize = 60;
        public const int MaxContractCheckCandidates = 240;
        public const int ContractCheckWaveSize = 40;
        public const int ExpandedMaxRawRows = 2400;
        public const int EarlyStopWideCandidates = 240;
        public const int EarlyStopStandardCandidates = 90;
        public const int SmartEarlyStopStandardCandidates = 180;
        public const int TopMatchCount = 4;
        public const int EliteClubMinReputation = 6800;
        public const int MaxEliteClubsToHarvest = 14;
        public const int EliteClubProbeCount = 96;
        public const int EliteClubProbeWaveSize = 48;
        public const int MaxElitePlayersPerClub = 26;
        public const int MaxElitePlayersToInspect = 360;
        public const int Phase1SoftBudgetMs = 9500;
        public const int Stage0SoftBudgetMs = 4500;
        public const int AdaptiveChunkSize = 24;

        // Well-spread Person DB probe anchors spanning small to huge FM27 databases
        public static readonly int[] SmartProbeAnchors = new[]
        {
            5000, 10000, 16000, 22000, 28000, 35000, 42000, 50000,
            58000, 66000, 74000, 82000, 92000, 105000, 125000, 155000
        };

        // Verified 16 GK archetype attributes on FM.UI.PersonReference (ctx=[human])
        public static readonly string[] GkAttrKeys = new[]
        {
            "AttributeReflexes",
            "AttributeHandling",
            "AttributeOneOnOnes",
            "AttributeAerialReach",
            "AttributeCommandOfArea",
            "AttributeCommunication",
            "AttributeKicking",
            "AttributeThrowing",
            "AttributePositioning",
            "AttributeDecisions",
            "AttributeAnticipation",
            "AttributeConcentration",
            "AttributeAgility",
            "AttributeJumpingReach",
            "AttributeFirstTouch",
            "AttributePassing"
        };

        // Verified 16 Outfield archetype attributes on FM.UI.PersonReference (ctx=[human])
        public static readonly string[] OutfieldAttrKeys = new[]
        {
            "AttributeFinishing",
            "AttributeDribbling",
            "AttributePassing",
            "AttributeTechnique",
            "AttributeFirstTouch",
            "AttributeVision",
            "AttributeDecisions",
            "AttributeMovement",
            "AttributeAnticipation",
            "AttributeComposure",
            "AttributePace",
            "AttributeAcceleration",
            "AttributeStamina",
            "AttributeStrength",
            "AttributeTackling",
            "AttributeMarking"
        };

        public static int ClampMaxAge(int? raw)
        {
            if (!raw.HasValue) return DefaultMaxAge;
            if (raw.Value <= 0) return UnlimitedAge;
            if (raw.Value < MinMaxAge) return MinMaxAge;
            if (raw.Value > MaxMaxAge) return MaxMaxAge;
            return raw.Value;
        }

        public static int ClampMinPa(int? raw)
        {
            if (!raw.HasValue || raw.Value <= 0) return 0;
            return raw.Value > 200 ? 200 : raw.Value;
        }

        public static int ClampContractMonths(int? raw)
        {
            if (!raw.HasValue || raw.Value <= 0) return 0;
            return raw.Value > 120 ? 120 : raw.Value;
        }

        public static int ResolveEffectiveContractMonths(bool freeAgentOnly, int? contractMonthsRaw)
        {
            if (freeAgentOnly) return 0;
            return ClampContractMonths(contractMonthsRaw);
        }

        public static int ComputeMaxRawRows(int scanLimit, bool sourceIsGk, int contractMonths, bool freeAgentOnly)
        {
            int clamped = ClampScanLimit(scanLimit);
            if (sourceIsGk || contractMonths > 0 || freeAgentOnly)
            {
                int expanded = clamped * 4;
                return expanded > ExpandedMaxRawRows ? ExpandedMaxRawRows : expanded;
            }
            return clamped;
        }

        public static int ComputePhase1EarlyStopTarget(bool sourceIsGk, int contractMonths, bool freeAgentOnly)
        {
            if (sourceIsGk || contractMonths > 0)
                return EarlyStopWideCandidates;
            if (freeAgentOnly)
                return EarlyStopStandardCandidates;
            return 0;
        }

        public static int ClampLimit(int? raw)
        {
            int v = raw ?? DefaultLimit;
            if (v < 1) return 1;
            if (v > MaxLimit) return MaxLimit;
            return v;
        }

        public static int ClampScanLimit(int? raw)
        {
            int v = raw ?? DefaultScanLimit;
            if (v < MinScanLimit) return MinScanLimit;
            if (v > MaxScanLimit) return MaxScanLimit;
            return v;
        }

        private static string NormalizePositionText(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            string decomposed = raw.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(decomposed.Length);
            for (int i = 0; i < decomposed.Length; i++)
            {
                char ch = decomposed[i];
                if (ch == '\u0110' || ch == '\u0111') // Đ / đ
                {
                    sb.Append('D');
                    continue;
                }
                if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
                    continue;
                sb.Append(char.ToUpperInvariant(ch));
            }
            string text = sb.ToString();
            // Normalize multi-word Vietnamese position phrases to canonical prefixes
            text = text.Replace("THU MON", "GK")
                       .Replace("HAU VE CANH", "WB")
                       .Replace("HAU VE", "D")
                       .Replace("TIEN VE PHONG NGU", "DM")
                       .Replace("TIEN VE TAN CONG", "AM")
                       .Replace("TIEN VE", "M")
                       .Replace("TIEN DAO", "ST");
            return text;
        }

        private static List<string> SplitPositionClauses(string text)
        {
            var clauses = new List<string>();
            if (string.IsNullOrWhiteSpace(text)) return clauses;

            int depth = 0;
            int start = 0;
            for (int i = 0; i < text.Length; i++)
            {
                char ch = text[i];
                if (ch == '(')
                {
                    depth++;
                }
                else if (ch == ')' && depth > 0)
                {
                    depth--;
                    if (depth == 0)
                    {
                        string seg = text.Substring(start, i - start + 1).Trim(' ', '\t', ',', ';', '|', '/');
                        if (seg.Length > 0) clauses.Add(seg);
                        start = i + 1;
                    }
                }
                else if (depth == 0 && (ch == ',' || ch == ';' || ch == '|'))
                {
                    string seg = text.Substring(start, i - start).Trim(' ', '\t', ',', ';', '|', '/');
                    if (seg.Length > 0) clauses.Add(seg);
                    start = i + 1;
                }
            }

            if (start < text.Length)
            {
                string tail = text.Substring(start).Trim(' ', '\t', ',', ';', '|', '/');
                if (tail.Length > 0) clauses.Add(tail);
            }

            return clauses;
        }

        private static string NormalizePositionSides(string rawSides)
        {
            if (string.IsNullOrEmpty(rawSides)) return string.Empty;
            bool hasL = false, hasR = false, hasC = false;
            for (int i = 0; i < rawSides.Length; i++)
            {
                char c = rawSides[i];
                if (c == 'L' || c == 'T') hasL = true;
                else if (c == 'R' || c == 'P') hasR = true;
                else if (c == 'C' || c == 'G') hasC = true;
            }
            var sb = new StringBuilder(3);
            if (hasL) sb.Append('L');
            if (hasR) sb.Append('R');
            if (hasC) sb.Append('C');
            return sb.ToString();
        }

        public static HashSet<string> ExtractPositionTokens(string rawPos)
        {
            var tokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrWhiteSpace(rawPos)) return tokens;

            string normalized = NormalizePositionText(rawPos);
            List<string> clauses = SplitPositionClauses(normalized);
            for (int i = 0; i < clauses.Count; i++)
            {
                string clause = clauses[i];
                if (clause.Length == 0) continue;

                string sides = "";
                string basePart = clause;
                int openParen = clause.IndexOf('(');
                int closeParen = openParen >= 0 ? clause.IndexOf(')', openParen + 1) : -1;
                if (openParen >= 0 && closeParen > openParen)
                {
                    sides = NormalizePositionSides(clause.Substring(openParen + 1, closeParen - openParen - 1));
                    basePart = clause.Substring(0, openParen).Trim();
                }

                string[] roles = basePart.Split(new[] { '/', ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                for (int r = 0; r < roles.Length; r++)
                {
                    string role = roles[r].Trim().Trim('(', ')');
                    if (role.Length == 0) continue;

                    if (role == "GK" || role == "TM" || role == "GOALKEEPER") { tokens.Add("GK"); continue; }
                    if (role == "SW" || role == "LIB" || role == "LIBERO" || role == "SWEEPER") { tokens.Add("SW"); continue; }
                    if (role == "ST" || role == "STC" || role == "SC" || role == "FC" || role == "CF" || role == "FW" || role == "F" || role == "TD" || role == "STRIKER") { tokens.Add("ST"); continue; }
                    if (role == "DM" || role == "DMC" || role == "CDM" || role == "TVPN") { tokens.Add("DM"); continue; }
                    if (role == "DC" || role == "CB") { tokens.Add("DC"); continue; }
                    if (role == "DL" || role == "LB") { tokens.Add("DL"); continue; }
                    if (role == "DR" || role == "RB") { tokens.Add("DR"); continue; }
                    if (role == "WBL" || role == "LWB") { tokens.Add("WBL"); continue; }
                    if (role == "WBR" || role == "RWB") { tokens.Add("WBR"); continue; }
                    if (role == "MC" || role == "CM") { tokens.Add("MC"); continue; }
                    if (role == "ML" || role == "LM") { tokens.Add("ML"); continue; }
                    if (role == "MR" || role == "RM") { tokens.Add("MR"); continue; }
                    if (role == "AMC" || role == "CAM") { tokens.Add("AMC"); continue; }
                    if (role == "AML" || role == "LW") { tokens.Add("AML"); continue; }
                    if (role == "AMR" || role == "RW") { tokens.Add("AMR"); continue; }

                    // Map Vietnamese zone prefixes to canonical English prefixes
                    if (role == "HV") role = "D";
                    else if (role == "HVC") role = "WB";
                    else if (role == "TV") role = "M";
                    else if (role == "TVTC") role = "AM";

                    if (role == "D" || role == "WB" || role == "M" || role == "AM")
                    {
                        if (sides.Length > 0)
                        {
                            bool addedAny = false;
                            for (int sIdx = 0; sIdx < sides.Length; sIdx++)
                            {
                                char sc = sides[sIdx];
                                // Wing-back only exists on Left/Right flanks (never emit invalid "WBC")
                                if (role == "WB" && sc == 'C') continue;
                                if (sc == 'R' || sc == 'L' || sc == 'C')
                                {
                                    tokens.Add(role + sc);
                                    addedAny = true;
                                }
                            }
                            if (!addedAny)
                                tokens.Add(role);
                        }
                        else
                        {
                            tokens.Add(role);
                        }
                    }
                    else
                    {
                        tokens.Add(role);
                    }
                }
            }
            return tokens;
        }

        private static HashSet<string> ExtractZones(HashSet<string> tokens)
        {
            var zones = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var t in tokens)
            {
                switch (t.ToUpperInvariant())
                {
                    case "GK":
                        zones.Add("GK");
                        break;
                    case "SW":
                    case "D":
                    case "DC":
                    case "DL":
                    case "DR":
                        zones.Add("DEF");
                        break;
                    case "WB":
                    case "WBL":
                    case "WBR":
                        zones.Add("DEF");
                        zones.Add("MID");
                        break;
                    case "DM":
                    case "M":
                    case "MC":
                        zones.Add("MID");
                        break;
                    case "ML":
                    case "MR":
                    case "AM":
                    case "AMC":
                        zones.Add("MID");
                        zones.Add("ATT");
                        break;
                    case "AML":
                    case "AMR":
                    case "ST":
                        zones.Add("ATT");
                        break;
                }
            }
            return zones;
        }

        public static double ComputePositionCompatibility(string sourcePos, string targetPos)
        {
            var srcTokens = ExtractPositionTokens(sourcePos);
            var tgtTokens = ExtractPositionTokens(targetPos);
            if (srcTokens.Count == 0 || tgtTokens.Count == 0) return -1.0;

            foreach (var tok in srcTokens)
            {
                if (tgtTokens.Contains(tok)) return 1.0;
            }

            var srcZones = ExtractZones(srcTokens);
            var tgtZones = ExtractZones(tgtTokens);
            foreach (var z in srcZones)
            {
                if (tgtZones.Contains(z)) return 0.5;
            }

            return 0.0;
        }

        public static int ComputeSimilarity(
            int[] sourceVec,
            int[] targetVec,
            string sourcePos,
            string targetPos)
        {
            return ComputeSimilarity(sourceVec, targetVec, sourcePos, targetPos, null, out _);
        }

        public static int ComputeSimilarity(
            int[] sourceVec,
            int[] targetVec,
            string sourcePos,
            string targetPos,
            string[] attrKeys,
            out List<SimilarAttrMatch> topMatchingAttrs)
        {
            topMatchingAttrs = new List<SimilarAttrMatch>();
            if (sourceVec == null || targetVec == null || sourceVec.Length == 0 || sourceVec.Length != targetVec.Length)
                return 0;

            int n = sourceVec.Length;
            double dot = 0.0;
            double normA = 0.0;
            double normB = 0.0;
            double weightedDiffSum = 0.0;
            double weightSum = 0.0;

            var scoredAttrs = new List<(double score, int diff, int sVal, int tVal, int idx, string key)>(n);

            for (int i = 0; i < n; i++)
            {
                int sInt = sourceVec[i] < 0 ? 0 : (sourceVec[i] > 20 ? 20 : sourceVec[i]);
                int tInt = targetVec[i] < 0 ? 0 : (targetVec[i] > 20 ? 20 : targetVec[i]);
                double s = sInt;
                double t = tInt;

                dot += s * t;
                normA += s * s;
                normB += t * t;

                double w = 0.5 + (s / 20.0);
                weightedDiffSum += w * (Math.Abs(s - t) / 20.0);
                weightSum += w;

                if (sInt > 0 || tInt > 0)
                {
                    int diff = Math.Abs(sInt - tInt);
                    double attrScore = (20.0 - diff) * 1.5 + Math.Min(sInt, tInt);
                    string key = (attrKeys != null && i < attrKeys.Length && !string.IsNullOrEmpty(attrKeys[i]))
                        ? attrKeys[i]
                        : $"attr_{MiniJson.Num(i)}";
                    scoredAttrs.Add((attrScore, diff, sInt, tInt, i, key));
                }
            }

            if (normA <= 0.0 || normB <= 0.0 || weightSum <= 0.0)
                return 0;

            double cosSim = dot / (Math.Sqrt(normA) * Math.Sqrt(normB));
            if (cosSim < 0.0) cosSim = 0.0;
            if (cosSim > 1.0) cosSim = 1.0;

            double wL1Sim = 1.0 - (weightedDiffSum / weightSum);
            if (wL1Sim < 0.0) wL1Sim = 0.0;
            if (wL1Sim > 1.0) wL1Sim = 1.0;

            double rawBase = (0.35 * cosSim + 0.65 * wL1Sim) * (0.30 + 0.70 * wL1Sim);
            double pct = rawBase * 100.0;

            if (rawBase > 0.0001)
            {
                double posCompat = ComputePositionCompatibility(sourcePos, targetPos);
                if (posCompat >= 0.99) pct += 5.0;
                else if (posCompat >= 0.49) pct += 2.0;
                else if (posCompat >= 0.0) pct -= 5.0;
            }

            scoredAttrs.Sort((a, b) =>
            {
                int cmp = b.score.CompareTo(a.score);
                if (cmp != 0) return cmp;
                cmp = a.diff.CompareTo(b.diff);
                if (cmp != 0) return cmp;
                cmp = b.sVal.CompareTo(a.sVal);
                if (cmp != 0) return cmp;
                return a.idx.CompareTo(b.idx);
            });

            int take = Math.Min(TopMatchCount, scoredAttrs.Count);
            for (int i = 0; i < take; i++)
            {
                var it = scoredAttrs[i];
                topMatchingAttrs.Add(new SimilarAttrMatch
                {
                    Key = it.key,
                    SourceVal = it.sVal,
                    TargetVal = it.tVal
                });
            }

            int finalPct = (int)Math.Round(pct);
            if (finalPct < 0) return 0;
            if (finalPct > 100) return 100;
            return finalPct;
        }

        public static string SanitizeContractExpiry(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";

            string trimmed = MiniJson.CleanRichText(raw).Trim();
            if (trimmed.Length == 0
                || GameDateFormatHelper.IsRawRecordDump(trimmed)
                || DynamicValueHelper.IsRawTypeNameDump(trimmed)
                || trimmed.IndexOf("[%", StringComparison.Ordinal) >= 0)
            {
                return "";
            }

            if (GameDateFormatHelper.TryParseToIsoDate(trimmed, out string iso)
                && DateWriteHelper.TryParseIsoDate(iso, out int parsedYear, out _, out _, out _))
            {
                if (parsedYear < MinValidContractYear || parsedYear > MaxValidContractYear)
                    return "";
                return trimmed;
            }

            // Fallback: inspect any 4-digit year token (bounded by non-digits) so sentinel years outside
            // DateWriteHelper bounds (e.g. 0000/1899/2155) or partial strings like "Jun 1900" are sanitized.
            for (int i = 0; i <= trimmed.Length - 4; i++)
            {
                char c0 = trimmed[i];
                char c1 = trimmed[i + 1];
                char c2 = trimmed[i + 2];
                char c3 = trimmed[i + 3];
                bool isFourDigits = c0 >= '0' && c0 <= '9'
                    && c1 >= '0' && c1 <= '9'
                    && c2 >= '0' && c2 <= '9'
                    && c3 >= '0' && c3 <= '9';
                if (!isFourDigits) continue;

                bool prevIsDigit = i > 0 && trimmed[i - 1] >= '0' && trimmed[i - 1] <= '9';
                bool nextIsDigit = i + 4 < trimmed.Length && trimmed[i + 4] >= '0' && trimmed[i + 4] <= '9';
                if (prevIsDigit || nextIsDigit) continue;

                int tokenYear = (c0 - '0') * 1000 + (c1 - '0') * 100 + (c2 - '0') * 10 + (c3 - '0');
                if (tokenYear < MinValidContractYear || tokenYear > MaxValidContractYear)
                    return "";
                return trimmed;
            }

            return trimmed;
        }

        public static int ResolveEffectiveMaxAge(int? maxAgeRaw, long sourceAge)
        {
            if (maxAgeRaw.HasValue && maxAgeRaw.Value <= 0)
            {
                long cappedSourcePlus = sourceAge + 4L;
                if (cappedSourcePlus < 0L) cappedSourcePlus = 0L;
                if (cappedSourcePlus > MaxMaxAge) cappedSourcePlus = MaxMaxAge;
                return Math.Max(DefaultActiveMaxAge, (int)cappedSourcePlus);
            }
            return ClampMaxAge(maxAgeRaw);
        }

        public static double ComputePhase1Priority(double posCompat, long effPa, long ca, long sourceCa)
        {
            double posBonus = posCompat >= 0.99 ? 55.0 : (posCompat >= 0.49 ? 25.0 : 0.0);
            long safePa = effPa > 0 ? effPa : 0;
            long safeCa = ca > 0 ? ca : 0;
            double abilityScore = safePa * 0.65 + safeCa * 0.35;
            double closenessBonus = (sourceCa > 0 && safeCa > 0)
                ? Math.Max(0.0, 20.0 - Math.Abs(sourceCa - safeCa) * 0.25)
                : 0.0;
            return posBonus + abilityScore + closenessBonus;
        }

        public static int ComputeSmartScanTargetRows(int scanLimit, bool sourceIsGk, int contractMonths, bool freeAgentOnly, int minPa)
        {
            int clamped = ClampScanLimit(scanLimit);
            if (sourceIsGk || contractMonths > 0 || freeAgentOnly)
            {
                int expanded = clamped * 3;
                if (expanded < 1080) expanded = 1080;
                if (expanded > 1500) expanded = 1500;
                return expanded;
            }
            if (minPa >= 160)
            {
                int expanded = clamped * 2;
                if (expanded < 780) expanded = 780;
                if (expanded > 1200) expanded = 1200;
                return expanded;
            }
            int std = clamped < 600 ? 600 : clamped;
            return std > 1200 ? 1200 : std;
        }

        public static int ResolveBandBucket(int dbIdx)
        {
            if (dbIdx < SmartProbeAnchors[0]) return 0;
            int bucket = SmartProbeAnchors[0];
            for (int i = 0; i < SmartProbeAnchors.Length; i++)
            {
                if (SmartProbeAnchors[i] <= dbIdx)
                    bucket = SmartProbeAnchors[i];
                else
                    break;
            }
            return bucket;
        }

        private sealed class AdaptiveBandCursor
        {
            public int Anchor;
            public double Score;
            public int ActivePlayers;
            public int AgeMatches;
            public int MaxCa;
            public int Quota;
            public int Emitted;
            public int NextFwd;
            public int NextBack;
            public int MinBack;
            public int ChunkSize;
        }

        public static List<int> BuildAdaptiveScanIndices(
            IList<BandProbeStats> probes,
            int srcDbIdx,
            int maxAge,
            int targetCount,
            int maxDbIndex)
        {
            var result = new List<int>();
            if (targetCount <= 0 || maxDbIndex < 0) return result;

            int desired = targetCount > maxDbIndex + 1 ? maxDbIndex + 1 : targetCount;
            result.Capacity = desired;

            bool hasHighBand = false;
            bool hasActiveLowBand = false;
            var byAnchor = new Dictionary<int, BandProbeStats>();

            if (probes != null)
            {
                for (int i = 0; i < probes.Count; i++)
                {
                    var p = probes[i];
                    if (p.Anchor < 0 || p.Anchor > maxDbIndex || p.ValidRows <= 0) continue;

                    if (p.Anchor >= 5000) hasHighBand = true;
                    if (p.Anchor < 5000 && p.ActivePlayers > 0) hasActiveLowBand = true;

                    if (byAnchor.TryGetValue(p.Anchor, out var existing))
                    {
                        existing.Samples += p.Samples;
                        existing.ValidRows += p.ValidRows;
                        existing.ActivePlayers += p.ActivePlayers;
                        existing.AgeMatches += p.AgeMatches;
                        if (p.MaxCa > existing.MaxCa) existing.MaxCa = p.MaxCa;
                        byAnchor[p.Anchor] = existing;
                    }
                    else
                    {
                        byAnchor[p.Anchor] = p;
                    }
                }
            }

            // Tiny custom save fallback (< 5,000 persons): cleanly scan [0..desired)
            if (!hasHighBand)
            {
                for (int i = 0; i < desired; i++)
                    result.Add(i);
                return result;
            }

            bool anyActiveBand = false;
            bool anyAgeMatchBand = false;
            foreach (var kv in byAnchor)
            {
                if (kv.Value.ActivePlayers > 0) anyActiveBand = true;
                if (kv.Value.AgeMatches > 0) anyAgeMatchBand = true;
            }

            var cursors = new List<AdaptiveBandCursor>(byAnchor.Count);
            bool preferYoung = maxAge > 0 && maxAge <= 23;

            foreach (var kv in byAnchor)
            {
                var p = kv.Value;
                if (anyActiveBand && p.ActivePlayers <= 0) continue;
                if (!anyActiveBand && p.Anchor < 5000) continue;

                double denom = Math.Max(1, p.Samples > 0 ? p.Samples : p.ValidRows);
                double activeRate = (double)p.ActivePlayers / denom;
                double ageMatchRate = (double)p.AgeMatches / denom;
                double score;

                if (p.ActivePlayers > 0)
                {
                    score = p.ActivePlayers * 35.0
                        + activeRate * 40.0
                        + p.AgeMatches * 45.0
                        + ageMatchRate * 50.0
                        + Math.Min(200, Math.Max(0, p.MaxCa)) * 0.30;

                    if (preferYoung)
                    {
                        if (p.Anchor >= 42000 && p.Anchor <= 82000) score += 70.0;
                        else if (p.Anchor >= 28000 && p.Anchor < 42000) score += 15.0;
                        else if (p.Anchor < 16000) score -= 25.0;
                    }
                    else
                    {
                        if (p.Anchor >= 16000 && p.Anchor <= 82000) score += 25.0;
                        else if (p.Anchor >= 5000 && p.Anchor < 16000) score += 10.0;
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

                cursors.Add(new AdaptiveBandCursor
                {
                    Anchor = p.Anchor,
                    Score = score,
                    ActivePlayers = p.ActivePlayers,
                    AgeMatches = p.AgeMatches,
                    MaxCa = p.MaxCa,
                    NextFwd = p.Anchor,
                    NextBack = p.Anchor - 1,
                    MinBack = p.Anchor >= 5000 ? Math.Max(5000, p.Anchor - 2000) : Math.Max(0, p.Anchor - 500),
                    ChunkSize = AdaptiveChunkSize
                });
            }

            cursors.Sort((a, b) =>
            {
                int cmp = b.Score.CompareTo(a.Score);
                if (cmp != 0) return cmp;
                cmp = b.AgeMatches.CompareTo(a.AgeMatches);
                if (cmp != 0) return cmp;
                cmp = b.ActivePlayers.CompareTo(a.ActivePlayers);
                if (cmp != 0) return cmp;
                cmp = b.MaxCa.CompareTo(a.MaxCa);
                if (cmp != 0) return cmp;
                return a.Anchor.CompareTo(b.Anchor);
            });

            if (cursors.Count > 10)
                cursors.RemoveRange(10, cursors.Count - 10);

            var used = new HashSet<int>();

            // Compact neighborhood around srcDbIdx (skip retired 0..4999 unless an active low probe exists)
            bool allowSrcNeighborhood = srcDbIdx >= 1000
                && srcDbIdx <= maxDbIndex
                && (srcDbIdx >= 5000 || hasActiveLowBand);
            if (allowSrcNeighborhood)
            {
                int srcBudget = Math.Min(32, Math.Max(8, desired / 10));
                int maxSrcShare = desired / 3;
                if (srcBudget > maxSrcShare) srcBudget = maxSrcShare;
                int minFloor = srcDbIdx >= 5000 ? 5000 : 0;

                int addedSrc = 0;
                for (int d = 1; addedSrc < srcBudget && d <= 200; d++)
                {
                    int up = srcDbIdx + d;
                    if (up <= maxDbIndex && used.Add(up))
                    {
                        result.Add(up);
                        addedSrc++;
                        if (addedSrc >= srcBudget || result.Count >= desired) break;
                    }
                    int dn = srcDbIdx - d;
                    if (dn >= minFloor && used.Add(dn))
                    {
                        result.Add(dn);
                        addedSrc++;
                        if (addedSrc >= srcBudget || result.Count >= desired) break;
                    }
                }
            }

            int remainingForBands = desired - result.Count;
            if (remainingForBands > 0 && cursors.Count > 0)
            {
                double totalWeight = 0.0;
                var weights = new double[cursors.Count];
                for (int i = 0; i < cursors.Count; i++)
                {
                    var c = cursors[i];
                    double w = c.Score;
                    if (preferYoung && anyAgeMatchBand)
                    {
                        if (c.AgeMatches > 0) w *= 2.5;
                        else w *= 0.35;
                    }
                    weights[i] = w;
                    totalWeight += w;
                    c.ChunkSize = i < 2 ? 28 : 22;
                }

                int assigned = 0;
                for (int i = 0; i < cursors.Count; i++)
                {
                    int q = totalWeight > 0.0
                        ? (int)Math.Floor(remainingForBands * (weights[i] / totalWeight))
                        : (remainingForBands / cursors.Count);
                    if (q < 1 && assigned < remainingForBands) q = 1;
                    cursors[i].Quota = q;
                    assigned += q;
                }

                int leftover = remainingForBands - assigned;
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

                // Interleaved round-robin across top-ranked bands in compact mini-chunks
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
                            if (c.NextFwd <= maxDbIndex)
                                candidate = c.NextFwd++;
                            else if (c.NextBack >= c.MinBack)
                                candidate = c.NextBack--;
                            else
                                break;

                            if (used.Add(candidate))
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

                // Backfill from active cursors if any top cursor hit maxDbIndex before filling its quota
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
                            if (c.NextFwd <= maxDbIndex)
                                candidate = c.NextFwd++;
                            else if (c.NextBack >= c.MinBack)
                                candidate = c.NextBack--;
                            else
                                break;

                            if (used.Add(candidate))
                            {
                                result.Add(candidate);
                                taken++;
                                progressed = true;
                            }
                        }
                    }
                    if (!progressed) break;
                }
            }

            // Final safety fill if maxDbIndex is very small and all band cursors exhausted
            if (result.Count < desired)
            {
                int floor = hasHighBand && maxDbIndex - 5000 + 1 >= desired ? 5000 : 0;
                for (int idx = floor; idx <= maxDbIndex && result.Count < desired; idx++)
                {
                    if (used.Add(idx)) result.Add(idx);
                }
                for (int idx = 0; idx < floor && result.Count < desired; idx++)
                {
                    if (used.Add(idx)) result.Add(idx);
                }
            }

            return result;
        }

        public static List<int> BuildEliteClubProbeIndices(int ownClubDbIdx, int maxDbIndex)
        {
            var result = new List<int>(EliteClubProbeCount);
            if (maxDbIndex < 0) return result;

            int cap = Math.Min(EliteClubProbeCount, maxDbIndex + 1);
            var seen = new HashSet<int>();

            void TryAdd(int idx)
            {
                if (result.Count < cap && idx >= 0 && idx <= maxDbIndex && seen.Add(idx))
                    result.Add(idx);
            }

            // 1. Dense neighborhood around ownClubDbIdx (±20) — FM groups top-division clubs densely by nation/league
            if (ownClubDbIdx >= 0 && ownClubDbIdx <= maxDbIndex)
            {
                TryAdd(ownClubDbIdx);
                for (int d = 1; d <= 20 && result.Count < cap; d++)
                {
                    TryAdd(ownClubDbIdx - d);
                    TryAdd(ownClubDbIdx + d);
                }
            }

            // 2. Deterministic spread stride samples across 0..2800 (classic European top-league club range in FM27)
            int upper = Math.Min(2800, maxDbIndex);
            int remaining = cap - result.Count;
            if (remaining > 0)
            {
                if (upper + 1 <= cap)
                {
                    for (int i = 0; i <= upper && result.Count < cap; i++)
                        TryAdd(i);
                }
                else
                {
                    for (int k = 0; k < remaining && result.Count < cap; k++)
                    {
                        int idx = remaining <= 1 ? 0 : (int)((long)k * upper / (remaining - 1));
                        TryAdd(idx);
                    }

                    // Offset passes to cleanly top up to cap if spread samples collided with ownClubDbIdx ±20
                    int[] offsets = new[] { 1, 7, 13, 3, 19 };
                    for (int oi = 0; oi < offsets.Length && result.Count < cap; oi++)
                    {
                        int off = offsets[oi];
                        for (int k = 0; k < remaining && result.Count < cap; k++)
                        {
                            int baseIdx = remaining <= 1 ? 0 : (int)((long)k * upper / (remaining - 1));
                            int idx = (baseIdx + off) % (upper + 1);
                            TryAdd(idx);
                        }
                    }

                    for (int i = 0; i <= upper && result.Count < cap; i++)
                        TryAdd(i);
                }
            }

            return result;
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class SimilarCandidate
        {
            public int DbIdx;
            public InteropReference PersonRef;
            public string RefKey;
            public long Uid;
            public string Name;
            public long Age;
            public bool IsFemale;
            public string Position;
            public string Nationality;
            public long Ca;
            public long Pa;
            public long EffectivePa;
            public long Wage;
            public string ValueRange;
            public InteropReference ClubRef;
            public InteropReference ContractRef;
            public double PosCompat;
            public double RamSimilarityScore = -1.0;
            // Phase 2 fields
            public string ClubName = "";
            public string ContractExpiry = "";
            public int SimilarityPct;
            public List<SimilarAttrMatch> TopMatchingAttrs;
            public bool ContractChecked;
            public bool PassedContractFilter = true;
        }

        // ==================== /api/similar (v5.2 Smart Discovery + Elite Clubs + Multi-Band Similar Players) ====================
        private void HandleSimilar(
            string refKey,
            int? maxAgeRaw,
            int? minPaRaw,
            bool freeAgentOnly,
            int? contractMonthsRaw,
            int? limitRaw,
            int? scanLimitRaw,
            int? startIdxRaw,
            string genderFilter,
            Func<bool> isCancelled,
            Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}}");
                return;
            }
            if (string.IsNullOrWhiteSpace(refKey))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'refKey' query parameter\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                return;
            }

            int minPa = SimilarityHelper.ClampMinPa(minPaRaw);
            int contractMonths = SimilarityHelper.ResolveEffectiveContractMonths(freeAgentOnly, contractMonthsRaw);
            int limit = SimilarityHelper.ClampLimit(limitRaw);
            int scanLimit = SimilarityHelper.ClampScanLimit(scanLimitRaw);
            bool smartDiscovery = !startIdxRaw.HasValue || startIdxRaw.Value <= 0;
            int startIdx = startIdxRaw.HasValue ? Math.Max(0, Math.Min(startIdxRaw.Value, RefKeyHelper.MaxDbIndex)) : 0;

            EnsureSaveGuidThen(
                () => EnsureContextRefsThen(() =>
                {
                    Action<string> runWithGameDate = gameDateIso =>
                    {
                        ResolveEntity("person", refKey, (sourceRef, rErr) =>
                        {
                            if (sourceRef == null)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? $"Person not found: '{refKey}'")},\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}}");
                                return;
                            }
                            CaptureSaveGuid(sourceRef);

                            var srcMetaProps = new List<string>
                            {
                                "UniqueId", "Name", "NameSortOrder", "Age",
                                "IsGoalkeeper", "IsPersonFemale", "PositionCombinedString", "NaturalPositionShortString",
                                "PlayerCurrentAbility", "PlayerPotentialAbility", "ContractClub"
                            };

                            BindObjPropsWithContext(sourceRef, srcMetaProps, 500, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (srcMeta, _) =>
                            {
                                try
                                {
                                    long srcUid = TvToLong(srcMeta.GetValueOrDefault("UniqueId")) ?? 0;
                                    int srcDbIdx = ExtractCategoryDbIndex(sourceRef, EntityCategory.Person);
                                    string srcRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, srcUid, srcDbIdx, refKey.Trim());
                                    CacheEntity(srcRefKey, sourceRef);
                                    if (srcUid > 0) CacheEntity($"p_{MiniJson.Num(srcUid)}", sourceRef);

                                    string srcName = TvToStr(srcMeta.GetValueOrDefault("Name"));
                                    if (string.IsNullOrEmpty(srcName)) srcName = TvToStr(srcMeta.GetValueOrDefault("NameSortOrder"));
                                    long srcAge = TvToLong(srcMeta.GetValueOrDefault("Age")) ?? 0;
                                    bool srcIsGk = TvToBool(srcMeta.GetValueOrDefault("IsGoalkeeper"));
                                    bool srcIsFemale = TvToBool(srcMeta.GetValueOrDefault("IsPersonFemale"));
                                    string srcPos = TvToStr(srcMeta.GetValueOrDefault("PositionCombinedString"));
                                    if (string.IsNullOrEmpty(srcPos)) srcPos = TvToStr(srcMeta.GetValueOrDefault("NaturalPositionShortString"));
                                    long srcCa = TvToLong(srcMeta.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                    long srcPa = TvToLong(srcMeta.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                    var srcClubRef = srcMeta.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                    int effectiveMaxAge = SimilarityHelper.ResolveEffectiveMaxAge(maxAgeRaw, srcAge);

                                    string[] attrKeys = srcIsGk ? SimilarityHelper.GkAttrKeys : SimilarityHelper.OutfieldAttrKeys;
                                    var attrProps = new List<string>(attrKeys);

                                    string sourceJson = $"{{\"refKey\":{MiniJson.Esc(srcRefKey)},\"uid\":{MiniJson.Num(srcUid)},\"name\":{MiniJson.Esc(srcName)},\"age\":{MiniJson.Num(srcAge)},\"position\":{MiniJson.Esc(srcPos)},\"isGoalkeeper\":{(srcIsGk ? "true" : "false")},\"isFemale\":{(srcIsFemale ? "true" : "false")},\"ca\":{MiniJson.Num(srcCa)},\"pa\":{MiniJson.Num(srcPa)}}}";

                                    // Step 2: Read source's 16 archetype attributes (ctx=[human])
                                    BindObjPropsWithContext(sourceRef, attrProps, 450, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (srcAttrVals, __) =>
                                    {
                                        try
                                        {
                                            var sourceVec = new int[attrKeys.Length];
                                            for (int ai = 0; ai < attrKeys.Length; ai++)
                                            {
                                                var atv = srcAttrVals.GetValueOrDefault(attrKeys[ai]);
                                                sourceVec[ai] = CoachingAttrHelper.ClampAttr(TvToAttrInt(atv) ?? TvToLongOrDyn(atv));
                                            }

                                            var sw = Stopwatch.StartNew();

                                            var phase1Props = new List<string>
                                            {
                                                "UniqueId", "Name", "NameSortOrder", "Age",
                                                "IsPlayer", "IsGoalkeeper", "IsPersonFemale", "IsUnemployed",
                                                "PositionCombinedString", "NaturalPositionShortString",
                                                "PlayerCurrentAbility", "PlayerPotentialAbility",
                                                "NationalityText", "ContextContractWeeklyWage",
                                                "TransferValueRange", "ContractClub", "FullContract"
                                            };

                                            var candLock = new object();
                                            var seenUids = new HashSet<long>();
                                            var phase1Candidates = new List<SimilarCandidate>();
                                            int totalScanned = 0;
                                            int eliteClubsScanned = 0;
                                            int bandsScanned = 0;
                                            bool usedRamTurbo = false;
                                            long ramScanMs = 0;
                                            Dictionary<int, double> ramScoreByDbIdx = null;

                                            Comparison<SimilarCandidate> comparePhase1 = (a, b) =>
                                            {
                                                if (a.RamSimilarityScore >= 0.0 || b.RamSimilarityScore >= 0.0)
                                                {
                                                    int ramCmp = b.RamSimilarityScore.CompareTo(a.RamSimilarityScore);
                                                    if (ramCmp != 0) return ramCmp;
                                                }
                                                double scoreA = SimilarityHelper.ComputePhase1Priority(a.PosCompat, a.EffectivePa, a.Ca, srcCa);
                                                double scoreB = SimilarityHelper.ComputePhase1Priority(b.PosCompat, b.EffectivePa, b.Ca, srcCa);
                                                int cmp = scoreB.CompareTo(scoreA);
                                                if (cmp != 0) return cmp;
                                                cmp = b.Ca.CompareTo(a.Ca);
                                                if (cmp != 0) return cmp;
                                                return a.Uid.CompareTo(b.Uid);
                                            };

                                            Action<List<SimilarCandidate>> runPhase2 = candidates =>
                                            {
                                                if (isCancelled != null && isCancelled())
                                                {
                                                    onDone("{\"ok\":false,\"error\":\"Request timed out\",\"ramTurbo\":false,\"ramScanMs\":0,\"elapsedMs\":0,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                    return;
                                                }

                                                candidates.Sort(comparePhase1);
                                                int cap = Math.Min(SimilarityHelper.MaxPhase2Candidates, candidates.Count);
                                                var shortlist = candidates.GetRange(0, cap);
                                                int scannedSnapshot = Volatile.Read(ref totalScanned);
                                                int eliteClubsSnapshot = Volatile.Read(ref eliteClubsScanned);

                                                if (shortlist.Count == 0)
                                                {
                                                    onDone($"{{\"ok\":true,\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},\"ramScanMs\":{MiniJson.Num(ramScanMs)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"source\":{sourceJson},\"scanned\":{MiniJson.Num(scannedSnapshot)},\"eliteClubsScanned\":{MiniJson.Num(eliteClubsSnapshot)},\"bandsScanned\":{MiniJson.Num(bandsScanned)},\"count\":0,\"matches\":[]}}");
                                                    return;
                                                }

                                                int p2Rem = shortlist.Count;
                                                var cProps = contractMonths > 0
                                                    ? new List<string> { "EndDate", "EndDateShortText", "IsContractExpiringSoon" }
                                                    : new List<string> { "EndDateShortText", "EndDate" };

                                                Action finishPhase2IfDone = () =>
                                                {
                                                    if (Interlocked.Decrement(ref p2Rem) != 0) return;

                                                    var ranked = shortlist
                                                        .Where(c => c.PassedContractFilter && c.SimilarityPct > 0)
                                                        .OrderByDescending(c => c.SimilarityPct)
                                                        .ThenByDescending(c => c.EffectivePa)
                                                        .ThenByDescending(c => c.Ca)
                                                        .ThenBy(c => c.Uid)
                                                        .Take(limit)
                                                        .ToList();

                                                    var matchJsons = new List<string>(ranked.Count);
                                                    for (int ri = 0; ri < ranked.Count; ri++)
                                                    {
                                                        var m = ranked[ri];
                                                        CacheEntity(m.RefKey, m.PersonRef);
                                                        if (m.Uid > 0) CacheEntity($"p_{MiniJson.Num(m.Uid)}", m.PersonRef);
                                                        string cleanExpiry = SimilarityHelper.SanitizeContractExpiry(m.ContractExpiry);

                                                        var msb = new StringBuilder(384);
                                                        msb.Append("{");
                                                        msb.Append($"\"refKey\":{MiniJson.Esc(m.RefKey)},");
                                                        msb.Append($"\"uid\":{MiniJson.Num(m.Uid)},");
                                                        msb.Append($"\"name\":{MiniJson.Esc(m.Name)},");
                                                        msb.Append($"\"age\":{MiniJson.Num(m.Age)},");
                                                        msb.Append($"\"isFemale\":{(m.IsFemale ? "true" : "false")},");
                                                        msb.Append($"\"position\":{MiniJson.Esc(m.Position)},");
                                                        msb.Append($"\"nationality\":{MiniJson.Esc(m.Nationality)},");
                                                        msb.Append($"\"clubName\":{MiniJson.Esc(m.ClubName ?? "")},");
                                                        msb.Append($"\"ca\":{MiniJson.Num(m.Ca)},");
                                                        msb.Append($"\"pa\":{MiniJson.Num(m.Pa)},");
                                                        msb.Append($"\"wage\":{MiniJson.Num(m.Wage)},");
                                                        msb.Append($"\"value\":{MiniJson.Esc(m.ValueRange ?? "")},");
                                                        msb.Append($"\"contractExpiry\":{MiniJson.Esc(cleanExpiry)},");
                                                        msb.Append($"\"similarityPct\":{MiniJson.Num(m.SimilarityPct)},");
                                                        msb.Append("\"topMatchingAttrs\":[");
                                                        if (m.TopMatchingAttrs != null)
                                                        {
                                                            for (int ti = 0; ti < m.TopMatchingAttrs.Count; ti++)
                                                            {
                                                                if (ti > 0) msb.Append(",");
                                                                var ta = m.TopMatchingAttrs[ti];
                                                                msb.Append($"{{\"key\":{MiniJson.Esc(ta.Key)},\"sourceVal\":{MiniJson.Num(ta.SourceVal)},\"targetVal\":{MiniJson.Num(ta.TargetVal)}}}");
                                                            }
                                                        }
                                                        msb.Append("]}");
                                                        matchJsons.Add(msb.ToString());
                                                    }

                                                    onDone($"{{\"ok\":true,\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},\"ramScanMs\":{MiniJson.Num(ramScanMs)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"source\":{sourceJson},\"scanned\":{MiniJson.Num(scannedSnapshot)},\"eliteClubsScanned\":{MiniJson.Num(eliteClubsSnapshot)},\"bandsScanned\":{MiniJson.Num(bandsScanned)},\"count\":{MiniJson.Num(matchJsons.Count)},\"matches\":[{string.Join(",", matchJsons)}]}}");
                                                };

                                                for (int ci = 0; ci < shortlist.Count; ci++)
                                                {
                                                    var cand = shortlist[ci];
                                                    bool needContractBind = cand.ContractRef != null && !cand.ContractChecked;
                                                    int subPending = 1 + (cand.ClubRef != null ? 1 : 0) + (needContractBind ? 1 : 0);
                                                    var candVec = new int[attrKeys.Length];
                                                    bool expiringSoon = false;
                                                    bool wasBogusSentinel = false;
                                                    string contractIso = "";

                                                    Action candSubDone = () =>
                                                    {
                                                        if (Interlocked.Decrement(ref subPending) != 0) return;
                                                        try
                                                        {
                                                            cand.ContractExpiry = SimilarityHelper.SanitizeContractExpiry(cand.ContractExpiry);
                                                            if (contractMonths > 0 && !cand.ContractChecked)
                                                            {
                                                                string dateForFilter = SimilarityHelper.SanitizeContractExpiry(
                                                                    !string.IsNullOrEmpty(contractIso) ? contractIso : cand.ContractExpiry);
                                                                cand.PassedContractFilter = !wasBogusSentinel && ScoutFilterHelper.IsContractExpiringWithinMonths(
                                                                    dateForFilter,
                                                                    expiringSoon,
                                                                    gameDateIso,
                                                                    contractMonths);
                                                                cand.ContractChecked = true;
                                                            }
                                                            if (cand.PassedContractFilter)
                                                            {
                                                                cand.SimilarityPct = SimilarityHelper.ComputeSimilarity(
                                                                    sourceVec,
                                                                    candVec,
                                                                    srcPos,
                                                                    cand.Position,
                                                                    attrKeys,
                                                                    out var topAttrs);
                                                                cand.TopMatchingAttrs = topAttrs;
                                                            }
                                                        }
                                                        catch (Exception ex)
                                                        {
                                                            Plugin.WriteLog($"HandleSimilar phase2[{cand.DbIdx}] error: {ex.Message}");
                                                            cand.PassedContractFilter = false;
                                                        }
                                                        finally
                                                        {
                                                            finishPhase2IfDone();
                                                        }
                                                    };

                                                    // Bind candidate's 16 archetype attributes (ctx=[human])
                                                    BindObjPropsWithContext(cand.PersonRef, attrProps, 400, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (av, ___) =>
                                                    {
                                                        try
                                                        {
                                                            for (int ai = 0; ai < attrKeys.Length; ai++)
                                                            {
                                                                var atv = av.GetValueOrDefault(attrKeys[ai]);
                                                                candVec[ai] = CoachingAttrHelper.ClampAttr(TvToAttrInt(atv) ?? TvToLongOrDyn(atv));
                                                            }
                                                        }
                                                        catch { }
                                                        candSubDone();
                                                    });

                                                    if (cand.ClubRef != null)
                                                    {
                                                        BindObjProps(cand.ClubRef, new List<string> { "Name" }, 220, false, (cv, ___) =>
                                                        {
                                                            try
                                                            {
                                                                string resolvedClub = TvToStr(cv.GetValueOrDefault("Name"));
                                                                if (!string.IsNullOrEmpty(resolvedClub))
                                                                    cand.ClubName = resolvedClub;
                                                            }
                                                            catch { }
                                                            candSubDone();
                                                        });
                                                    }

                                                    if (needContractBind)
                                                    {
                                                        BindObjPropsWithContext(cand.ContractRef, cProps, 250, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cv, ___) =>
                                                        {
                                                            try
                                                            {
                                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                                if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                                                    contractIso = parsedEndIso;
                                                                else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                                                    contractIso = parsedShortIso;
                                                                string rawExpiry = !string.IsNullOrEmpty(contractIso)
                                                                    ? contractIso
                                                                    : (!string.IsNullOrEmpty(shortText) ? shortText : endRaw);
                                                                string sanitized = SimilarityHelper.SanitizeContractExpiry(rawExpiry);
                                                                wasBogusSentinel = !string.IsNullOrWhiteSpace(rawExpiry) && string.IsNullOrEmpty(sanitized);
                                                                cand.ContractExpiry = sanitized;
                                                                contractIso = SimilarityHelper.SanitizeContractExpiry(contractIso);
                                                                if (contractMonths > 0)
                                                                    expiringSoon = !wasBogusSentinel && TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                            }
                                                            catch { }
                                                            candSubDone();
                                                        });
                                                    }
                                                }
                                            };

                                            Action runAfterPhase1 = () =>
                                            {
                                                if (isCancelled != null && isCancelled())
                                                {
                                                    onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                    return;
                                                }

                                                List<SimilarCandidate> snapshot;
                                                lock (candLock)
                                                {
                                                    snapshot = new List<SimilarCandidate>(phase1Candidates);
                                                }

                                                if (contractMonths <= 0 || snapshot.Count == 0)
                                                {
                                                    runPhase2(snapshot);
                                                    return;
                                                }

                                                // Pre-slice contract-expiry filter wave (waves of 40 across up to 240 candidates)
                                                snapshot.Sort(comparePhase1);
                                                int poolCap = Math.Min(SimilarityHelper.MaxContractCheckCandidates, snapshot.Count);
                                                var contractPool = snapshot.GetRange(0, poolCap);
                                                var contractCheckProps = new List<string> { "EndDate", "EndDateShortText", "IsContractExpiringSoon" };
                                                int passedCount = 0;

                                                Action<int> runContractWave = null;
                                                runContractWave = offset =>
                                                {
                                                    if (isCancelled != null && isCancelled())
                                                    {
                                                        onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                        return;
                                                    }

                                                    if (offset >= contractPool.Count
                                                        || Volatile.Read(ref passedCount) >= SimilarityHelper.MaxPhase2Candidates
                                                        || sw.ElapsedMilliseconds >= 18000)
                                                    {
                                                        var expiring = contractPool
                                                            .Where(c => c.ContractChecked && c.PassedContractFilter)
                                                            .ToList();
                                                        runPhase2(expiring);
                                                        return;
                                                    }

                                                    int batchCount = Math.Min(SimilarityHelper.ContractCheckWaveSize, contractPool.Count - offset);
                                                    int batchRem = batchCount;

                                                    Action finishContractSlot = () =>
                                                    {
                                                        if (Interlocked.Decrement(ref batchRem) == 0)
                                                            runContractWave(offset + batchCount);
                                                    };

                                                    for (int bi = 0; bi < batchCount; bi++)
                                                    {
                                                        var cand = contractPool[offset + bi];
                                                        if (cand.ContractRef == null)
                                                        {
                                                            cand.ContractChecked = true;
                                                            cand.PassedContractFilter = false;
                                                            finishContractSlot();
                                                            continue;
                                                        }

                                                        BindObjPropsWithContext(cand.ContractRef, contractCheckProps, 250, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cv, ___) =>
                                                        {
                                                            try
                                                            {
                                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                                string contractIso = "";
                                                                if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                                                    contractIso = parsedEndIso;
                                                                else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                                                    contractIso = parsedShortIso;
                                                                string rawExpiry = !string.IsNullOrEmpty(contractIso)
                                                                    ? contractIso
                                                                    : (!string.IsNullOrEmpty(shortText) ? shortText : endRaw);
                                                                string sanitizedExpiry = SimilarityHelper.SanitizeContractExpiry(rawExpiry);
                                                                bool wasBogusSentinel = !string.IsNullOrWhiteSpace(rawExpiry) && string.IsNullOrEmpty(sanitizedExpiry);
                                                                cand.ContractExpiry = sanitizedExpiry;
                                                                bool expiringSoon = !wasBogusSentinel && TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                                bool passed = !wasBogusSentinel && ScoutFilterHelper.IsContractExpiringWithinMonths(
                                                                    sanitizedExpiry,
                                                                    expiringSoon,
                                                                    gameDateIso,
                                                                    contractMonths);
                                                                cand.PassedContractFilter = passed;
                                                                cand.ContractChecked = true;
                                                                if (passed)
                                                                    Interlocked.Increment(ref passedCount);
                                                            }
                                                            catch (Exception ex)
                                                            {
                                                                Plugin.WriteLog($"HandleSimilar contractWave[{cand.DbIdx}] error: {ex.Message}");
                                                                cand.PassedContractFilter = false;
                                                                cand.ContractChecked = true;
                                                            }
                                                            finally
                                                            {
                                                                finishContractSlot();
                                                            }
                                                        });
                                                    }
                                                };

                                                runContractWave(0);
                                            };

                                            // Shared Phase 1 person record inspector (used by Stage 0 elite clubs, Stage 1 adaptive bands, and manual mode)
                                            Action<InteropReference, int, string, Action> inspectPersonPhase1 = (pref, knownDbIdx, fallbackClubName, onSlotDone) =>
                                            {
                                                BindObjPropsWithContext(pref, phase1Props, 340, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, ___) =>
                                                {
                                                    try
                                                    {
                                                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                                                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

                                                        if (uid > 0 && uid != srcUid && !string.IsNullOrEmpty(name))
                                                        {
                                                            long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                            long pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                            bool hasIsPlayer = vals.TryGetValue("IsPlayer", out var ipTv) && ipTv != null && !ipTv.IsNull;
                                                            bool isPlayer = hasIsPlayer ? TvToBool(ipTv) : IsPlayerAbilities(ca, pa);
                                                            bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));
                                                            bool candIsFemale = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));
                                                            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                                            long effPa = ScoutFilterHelper.EffectivePotential(pa);

                                                            if (isPlayer
                                                                && (ca > 0 || effPa > 0)
                                                                && isGk == srcIsGk
                                                                && GenderFlagHelper.MatchesSimilarGender(candIsFemale, srcIsFemale, genderFilter)
                                                                && age >= SimilarityHelper.MinMaxAge
                                                                && age <= effectiveMaxAge
                                                                && effPa >= minPa)
                                                            {
                                                                var clubRef = vals.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                                                var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                                                                bool isUnemployed = TvToBool(vals.GetValueOrDefault("IsUnemployed"))
                                                                    || (clubRef == null && string.IsNullOrEmpty(fallbackClubName));

                                                                bool passFree = !freeAgentOnly || isUnemployed;
                                                                bool passContractPresence = contractMonths <= 0 || contractRef != null;

                                                                if (passFree && passContractPresence)
                                                                {
                                                                    int dbIdx = knownDbIdx >= 0 ? knownDbIdx : ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                                    string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                                                    if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                                                                    string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
                                                                    long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                                                    string valRange = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                                                                    string candRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx);

                                                                    lock (candLock)
                                                                    {
                                                                        if (seenUids.Add(uid))
                                                                        {
                                                                            phase1Candidates.Add(new SimilarCandidate
                                                                            {
                                                                                DbIdx = dbIdx,
                                                                                PersonRef = pref,
                                                                                RefKey = candRefKey,
                                                                                Uid = uid,
                                                                                Name = name,
                                                                                Age = age,
                                                                                IsFemale = candIsFemale,
                                                                                Position = pos,
                                                                                Nationality = nat,
                                                                                Ca = ca,
                                                                                Pa = pa,
                                                                                EffectivePa = effPa,
                                                                                Wage = wage,
                                                                                ValueRange = valRange,
                                                                                ClubRef = clubRef,
                                                                                ClubName = fallbackClubName ?? "",
                                                                                ContractRef = contractRef,
                                                                                PosCompat = SimilarityHelper.ComputePositionCompatibility(srcPos, pos),
                                                                                RamSimilarityScore = (ramScoreByDbIdx != null && ramScoreByDbIdx.TryGetValue(dbIdx, out double rScore)) ? rScore : -1.0
                                                                            });
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        Plugin.WriteLog($"HandleSimilar phase1[{knownDbIdx}] error: {ex.Message}");
                                                    }
                                                    finally
                                                    {
                                                        onSlotDone();
                                                    }
                                                });
                                            };

                                            int safePersonUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Person);
                                            int safeClubUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Club);

                                            if (!smartDiscovery)
                                            {
                                                // Explicit manual contiguous offset mode (start > 0)
                                                if (startIdx > safePersonUpper)
                                                {
                                                    runAfterPhase1();
                                                    return;
                                                }
                                                int maxRawRows = SimilarityHelper.ComputeMaxRawRows(scanLimit, srcIsGk, contractMonths, freeAgentOnly);
                                                if (startIdx + maxRawRows - 1 > safePersonUpper)
                                                    maxRawRows = Math.Max(1, safePersonUpper - startIdx + 1);
                                                int earlyStopTarget = SimilarityHelper.ComputePhase1EarlyStopTarget(srcIsGk, contractMonths, freeAgentOnly);

                                                Action<int> runManualWave = null;
                                                runManualWave = waveOffset =>
                                                {
                                                    if (isCancelled != null && isCancelled())
                                                    {
                                                        onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                        return;
                                                    }
                                                    if (waveOffset >= maxRawRows || sw.ElapsedMilliseconds >= SimilarityHelper.Phase1SoftBudgetMs)
                                                    {
                                                        runAfterPhase1();
                                                        return;
                                                    }
                                                    if (earlyStopTarget > 0)
                                                    {
                                                        int currentCount;
                                                        lock (candLock) currentCount = phase1Candidates.Count;
                                                        if (currentCount >= earlyStopTarget)
                                                        {
                                                            runAfterPhase1();
                                                            return;
                                                        }
                                                    }

                                                    int waveCount = Math.Min(SimilarityHelper.WaveSize, maxRawRows - waveOffset);
                                                    int waveRem = waveCount;

                                                    Action finishSlot = () =>
                                                    {
                                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                                        {
                                                            Interlocked.Add(ref totalScanned, waveCount);
                                                            runManualWave(waveOffset + waveCount);
                                                        }
                                                    };

                                                    for (int i = 0; i < waveCount; i++)
                                                    {
                                                        int dbIdx = startIdx + waveOffset + i;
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
                                                        inspectPersonPhase1(pref, dbIdx, "", finishSlot);
                                                    }
                                                };

                                                runManualWave(0);
                                                return;
                                            }

                                            // ==================== SMART DISCOVERY MODE (v5.2) ====================
                                            // Stage 1: Adaptive Multi-Band Person DB Scan (always runs after Stage 0, or solo for free agents)
                                            Action runStage1Adaptive = () =>
                                            {
                                                if (isCancelled != null && isCancelled())
                                                {
                                                    onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                    return;
                                                }
                                                if (sw.ElapsedMilliseconds >= SimilarityHelper.Phase1SoftBudgetMs)
                                                {
                                                    runAfterPhase1();
                                                    return;
                                                }

                                                var probeAnchors = new List<int>(SimilarityHelper.SmartProbeAnchors.Length + 1);
                                                for (int ai = 0; ai < SimilarityHelper.SmartProbeAnchors.Length; ai++)
                                                {
                                                    int a = SimilarityHelper.SmartProbeAnchors[ai];
                                                    if (a <= safePersonUpper) probeAnchors.Add(a);
                                                }
                                                if (srcDbIdx >= 1000 && srcDbIdx <= safePersonUpper)
                                                {
                                                    bool nearExisting = false;
                                                    for (int ai = 0; ai < probeAnchors.Count; ai++)
                                                    {
                                                        if (Math.Abs(probeAnchors[ai] - srcDbIdx) <= 500)
                                                        {
                                                            nearExisting = true;
                                                            break;
                                                        }
                                                    }
                                                    if (!nearExisting) probeAnchors.Add(srcDbIdx);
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

                                                var probeProps = new List<string> { "UniqueId", "IsPlayer", "Age", "PlayerCurrentAbility" };
                                                var probeLock = new object();
                                                int probeRem = probeTasks.Count;

                                                Action startAdaptiveWaves = () =>
                                                {
                                                    if (isCancelled != null && isCancelled())
                                                    {
                                                        onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                        return;
                                                    }

                                                    int targetScanRows = SimilarityHelper.ComputeSmartScanTargetRows(
                                                        scanLimit, srcIsGk, contractMonths, freeAgentOnly, minPa);
                                                    List<int> scanIndices = SimilarityHelper.BuildAdaptiveScanIndices(
                                                        probeStatsArr, srcDbIdx, effectiveMaxAge, targetScanRows, safePersonUpper);

                                                    if (scanIndices.Count == 0)
                                                    {
                                                        runAfterPhase1();
                                                        return;
                                                    }

                                                    int stage0CandCount;
                                                    lock (candLock) stage0CandCount = phase1Candidates.Count;

                                                    int stage1EarlyStopTarget;
                                                    if (srcIsGk || contractMonths > 0)
                                                        stage1EarlyStopTarget = Math.Max(SimilarityHelper.EarlyStopWideCandidates, stage0CandCount + 90);
                                                    else if (freeAgentOnly)
                                                        stage1EarlyStopTarget = SimilarityHelper.EarlyStopStandardCandidates;
                                                    else
                                                        stage1EarlyStopTarget = Math.Max(SimilarityHelper.SmartEarlyStopStandardCandidates, stage0CandCount + 72);

                                                    int minStage1Rows = Math.Min(scanIndices.Count, SimilarityHelper.WaveSize * 3);
                                                    var touchedBands = new HashSet<int>();

                                                    Action<int> runAdaptiveWave = null;
                                                    runAdaptiveWave = waveOffset =>
                                                    {
                                                        if (isCancelled != null && isCancelled())
                                                        {
                                                            onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                            return;
                                                        }
                                                        if (waveOffset >= scanIndices.Count || sw.ElapsedMilliseconds >= SimilarityHelper.Phase1SoftBudgetMs)
                                                        {
                                                            runAfterPhase1();
                                                            return;
                                                        }
                                                        if (waveOffset >= minStage1Rows && stage1EarlyStopTarget > 0)
                                                        {
                                                            int currentCount;
                                                            lock (candLock) currentCount = phase1Candidates.Count;
                                                            if (currentCount >= stage1EarlyStopTarget)
                                                            {
                                                                runAfterPhase1();
                                                                return;
                                                            }
                                                        }

                                                        int waveCount = Math.Min(SimilarityHelper.WaveSize, scanIndices.Count - waveOffset);
                                                        for (int wi = 0; wi < waveCount; wi++)
                                                            touchedBands.Add(SimilarityHelper.ResolveBandBucket(scanIndices[waveOffset + wi]));
                                                        bandsScanned = touchedBands.Count;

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
                                                            inspectPersonPhase1(pref, dbIdx, "", finishSlot);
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

                                                    BindObjPropsWithContext(pRef, probeProps, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (pv, ___) =>
                                                    {
                                                        try
                                                        {
                                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                                            if (uid > 0)
                                                            {
                                                                long age = TvToLong(pv.GetValueOrDefault("Age")) ?? 0;
                                                                long ca = TvToLong(pv.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                                bool hasIp = pv.TryGetValue("IsPlayer", out var ipTv) && ipTv != null && !ipTv.IsNull;
                                                                bool isP = hasIp ? TvToBool(ipTv) : (ca > 0);
                                                                bool isActive = isP && age >= SimilarityHelper.MinMaxAge && age <= 48 && ca > 0;
                                                                bool isAgeMatch = isActive && age <= effectiveMaxAge;

                                                                lock (probeLock)
                                                                {
                                                                    var st = probeStatsArr[anchorSlot];
                                                                    st.ValidRows++;
                                                                    if (isActive) st.ActivePlayers++;
                                                                    if (isAgeMatch) st.AgeMatches++;
                                                                    if (isActive && ca > st.MaxCa) st.MaxCa = (int)ca;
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
                                            };

                                            // [v6.2.0] RAM Turbo 119k World Scanner Fast Path for Similar Players
                                            EnsureRamEngineReady();
                                            if (_ramEngine.IsReady)
                                            {
                                                bool hasSecondarySimFilters = freeAgentOnly || contractMonths > 0 || effectiveMaxAge < 35;
                                                int simRamPool = (freeAgentOnly || contractMonths > 0)
                                                    ? 420
                                                    : (effectiveMaxAge < 35 ? 240 : Math.Max(limit * 4, 80));

                                                var ramScan = RamTurboScanner.ScanSimilarCandidates(_ramEngine, srcDbIdx, srcUid, minPa, simRamPool);
                                                if (ramScan.Ok && ramScan.TotalPeopleScanned > 0)
                                                {
                                                    usedRamTurbo = true;
                                                    ramScanMs = ramScan.ElapsedMs;
                                                    Volatile.Write(ref totalScanned, ramScan.TotalPeopleScanned);

                                                    if (ramScan.Candidates.Count == 0)
                                                    {
                                                        runAfterPhase1();
                                                        return;
                                                    }

                                                    var ramCandidates = ramScan.Candidates;
                                                    ramScoreByDbIdx = new Dictionary<int, double>(ramCandidates.Count);
                                                    for (int ri = 0; ri < ramCandidates.Count; ri++)
                                                        ramScoreByDbIdx[ramCandidates[ri].DbIdx] = ramCandidates[ri].Score;

                                                    int ramHydrateTarget = Math.Max(limit * 2, contractMonths > 0 ? 120 : 40);
                                                    Action<int> runRamSimWave = null;
                                                    runRamSimWave = waveOffset =>
                                                    {
                                                        if (isCancelled != null && isCancelled())
                                                        {
                                                            onDone("{\"ok\":false,\"error\":\"Request timed out\",\"ramTurbo\":true,\"ramScanMs\":0,\"elapsedMs\":0,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                            return;
                                                        }

                                                        int curCandCount;
                                                        lock (candLock) curCandCount = phase1Candidates.Count;
                                                        if (curCandCount >= ramHydrateTarget)
                                                        {
                                                            runAfterPhase1();
                                                            return;
                                                        }

                                                        if (waveOffset >= ramCandidates.Count || sw.ElapsedMilliseconds >= SimilarityHelper.Phase1SoftBudgetMs)
                                                        {
                                                            if (curCandCount < limit
                                                                && hasSecondarySimFilters
                                                                && ramScan.MatchedBeforeCap > ramCandidates.Count
                                                                && sw.ElapsedMilliseconds < SimilarityHelper.Phase1SoftBudgetMs - 1500)
                                                            {
                                                                runStage1Adaptive();
                                                            }
                                                            else
                                                            {
                                                                runAfterPhase1();
                                                            }
                                                            return;
                                                        }

                                                        int waveCount = Math.Min(SimilarityHelper.WaveSize, ramCandidates.Count - waveOffset);
                                                        int waveRem = waveCount;
                                                        Action finishRamSimSlot = () =>
                                                        {
                                                            if (Interlocked.Decrement(ref waveRem) == 0)
                                                                runRamSimWave(waveOffset + waveCount);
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
                                                                finishRamSimSlot();
                                                                continue;
                                                            }
                                                            inspectPersonPhase1(pref, dbIdx, "", finishRamSimSlot);
                                                        }
                                                    };

                                                    runRamSimWave(0);
                                                    return;
                                                }
                                            }

                                            if (freeAgentOnly)
                                            {
                                                runStage1Adaptive();
                                                return;
                                            }

                                            // Stage 0: Elite Top-Clubs Roster Harvest (direct MainTeam.Players from top-rep European clubs)
                                            int cachedOwnClubIdx = ExtractCategoryDbIndex(_cachedClubRef, EntityCategory.Club);
                                            int srcClubIdx = ExtractCategoryDbIndex(srcClubRef, EntityCategory.Club);
                                            int ownClubDbIdx = cachedOwnClubIdx >= 0 ? cachedOwnClubIdx : srcClubIdx;

                                            List<int> clubIndices = SimilarityHelper.BuildEliteClubProbeIndices(ownClubDbIdx, safeClubUpper);
                                            if (srcClubIdx >= 0 && srcClubIdx <= safeClubUpper && cachedOwnClubIdx >= 0 && srcClubIdx != cachedOwnClubIdx && !clubIndices.Contains(srcClubIdx))
                                                clubIndices.Add(srcClubIdx);

                                            var clubProbes = new List<(int dbIdx, InteropReference clubRef)>(clubIndices.Count + 2);
                                            for (int ci = 0; ci < clubIndices.Count; ci++)
                                            {
                                                int cDbIdx = clubIndices[ci];
                                                try { clubProbes.Add((cDbIdx, CreateDbRef(EntityCategory.Club, cDbIdx))); }
                                                catch { }
                                            }
                                            if (_cachedClubRef != null && cachedOwnClubIdx < 0)
                                                clubProbes.Add((-1, _cachedClubRef));
                                            if (srcClubRef != null && srcClubIdx < 0 && srcClubRef != _cachedClubRef)
                                                clubProbes.Add((-1, srcClubRef));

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
                                                    onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                    return;
                                                }

                                                List<(long uid, int dbIdx, string name, long rep, InteropReference clubRef, InteropReference mainTeamRef)> selectedClubs;
                                                lock (clubLock)
                                                {
                                                    probedClubs.Sort((a, b) =>
                                                    {
                                                        bool aElite = a.rep >= SimilarityHelper.EliteClubMinReputation;
                                                        bool bElite = b.rep >= SimilarityHelper.EliteClubMinReputation;
                                                        int cmp = bElite.CompareTo(aElite);
                                                        if (cmp != 0) return cmp;
                                                        cmp = b.rep.CompareTo(a.rep);
                                                        if (cmp != 0) return cmp;
                                                        return a.uid.CompareTo(b.uid);
                                                    });
                                                    int takeClubs = Math.Min(SimilarityHelper.MaxEliteClubsToHarvest, probedClubs.Count);
                                                    selectedClubs = probedClubs.GetRange(0, takeClubs);
                                                }

                                                if (selectedClubs.Count == 0 || sw.ElapsedMilliseconds >= SimilarityHelper.Stage0SoftBudgetMs)
                                                {
                                                    runStage1Adaptive();
                                                    return;
                                                }

                                                var teamPlayersProps = new List<string> { "Players" };
                                                var eliteLock = new object();
                                                var seenEliteKeys = new HashSet<string>(StringComparer.Ordinal);
                                                var elitePlayers = new List<(InteropReference pref, int dbIdx, string clubName)>(SimilarityHelper.MaxElitePlayersToInspect);
                                                int teamsRem = selectedClubs.Count;

                                                Action startElitePlayerWaves = () =>
                                                {
                                                    if (elitePlayers.Count == 0 || sw.ElapsedMilliseconds >= SimilarityHelper.Stage0SoftBudgetMs)
                                                    {
                                                        runStage1Adaptive();
                                                        return;
                                                    }

                                                    Action<int> runElitePlayerWave = null;
                                                    runElitePlayerWave = waveOffset =>
                                                    {
                                                        if (isCancelled != null && isCancelled())
                                                        {
                                                            onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                            return;
                                                        }
                                                        if (waveOffset >= elitePlayers.Count || sw.ElapsedMilliseconds >= SimilarityHelper.Stage0SoftBudgetMs)
                                                        {
                                                            runStage1Adaptive();
                                                            return;
                                                        }

                                                        int waveCount = Math.Min(SimilarityHelper.WaveSize, elitePlayers.Count - waveOffset);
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
                                                            inspectPersonPhase1(ep.pref, ep.dbIdx, ep.clubName, finishEliteSlot);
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
                                                    BindObjPropsWithContext(sc.mainTeamRef, teamPlayersProps, 400, false, _cachedMgrRef, sc.mainTeamRef, sc.clubRef, (tVals, ___) =>
                                                    {
                                                        try
                                                        {
                                                            var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                            int pCount = list != null ? Math.Min(SimilarityHelper.MaxElitePlayersPerClub, list.Count) : 0;
                                                            if (pCount > 0) Interlocked.Increment(ref eliteClubsScanned);
                                                            for (int pi = 0; pi < pCount; pi++)
                                                            {
                                                                InteropReference pref = null;
                                                                try { pref = list[pi]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                                if (pref == null) continue;

                                                                int pDbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                                if (srcDbIdx >= 0 && pDbIdx == srcDbIdx) continue;

                                                                string dedupKey = pDbIdx >= 0 ? $"i_{MiniJson.Num(pDbIdx)}" : SafePersistentId(pref);
                                                                lock (eliteLock)
                                                                {
                                                                    if (elitePlayers.Count >= SimilarityHelper.MaxElitePlayersToInspect) break;
                                                                    if (!string.IsNullOrEmpty(dedupKey) && !seenEliteKeys.Add(dedupKey)) continue;
                                                                    elitePlayers.Add((pref, pDbIdx, sc.name));
                                                                }
                                                            }
                                                        }
                                                        catch (Exception ex)
                                                        {
                                                            Plugin.WriteLog($"HandleSimilar stage0 team[{sc.dbIdx}] error: {ex.Message}");
                                                        }
                                                        finally
                                                        {
                                                            finishTeamSlot();
                                                        }
                                                    });
                                                }
                                            };

                                            Action<int> runClubProbeWave = null;
                                            runClubProbeWave = cOffset =>
                                            {
                                                if (isCancelled != null && isCancelled())
                                                {
                                                    onDone("{\"ok\":false,\"error\":\"Request timed out\",\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}");
                                                    return;
                                                }
                                                if (cOffset >= clubProbes.Count || sw.ElapsedMilliseconds >= SimilarityHelper.Stage0SoftBudgetMs)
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
                                            };

                                            runClubProbeWave(0);
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog("HandleSimilar srcAttrs error: " + ex);
                                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}}");
                                        }
                                    });
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleSimilar srcMeta error: " + ex);
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}}");
                                }
                            });
                        });
                    };

                    if (contractMonths > 0)
                        EnsureGameDateIsoThen(gd => runWithGameDate(gd ?? ""));
                    else
                        runWithGameDate(_cachedGameDateIso ?? "");
                }),
                guidErr => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"count\":0,\"matches\":[]}}"));
        }
    }
}
