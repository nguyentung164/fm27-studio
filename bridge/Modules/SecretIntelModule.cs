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
    internal sealed class SecretIntelClubRamRow
    {
        public string RefKey = "";
        public long Uid;
        public int DbIndex = -1;
        public string Name = "";
        public string ShortName = "";
        public long NationUid;
        public bool IsFemale;
        public int SugarDaddy;
        public int Balance;
        public int TransferBudget;
        public int WageBudget;
        public int TransferEmbargoType;
        public bool InAdministration;
        public int Reputation;
        public int WorldReputation;
        public int? TrainingFacilities;
        public int? YouthFacilities;
        public int? ClubMorale;
    }

    internal sealed class SecretIntelLoanAlertResult
    {
        public string Severity = "ok";
        public string Reason = "";
    }

    internal sealed class SecretIntelWorkPermitVerdict
    {
        public string Verdict = "unknown";
        public string Label = "";
        public string Summary = "";
    }

    internal sealed class SecretIntelAttributeGapRow
    {
        public string Key = "";
        public string Label = "";
        public string Category = "";
        public double SquadAverage;
        public double Benchmark;
        public double Gap;
        public string Severity = "ok";
        public int SampleSize;
    }

    internal static class SecretIntelHelper
    {
        public const int DefaultRadarLimit = 60;
        public const int MinRadarLimit = 10;
        public const int MaxRadarLimit = 200;
        public const int MaxLoanWatchRead = 35;
        public const int RichClubMinTransferBudget = 15_000_000;
        public const double EliteAttributeBenchmark = 14.5;

        private static readonly (string Key, string Label, string Category)[] SquadGapAttrSpecs = new[]
        {
            ("pace", "Tốc độ (Pace)", "physical"),
            ("acceleration", "Tăng tốc (Acceleration)", "physical"),
            ("stamina", "Thể lực (Stamina)", "physical"),
            ("passing", "Chuyền bóng (Passing)", "technical"),
            ("tackling", "Xoạc bóng (Tackling)", "technical"),
            ("finishing", "Dứt điểm (Finishing)", "technical"),
            ("decisions", "Quyết định (Decisions)", "mental"),
            ("composure", "Bình tĩnh (Composure)", "mental"),
            ("workRate", "Nhiệt huyết (Work Rate)", "mental"),
            ("positioning", "Chọn vị trí (Positioning)", "mental")
        };

        private static readonly string[] UnhappyKeywords = new[]
        {
            "unhappy",
            "very unhappy",
            "abysmal",
            "poor",
            "disappointed",
            "frustrated",
            "angry",
            "concerned",
            "không hài lòng",
            "bất mãn",
            "thất vọng",
            "tức giận",
            "tồi tệ",
            "lo ngại"
        };

        private static readonly string[] PositionTokens = new[]
        {
            "WBL", "WBR", "AMC", "AML", "AMR", "GK", "DL", "DR", "DC", "DM", "MC", "ML", "MR", "ST"
        };

        public static int ClampRadarLimit(int limit)
        {
            if (limit <= 0) return DefaultRadarLimit;
            if (limit < MinRadarLimit) return MinRadarLimit;
            if (limit > MaxRadarLimit) return MaxRadarLimit;
            return limit;
        }

        public static string GetSugarDaddyLabel(int code)
        {
            switch (code)
            {
                case 1: return "Foreground (Bơm tiền mạnh)";
                case 2: return "Background (Hậu thuẫn ổn định)";
                case 3: return "Underwriter (Gánh lỗ cuối mùa)";
                default: return "Không";
            }
        }

        public static string GetTransferEmbargoLabel(int code)
        {
            if (code <= 0) return "Không";
            switch (code)
            {
                case 1: return "Cấm chuyển nhượng (Đang đổi chủ)";
                case 2: return "Cấm chuyển nhượng (Khó khăn tài chính / Nợ)";
                case 3: return "Cấm chuyển nhượng (Vi phạm FFP / Luật giải)";
                default: return $"Cấm chuyển nhượng (Mã {code})";
            }
        }

        public static string SanitizeWeatherText(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string cleaned = MiniJson.CleanRichText(raw);
            while (cleaned.IndexOf("°°", StringComparison.Ordinal) >= 0)
                cleaned = cleaned.Replace("°°", "°");
            return cleaned.Trim();
        }

        public static string FormatWeatherEnum(string raw, bool isPrecipitation)
        {
            string clean = SanitizeWeatherText(raw);
            if (string.IsNullOrEmpty(clean)) return "";

            if (isPrecipitation)
            {
                switch (clean)
                {
                    case "0": return "Khô ráo";
                    case "1": return "Mưa phùn";
                    case "2": return "Mưa vừa";
                    case "3": return "Mưa to";
                }
            }

            if (int.TryParse(clean, NumberStyles.Integer, CultureInfo.InvariantCulture, out _))
                return "";

            return clean;
        }

        public static string SanitizeWorkPermitText(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean) || clean == "0" || clean == "-")
                return "";
            return clean;
        }

        public static string FormatLoanHappiness(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            if (double.TryParse(clean, NumberStyles.Float, CultureInfo.InvariantCulture, out double score))
            {
                int rounded = (int)Math.Round(score);
                if (rounded <= -50) return $"Rất bất mãn ({rounded})";
                if (rounded <= -20) return $"Không hài lòng ({rounded})";
                if (rounded < 20) return $"Bình thường ({rounded})";
                if (rounded < 60) return $"Hài lòng ({rounded})";
                return $"Rất hài lòng ({rounded})";
            }
            return clean;
        }

        public static string DecodeLoanPositionBitmask(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean) || clean == "0" || string.Equals(clean, "Không có", StringComparison.OrdinalIgnoreCase) || string.Equals(clean, "None", StringComparison.OrdinalIgnoreCase))
                return "";
            if (!long.TryParse(clean, NumberStyles.Integer, CultureInfo.InvariantCulture, out long mask))
                return clean;
            if (mask <= 0) return "";
            // FM27 Position bitmask (bit 0 = GK ... bit 14 = ST)
            string[] bits = new[] { "GK", "SW", "DL", "DC", "DR", "DM", "ML", "MC", "MR", "AML", "AMC", "AMR", "WBL", "WBR", "ST" };
            var matched = new List<string>();
            for (int b = 0; b < bits.Length; b++)
            {
                if ((mask & (1L << b)) != 0)
                    matched.Add(bits[b]);
            }
            return matched.Count > 0 ? string.Join("/", matched) : "";
        }

        public static string JoinCleanLoanComments(IReadOnlyList<string> items)
        {
            if (items == null || items.Count == 0) return "";
            var clean = new List<string>();
            for (int i = 0; i < items.Count; i++)
            {
                string t = MiniJson.CleanRichText(items[i] ?? "").Trim();
                if (string.IsNullOrEmpty(t)) continue;
                if (t.IndexOf("System.Collections.", StringComparison.OrdinalIgnoreCase) >= 0
                    || t.IndexOf("SI.Core.", StringComparison.OrdinalIgnoreCase) >= 0
                    || t.IndexOf("SI.Bindable.", StringComparison.OrdinalIgnoreCase) >= 0)
                    continue;
                if (!clean.Contains(t)) clean.Add(t);
            }
            return string.Join(" • ", clean);
        }

        public static SecretIntelLoanAlertResult EvaluateLoanRecallAlert(
            int apps,
            double avgRating,
            string happiness,
            string lastPos,
            string naturalPos)
        {
            int safeApps = apps < 0 ? 0 : apps;
            double safeRating = (double.IsNaN(avgRating) || double.IsInfinity(avgRating) || avgRating < 0) ? 0.0 : avgRating;
            string cleanHappy = MiniJson.CleanRichText(happiness ?? "").Trim();
            string cleanLastPos = MiniJson.CleanRichText(lastPos ?? "").Trim();
            string cleanNatPos = MiniJson.CleanRichText(naturalPos ?? "").Trim();

            bool isUnhappy = IsUnhappyText(cleanHappy);
            bool outOfPos = IsPlayedOutOfPosition(cleanLastPos, cleanNatPos);

            if (safeApps <= 1 && isUnhappy)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "critical",
                    Reason = $"Gần như không được ra sân ({safeApps} trận) và đang bất mãn — nên gọi về sớm"
                };
            }

            if (safeApps == 0)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "critical",
                    Reason = "Chưa có trận ra sân nào — nguy cơ chững phát triển, nên cân nhắc gọi về"
                };
            }

            if (safeApps >= 3 && safeRating > 0.0 && safeRating < 6.30)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "critical",
                    Reason = $"Phong độ rất thấp ({safeRating.ToString("0.00", CultureInfo.InvariantCulture)} sau {safeApps} trận) — nên gọi về sớm"
                };
            }

            if (isUnhappy && safeRating > 0.0 && safeRating < 6.55)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "critical",
                    Reason = $"Bất mãn và điểm trung bình thấp ({safeRating.ToString("0.00", CultureInfo.InvariantCulture)}) — nên gọi về sớm"
                };
            }

            if (safeApps <= 3)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "warning",
                    Reason = $"Thời lượng thi đấu còn ít ({safeApps} trận) — theo dõi sát số phút ra sân"
                };
            }

            if (safeRating > 0.0 && safeRating < 6.65)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "warning",
                    Reason = $"Điểm trung bình dưới chuẩn ({safeRating.ToString("0.00", CultureInfo.InvariantCulture)}) — cần theo dõi"
                };
            }

            if (isUnhappy)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "warning",
                    Reason = $"Tâm lý chưa hài lòng ({cleanHappy}) — cân nhắc trao đổi hoặc gọi về"
                };
            }

            if (outOfPos)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "warning",
                    Reason = $"Đang bị xếp trái sở trường ({cleanLastPos} so với {cleanNatPos})"
                };
            }

            if (safeApps >= 8 && safeRating >= 7.10)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "ok",
                    Reason = $"Thi đấu nổi bật ({safeApps} trận, TB {safeRating.ToString("0.00", CultureInfo.InvariantCulture)}) — phát triển rất tốt"
                };
            }

            if (safeApps >= 4 && safeRating >= 6.65)
            {
                return new SecretIntelLoanAlertResult
                {
                    Severity = "ok",
                    Reason = $"Ra sân ổn định ({safeApps} trận, TB {safeRating.ToString("0.00", CultureInfo.InvariantCulture)})"
                };
            }

            return new SecretIntelLoanAlertResult
            {
                Severity = "ok",
                Reason = "Đang hòa nhập ổn định tại CLB mượn"
            };
        }

        public static SecretIntelWorkPermitVerdict ClassifyWorkPermitVerdict(
            bool? wouldGrant,
            string status,
            string chance,
            int? points)
        {
            if (points.HasValue && points.Value < 0)
                points = null;

            string normStatus = MiniJson.CleanRichText(status ?? "").Trim().ToLowerInvariant();
            string normChance = MiniJson.CleanRichText(chance ?? "").Trim().ToLowerInvariant();

            if (ContainsAny(normStatus, "not required", "does not require", "không cần", "không yêu cầu"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "not_required",
                    Label = "Không cần Work Permit",
                    Summary = "Cầu thủ đủ điều kiện thi đấu trực tiếp mà không cần xin Work Permit"
                };
            }

            if (ContainsAny(normStatus, "already has", "has work permit", "valid work permit", "đã có giấy phép", "đã được cấp"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "granted",
                    Label = "Đã có Work Permit hợp lệ",
                    Summary = "Cầu thủ hiện đang sở hữu Work Permit có hiệu lực"
                };
            }

            if (wouldGrant.HasValue)
            {
                if (wouldGrant.Value)
                {
                    string ptText = points.HasValue
                        ? $"Đạt {points.Value}/15 điểm GBE — dự kiến tự động được thông qua"
                        : "Hồ sơ đáp ứng tiêu chuẩn cấp Work Permit cho CLB hiện tại";
                    return new SecretIntelWorkPermitVerdict
                    {
                        Verdict = "granted",
                        Label = "Dự kiến được cấp Work Permit",
                        Summary = ptText
                    };
                }

                if (ContainsAny(normChance, "esc") || ContainsAny(normStatus, "esc"))
                {
                    return new SecretIntelWorkPermitVerdict
                    {
                        Verdict = "esc_possible",
                        Label = "Không đủ GBE — Có thể dùng suất ESC",
                        Summary = points.HasValue
                            ? $"Đạt {points.Value}/15 điểm GBE; có thể đăng ký qua diện đặc cách ESC nếu CLB còn suất trống"
                            : "Không vượt qua GBE tự động nhưng đủ điều kiện cân nhắc suất đặc cách ESC"
                    };
                }

                if (points.HasValue && points.Value >= 10 && points.Value < 15)
                {
                    return new SecretIntelWorkPermitVerdict
                    {
                        Verdict = "uncertain",
                        Label = "Vùng kháng cáo / Cần xét ESC",
                        Summary = $"Đạt {points.Value}/15 điểm GBE (vùng kháng cáo 10–14 điểm) — cần kháng cáo hoặc dùng suất ESC"
                    };
                }

                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "denied",
                    Label = "Dự kiến bị từ chối Work Permit",
                    Summary = points.HasValue
                        ? $"Chỉ đạt {points.Value}/15 điểm GBE — không đủ điều kiện cấp Work Permit"
                        : "Hồ sơ hiện chưa đáp ứng tiêu chuẩn GBE của giải đấu"
                };
            }

            if (ContainsAny(normChance, "very likely", "guaranteed", "certain", "rất cao", "chắc chắn"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "granted",
                    Label = "Rất cao — Gần như chắc chắn được cấp",
                    Summary = points.HasValue
                        ? $"Ước tính {points.Value}/15 điểm GBE với xác suất thông qua rất cao"
                        : "Xác suất được cấp Work Permit ở mức rất cao"
                };
            }

            if (ContainsAny(normChance, "likely", "good", "cao", "khả quan") && !ContainsAny(normChance, "unlikely"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "likely",
                    Label = "Khả năng cao được cấp",
                    Summary = points.HasValue
                        ? $"Hiện có {points.Value}/15 điểm GBE — nhiều khả năng được thông qua"
                        : "Cơ hội được cấp Work Permit khá thuận lợi"
                };
            }

            if (ContainsAny(normChance, "esc"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "esc_possible",
                    Label = "Cần dùng suất ESC",
                    Summary = "Cần tận dụng suất ESC của CLB để đăng ký thi đấu"
                };
            }

            if (ContainsAny(normChance, "unlikely", "doubtful", "very unlikely", "low", "thấp", "khó", "không khả thi"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "unlikely",
                    Label = "Khó được cấp Work Permit",
                    Summary = points.HasValue
                        ? $"Hiện có {points.Value}/15 điểm GBE — rủi ro bị từ chối cao"
                        : "Xác suất xin Work Permit thành công rất thấp"
                };
            }

            if (ContainsAny(normChance, "possible", "moderate", "borderline", "50", "trung bình", "có thể"))
            {
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "uncertain",
                    Label = "Cơ hội 50/50 — Cần kháng cáo / ESC",
                    Summary = points.HasValue
                        ? $"Đạt {points.Value}/15 điểm GBE — có thể cần hội đồng ngoại lệ hoặc suất ESC"
                        : "Khả năng thành công ở mức trung bình, cần chuẩn bị phương án ESC"
                };
            }

            if (points.HasValue)
            {
                if (points.Value >= 15)
                {
                    return new SecretIntelWorkPermitVerdict
                    {
                        Verdict = "granted",
                        Label = "Đủ 15+ điểm GBE",
                        Summary = $"Đạt {points.Value}/15 điểm GBE (tự động đạt chuẩn)"
                    };
                }
                if (points.Value >= 10)
                {
                    return new SecretIntelWorkPermitVerdict
                    {
                        Verdict = "uncertain",
                        Label = "Vùng kháng cáo (10–14 điểm GBE)",
                        Summary = $"Đạt {points.Value}/15 điểm GBE — cần xét kháng cáo hoặc suất ESC"
                    };
                }
                return new SecretIntelWorkPermitVerdict
                {
                    Verdict = "denied",
                    Label = "Thiếu điểm GBE (<10 điểm)",
                    Summary = $"Chỉ đạt {points.Value}/15 điểm GBE — khó đạt chuẩn tự động"
                };
            }

            return new SecretIntelWorkPermitVerdict
            {
                Verdict = "unknown",
                Label = "Chưa đủ dữ liệu Work Permit",
                Summary = "Giải đấu hiện tại có thể không áp dụng GBE/ESC hoặc chưa có dữ liệu đánh giá"
            };
        }

        public static Dictionary<string, int> BuildPositionAwareSquadGapAttrMap(
            IReadOnlyDictionary<string, int> attrs,
            IReadOnlyDictionary<string, int> positionRatings,
            bool isGoalkeeperHint = false)
        {
            if (attrs == null || attrs.Count == 0)
                return null;

            int GetPos(string key)
            {
                if (positionRatings != null && positionRatings.TryGetValue(key, out int v))
                    return v;
                return 0;
            }

            int gk = GetPos("GK");
            int maxDef = Math.Max(
                Math.Max(Math.Max(GetPos("SW"), GetPos("DC")), Math.Max(GetPos("DL"), GetPos("DR"))),
                Math.Max(GetPos("WBL"), GetPos("WBR")));
            int dm = GetPos("DM");
            int maxDefHold = Math.Max(maxDef, dm);
            int mc = GetPos("MC");
            int maxMid = Math.Max(mc, Math.Max(GetPos("ML"), GetPos("MR")));
            int maxAtt = Math.Max(Math.Max(GetPos("ST"), GetPos("AML")), Math.Max(GetPos("AMC"), GetPos("AMR")));
            int maxOutfield = Math.Max(Math.Max(maxDefHold, maxMid), maxAtt);

            bool isPureGk = isGoalkeeperHint || (gk >= 15 && maxOutfield < 10);
            if (isPureGk)
                return null;

            bool hasPosData = positionRatings != null && positionRatings.Count > 0 && maxOutfield > 0;
            bool includeFinishing = true;
            bool includeDefending = true;

            if (hasPosData)
            {
                bool isPureDefender = maxDef >= 15 && maxAtt < 12 && maxDef > maxMid;
                bool isPureAttacker = maxAtt >= 15 && maxDefHold < 12 && maxAtt > mc;

                includeFinishing = maxAtt >= 14 || (maxMid >= 15 && !isPureDefender);
                includeDefending = maxDefHold >= 14 || (mc >= 15 && !isPureAttacker);
            }

            var filtered = new Dictionary<string, int>(SquadGapAttrSpecs.Length, StringComparer.Ordinal);
            for (int i = 0; i < SquadGapAttrSpecs.Length; i++)
            {
                string key = SquadGapAttrSpecs[i].Key;
                if (key == "finishing" && !includeFinishing)
                    continue;
                if ((key == "tackling" || key == "positioning") && !includeDefending)
                    continue;
                if (attrs.TryGetValue(key, out int val) && val > 0 && val <= 20)
                    filtered[key] = val;
            }

            return filtered;
        }

        public static List<SecretIntelAttributeGapRow> ComputeSquadAttributeGaps(
            IReadOnlyList<Dictionary<string, int>> playerAttrMaps,
            double benchmark = EliteAttributeBenchmark)
        {
            var result = new List<SecretIntelAttributeGapRow>(SquadGapAttrSpecs.Length);
            double safeBench = (double.IsNaN(benchmark) || double.IsInfinity(benchmark) || benchmark <= 0)
                ? EliteAttributeBenchmark
                : benchmark;

            for (int s = 0; s < SquadGapAttrSpecs.Length; s++)
            {
                var spec = SquadGapAttrSpecs[s];
                double sum = 0.0;
                int count = 0;

                if (playerAttrMaps != null)
                {
                    for (int i = 0; i < playerAttrMaps.Count; i++)
                    {
                        var map = playerAttrMaps[i];
                        if (map == null) continue;
                        if (map.TryGetValue(spec.Key, out int val) && val > 0 && val <= 20)
                        {
                            sum += val;
                            count++;
                        }
                    }
                }

                if (count == 0) continue;

                double avg = Math.Round(sum / count, 2);
                double gap = Math.Round(avg - safeBench, 2);
                string severity = gap <= -2.0 ? "critical"
                    : gap < -0.5 ? "warning"
                    : gap >= 0.75 ? "strength"
                    : "ok";

                result.Add(new SecretIntelAttributeGapRow
                {
                    Key = spec.Key,
                    Label = spec.Label,
                    Category = spec.Category,
                    SquadAverage = avg,
                    Benchmark = safeBench,
                    Gap = gap,
                    Severity = severity,
                    SampleSize = count
                });
            }

            result.Sort((a, b) =>
            {
                int cmp = a.Gap.CompareTo(b.Gap);
                return cmp != 0 ? cmp : string.Compare(a.Key, b.Key, StringComparison.Ordinal);
            });
            return result;
        }

        public static int CompareSugarDaddyClubs(SecretIntelClubRamRow a, SecretIntelClubRamRow b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = a.SugarDaddy.CompareTo(b.SugarDaddy);
            if (cmp != 0) return cmp;
            cmp = b.TransferBudget.CompareTo(a.TransferBudget);
            if (cmp != 0) return cmp;
            cmp = b.Balance.CompareTo(a.Balance);
            if (cmp != 0) return cmp;
            cmp = b.Reputation.CompareTo(a.Reputation);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }

        public static int CompareCrisisClubs(SecretIntelClubRamRow a, SecretIntelClubRamRow b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = b.InAdministration.CompareTo(a.InAdministration);
            if (cmp != 0) return cmp;
            cmp = b.Reputation.CompareTo(a.Reputation);
            if (cmp != 0) return cmp;
            cmp = a.Balance.CompareTo(b.Balance);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }

        public static int CompareRichestClubs(SecretIntelClubRamRow a, SecretIntelClubRamRow b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = b.TransferBudget.CompareTo(a.TransferBudget);
            if (cmp != 0) return cmp;
            cmp = b.Balance.CompareTo(a.Balance);
            if (cmp != 0) return cmp;
            cmp = b.Reputation.CompareTo(a.Reputation);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }

        public static int GetSeveritySortRank(string severity)
        {
            if (string.Equals(severity, "critical", StringComparison.OrdinalIgnoreCase)) return 0;
            if (string.Equals(severity, "warning", StringComparison.OrdinalIgnoreCase)) return 1;
            return 2;
        }

        public static void AppendClubRowJson(StringBuilder sb, SecretIntelClubRamRow c)
        {
            sb.Append('{');
            sb.Append($"\"refKey\":{MiniJson.Esc(c.RefKey ?? "")},");
            sb.Append($"\"uid\":{MiniJson.Num(c.Uid)},");
            sb.Append($"\"dbIndex\":{MiniJson.Num(c.DbIndex)},");
            sb.Append($"\"name\":{MiniJson.Esc(c.Name ?? "")},");
            sb.Append($"\"shortName\":{MiniJson.Esc(c.ShortName ?? "")},");
            sb.Append($"\"nationUid\":{MiniJson.Num(c.NationUid)},");
            sb.Append($"\"isFemale\":{(c.IsFemale ? "true" : "false")},");
            sb.Append($"\"sugarDaddy\":{MiniJson.Num(c.SugarDaddy)},");
            sb.Append($"\"sugarDaddyLabel\":{MiniJson.Esc(GetSugarDaddyLabel(c.SugarDaddy))},");
            sb.Append($"\"balance\":{MiniJson.Num(c.Balance)},");
            sb.Append($"\"transferBudget\":{MiniJson.Num(c.TransferBudget)},");
            sb.Append($"\"wageBudget\":{MiniJson.Num(c.WageBudget)},");
            sb.Append($"\"transferEmbargoType\":{MiniJson.Num(c.TransferEmbargoType)},");
            sb.Append($"\"transferEmbargoLabel\":{MiniJson.Esc(GetTransferEmbargoLabel(c.TransferEmbargoType))},");
            sb.Append($"\"inAdministration\":{(c.InAdministration ? "true" : "false")},");
            sb.Append($"\"reputation\":{MiniJson.Num(c.Reputation)},");
            sb.Append($"\"worldReputation\":{MiniJson.Num(c.WorldReputation)},");
            sb.Append("\"trainingFacilities\":");
            sb.Append(c.TrainingFacilities.HasValue ? MiniJson.Num(c.TrainingFacilities.Value) : "null");
            sb.Append(",\"youthFacilities\":");
            sb.Append(c.YouthFacilities.HasValue ? MiniJson.Num(c.YouthFacilities.Value) : "null");
            sb.Append(",\"clubMorale\":");
            sb.Append(c.ClubMorale.HasValue ? MiniJson.Num(c.ClubMorale.Value) : "null");
            sb.Append('}');
        }

        private static bool IsUnhappyText(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string low = raw.ToLowerInvariant();
            for (int i = 0; i < UnhappyKeywords.Length; i++)
            {
                if (low.IndexOf(UnhappyKeywords[i], StringComparison.Ordinal) >= 0)
                    return true;
            }
            return false;
        }

        private static bool ContainsAny(string haystack, params string[] needles)
        {
            if (string.IsNullOrEmpty(haystack) || needles == null) return false;
            for (int i = 0; i < needles.Length; i++)
            {
                if (!string.IsNullOrEmpty(needles[i]) && haystack.IndexOf(needles[i], StringComparison.Ordinal) >= 0)
                    return true;
            }
            return false;
        }

        private static bool IsPlayedOutOfPosition(string lastPos, string naturalPos)
        {
            if (string.IsNullOrWhiteSpace(lastPos) || string.IsNullOrWhiteSpace(naturalPos))
                return false;

            var lastTokens = ExtractPositionTokens(lastPos);
            var natTokens = ExtractPositionTokens(naturalPos);
            if (lastTokens.Count == 0 || natTokens.Count == 0)
                return false;

            foreach (var t in lastTokens)
            {
                if (natTokens.Contains(t))
                    return false;
            }
            return true;
        }

        private static HashSet<string> ExtractPositionTokens(string raw)
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrWhiteSpace(raw)) return set;

            string upper = raw.ToUpperInvariant();

            // Handle FM combined notation like "D (RLC)", "AM (RC)", "M (C)", "WB (L)", "ST (C)"
            if (upper.IndexOf("GK", StringComparison.Ordinal) >= 0) set.Add("GK");
            if (upper.IndexOf("ST", StringComparison.Ordinal) >= 0) set.Add("ST");
            if (upper.IndexOf("DM", StringComparison.Ordinal) >= 0) set.Add("DM");

            for (int i = 0; i < PositionTokens.Length; i++)
            {
                if (upper.IndexOf(PositionTokens[i], StringComparison.Ordinal) >= 0)
                    set.Add(PositionTokens[i]);
            }

            ExpandFmGroupNotation(upper, "WB", set);
            ExpandFmGroupNotation(upper, "AM", set);
            ExpandFmGroupNotation(upper, "D", set);
            ExpandFmGroupNotation(upper, "M", set);

            return set;
        }

        private static void ExpandFmGroupNotation(string upper, string prefix, HashSet<string> dest)
        {
            int idx = 0;
            while (idx < upper.Length)
            {
                int found = upper.IndexOf(prefix + " (", idx, StringComparison.Ordinal);
                if (found < 0) found = upper.IndexOf(prefix + "(", idx, StringComparison.Ordinal);
                if (found < 0) break;

                // Ensure we don't match "M (" inside "AM (" or "DM ("
                if (prefix.Length == 1 && found > 0 && char.IsLetter(upper[found - 1]))
                {
                    idx = found + 1;
                    continue;
                }

                int openParen = upper.IndexOf('(', found + prefix.Length);
                int closeParen = openParen >= 0 ? upper.IndexOf(')', openParen + 1) : -1;
                if (openParen >= 0 && closeParen > openParen)
                {
                    string sides = upper.Substring(openParen + 1, closeParen - openParen - 1);
                    for (int k = 0; k < sides.Length; k++)
                    {
                        char s = sides[k];
                        if (s == 'L' || s == 'R' || s == 'C')
                            dest.Add(prefix + s);
                    }
                    idx = closeParen + 1;
                }
                else
                {
                    idx = found + prefix.Length;
                }
            }
        }
    }

    // Strictly READ-ONLY <10ms full-world RAM scanner for Sugar Daddy / Crisis / Richest clubs
    internal sealed partial class HybridRamEngine
    {
        internal bool ScanWorldSecretIntelClubsRam(
            int limit,
            out List<SecretIntelClubRamRow> sugarDaddies,
            out List<SecretIntelClubRamRow> crisisClubs,
            out int clubsScanned,
            out string error)
        {
            return ScanWorldSecretIntelClubsRam(
                limit,
                out sugarDaddies,
                out crisisClubs,
                out _,
                out clubsScanned,
                out error);
        }

        internal bool ScanWorldSecretIntelClubsRam(
            int limit,
            out List<SecretIntelClubRamRow> sugarDaddies,
            out List<SecretIntelClubRamRow> crisisClubs,
            out List<SecretIntelClubRamRow> richestClubs,
            out int clubsScanned,
            out string error)
        {
            sugarDaddies = new List<SecretIntelClubRamRow>();
            crisisClubs = new List<SecretIntelClubRamRow>();
            richestClubs = new List<SecretIntelClubRamRow>();
            clubsScanned = 0;
            error = "";

            int cap = SecretIntelHelper.ClampRadarLimit(limit);
            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_engine_not_ready");
                return false;
            }

            uint clubTd = _layout != null ? _layout.ClubTypeDescRva : 0U;
            uint finTd = _layout != null ? _layout.ClubFinanceTypeDescRva : 0U;
            uint nationTd = _layout != null ? _layout.NationTypeDescRva : 0U;

            var clubRttiCache = new Dictionary<IntPtr, bool>(16);
            var finRttiCache = new Dictionary<IntPtr, bool>(16);
            var nationRttiCache = new Dictionary<IntPtr, bool>(16);
            byte[] strBuf = new byte[256];

            int clubMinRead = Math.Max(
                ExtendedRamFieldRegistry.ClubFinancePtrOffset + 8,
                RamPhase3Offsets.ClubWorldReputationOffset + 2);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!TryGetEntityVector(ExtendedRamEntityKind.Club, out IntPtr beginPtr, out int count, out string vecErr))
                {
                    error = vecErr;
                    return false;
                }

                var mem = new RamReadRegionCache(_mem);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 500_000 && mem.IsReadable(beginPtr, count * 8);

                var sugars = new List<SecretIntelClubRamRow>(128);
                var crises = new List<SecretIntelClubRamRow>(128);
                var riches = new List<SecretIntelClubRamRow>(128);

                for (int i = 0; i < count; i++)
                {
                    IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                    if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                        continue;

                    IntPtr clubPtr = mem.ReadPtr(slotAddr);
                    if (clubPtr == IntPtr.Zero || !mem.IsReadable(clubPtr, clubMinRead))
                        continue;

                    long clubAddr = clubPtr.ToInt64();
                    IntPtr finPtr = mem.ReadPtr(new IntPtr(clubAddr + ExtendedRamFieldRegistry.ClubFinancePtrOffset));
                    if (finPtr == IntPtr.Zero || !mem.IsReadable(finPtr, RamPhase3Offsets.ClubFinanceMinReadableBytes))
                        continue;

                    long finAddr = finPtr.ToInt64();
                    sbyte sugarCode = (sbyte)mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubSugarDaddyOffset));
                    sbyte embargoType = (sbyte)mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubTransferEmbargoTypeOffset));
                    bool inAdmin = (mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubInAdministrationByteOffset)) & RamPhase3Offsets.ClubInAdministrationBitMask) != 0;
                    int transferBudget = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubTransferBudgetOffset));

                    bool isSugar = sugarCode >= 1 && sugarCode <= 3;
                    bool isCrisis = inAdmin || (embargoType > 0 && embargoType <= 20);
                    bool isRichCandidate = transferBudget >= SecretIntelHelper.RichClubMinTransferBudget && transferBudget <= 2_100_000_000;

                    // Fast reject ~99% of clubs before RTTI / string hydration
                    if (!isSugar && !isCrisis && !isRichCandidate)
                        continue;

                    if (finTd != 0 && !VerifyObjectRttiCached(mem, finTd, finRttiCache, finPtr))
                        continue;
                    if (clubTd != 0 && !VerifyObjectRttiCached(mem, clubTd, clubRttiCache, clubPtr))
                        continue;

                    int liveDbIdx = mem.ReadInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                    if (liveDbIdx != i || liveDbIdx < 0 || liveDbIdx > RefKeyHelper.MaxDbIndex)
                        continue;

                    long liveUid = mem.ReadUInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                    if (liveUid <= 0)
                        continue;

                    int balance = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubBalanceOffset));
                    int wageBudget = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubWageBudgetOffset));
                    bool isFemale = mem.ReadByte(new IntPtr(clubAddr + RamPhase3Offsets.ClubGenderByteOffset)) == 1;

                    long nationUid = 0;
                    IntPtr nationPtr = mem.ReadPtr(new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubNationPtrOffset));
                    if (nationPtr != IntPtr.Zero
                        && mem.IsReadable(nationPtr, 0x10)
                        && (nationTd == 0 || VerifyObjectRttiCached(mem, nationTd, nationRttiCache, nationPtr)))
                    {
                        nationUid = mem.ReadUInt32(new IntPtr(nationPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                    }

                    TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubFullNamePtrOffset), strBuf, out string fullName);
                    TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubShortNamePtrOffset), strBuf, out string shortName);
                    string displayName = !string.IsNullOrWhiteSpace(fullName)
                        ? fullName
                        : (!string.IsNullOrWhiteSpace(shortName) ? shortName : $"Club #{liveUid}");
                    string displayShort = !string.IsNullOrWhiteSpace(shortName) ? shortName : displayName;

                    int worldRep = 0;
                    int rawWorldRep = mem.ReadInt16(new IntPtr(clubAddr + RamPhase3Offsets.ClubWorldReputationOffset));
                    if (rawWorldRep > 0 && rawWorldRep <= 10000)
                        worldRep = rawWorldRep;

                    int mainTeamRep = 0;
                    IntPtr teamsVecSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset);
                    if (mem.IsReadable(teamsVecSlot, 16))
                    {
                        IntPtr vecBegin = mem.ReadPtr(teamsVecSlot);
                        IntPtr vecEnd = mem.ReadPtr(new IntPtr(clubAddr + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset));
                        long span = vecEnd.ToInt64() - vecBegin.ToInt64();
                        if (vecBegin != IntPtr.Zero && span >= 8 && (span & 7L) == 0 && span <= 64 * 8 && mem.IsReadable(vecBegin, 8))
                        {
                            IntPtr mainTeamPtr = mem.ReadPtr(vecBegin);
                            if (mainTeamPtr != IntPtr.Zero)
                            {
                                IntPtr repAddr = new IntPtr(mainTeamPtr.ToInt64() + ExtendedRamFieldRegistry.TeamReputationOffset);
                                if (mem.IsReadable(repAddr, 2))
                                {
                                    int rawTRep = mem.ReadInt16(repAddr);
                                    if (rawTRep > 0 && rawTRep <= 10000)
                                        mainTeamRep = rawTRep;
                                }
                            }
                        }
                    }

                    int? trainingFac = null;
                    int? youthFac = null;
                    int? clubMorale = null;
                    IntPtr extraSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.ClubExtraPtrOffset);
                    if (mem.IsReadable(extraSlot, 8))
                    {
                        IntPtr extraPtr = mem.ReadPtr(extraSlot);
                        if (extraPtr != IntPtr.Zero && mem.IsReadable(extraPtr, 0x130))
                        {
                            long extraAddr = extraPtr.ToInt64();
                            sbyte tr = (sbyte)mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubTrainingFacilitiesOffset));
                            sbyte yf = (sbyte)mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubYouthFacilitiesOffset));
                            sbyte jc = (sbyte)mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubJuniorCoachingOffset));
                            sbyte yr = (sbyte)mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubYouthRecruitmentOffset));
                            if (tr >= -1 && tr <= 25 && yf >= -1 && yf <= 25 && jc >= -1 && jc <= 25 && yr >= -1 && yr <= 25)
                            {
                                if (tr > 0) trainingFac = tr;
                                if (yf > 0) youthFac = yf;
                                sbyte cm = (sbyte)mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubMoraleOffset));
                                if (cm >= 0 && cm <= 20) clubMorale = cm;
                            }
                        }
                    }

                    var row = new SecretIntelClubRamRow
                    {
                        RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, liveUid, liveDbIdx),
                        Uid = liveUid,
                        DbIndex = liveDbIdx,
                        Name = displayName,
                        ShortName = displayShort,
                        NationUid = nationUid,
                        IsFemale = isFemale,
                        SugarDaddy = isSugar ? sugarCode : 0,
                        Balance = balance,
                        TransferBudget = transferBudget,
                        WageBudget = wageBudget,
                        TransferEmbargoType = embargoType > 0 ? embargoType : 0,
                        InAdministration = inAdmin,
                        Reputation = mainTeamRep > 0 ? mainTeamRep : worldRep,
                        WorldReputation = worldRep,
                        TrainingFacilities = trainingFac,
                        YouthFacilities = youthFac,
                        ClubMorale = clubMorale
                    };

                    if (isSugar) sugars.Add(row);
                    if (isCrisis) crises.Add(row);
                    if (isRichCandidate) riches.Add(row);
                }

                if (TryGetEntityVector(ExtendedRamEntityKind.Club, out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    sugars.Sort(SecretIntelHelper.CompareSugarDaddyClubs);
                    crises.Sort(SecretIntelHelper.CompareCrisisClubs);
                    riches.Sort(SecretIntelHelper.CompareRichestClubs);

                    if (sugars.Count > cap) sugars.RemoveRange(cap, sugars.Count - cap);
                    if (crises.Count > cap) crises.RemoveRange(cap, crises.Count - cap);
                    int richCap = Math.Min(cap, 30);
                    if (riches.Count > richCap) riches.RemoveRange(richCap, riches.Count - richCap);

                    sugarDaddies = sugars;
                    crisisClubs = crises;
                    richestClubs = riches;
                    clubsScanned = count;
                    return true;
                }
            }

            error = "club_vec_reallocated_mid_scan";
            return false;
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class SecretIntelLoanWatchRow
        {
            public string RefKey = "";
            public long Uid;
            public string Name = "";
            public long Age;
            public string Position = "";
            public string NaturalPosition = "";
            public int Ca;
            public int Pa;
            public string LoanClubName = "";
            public long LoanClubUid;
            public string LoanClubRefKey = "";
            public int Appearances;
            public int Goals;
            public int Assists;
            public double AverageRating;
            public string Happiness = "";
            public string LastPositionPlayed = "";
            public string ReportComments = "";
            public bool CanRecall;
            public string AlertSeverity = "ok";
            public string AlertReason = "";
        }

        private void SecretIntelReadChildProps(
            TypedValue containerTv,
            List<string> propNames,
            int waitMs,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Dictionary<string, TypedValue> extraCtx,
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
                    string prop = propNames[i];
                    var val = ReadDynamicProp(dynRef, prop);
                    if (val != null && !val.IsNull)
                        dict[prop] = val;
                }
                onDone(dict);
                return;
            }

            Il2CppSystem.Object obj = null;
            try { obj = containerTv.Get(); } catch { }
            if (obj == null)
            {
                onDone(new Dictionary<string, TypedValue>());
                return;
            }

            BindObjPropsWithContextCore(
                obj,
                propNames,
                waitMs,
                false,
                _cachedMgrRef,
                teamCtx ?? _cachedTeamRef,
                clubCtx ?? _cachedClubRef,
                extraCtx,
                null,
                SettleDebounceMs,
                (vals, _keys, _scope) => onDone(vals ?? new Dictionary<string, TypedValue>()));
        }

        private List<SecretIntelAttributeGapRow> SecretIntelComputeRamSquadGaps(
            long clubUid,
            int clubDbIdx,
            out int sampleSize,
            out string teamName)
        {
            sampleSize = 0;
            teamName = "Đội 1";

            if (_ramEngine == null || !_ramEngine.IsReady || (clubUid <= 0 && clubDbIdx < 0))
                return new List<SecretIntelAttributeGapRow>();

            var teamsRes = _ramEngine.ReadClubTeamsRaw(clubUid, clubDbIdx);
            if (teamsRes == null || !teamsRes.Ok || teamsRes.Teams == null || teamsRes.Teams.Count == 0)
                return new List<SecretIntelAttributeGapRow>();

            RamClubTeamRaw primaryTeam = null;
            if (_cachedTeamRef != null
                && TryExtractDbIndex(_cachedTeamRef, out int teamTableType, out int managedTeamDbIdx)
                && teamTableType == (int)DatabaseTableType.Team
                && managedTeamDbIdx >= 0)
            {
                primaryTeam = teamsRes.Teams.FirstOrDefault(t => t.TeamDbIndex == managedTeamDbIdx && t.Players != null && t.Players.Count > 0);
            }

            if (primaryTeam == null)
            {
                bool managedIsWomen = teamsRes.IsWomenClub;
                primaryTeam = teamsRes.Teams.FirstOrDefault(t => t.IsWomenClub == managedIsWomen && t.Category == "senior" && t.Players != null && t.Players.Count > 0)
                    ?? teamsRes.Teams.FirstOrDefault(t => t.IsWomenClub == managedIsWomen && t.Players != null && t.Players.Count > 0)
                    ?? teamsRes.Teams.FirstOrDefault(t => t.Category == "senior" && t.Players != null && t.Players.Count > 0)
                    ?? teamsRes.Teams.FirstOrDefault(t => t.Players != null && t.Players.Count > 0);
            }
            if (primaryTeam == null || primaryTeam.Players == null || primaryTeam.Players.Count == 0)
                return new List<SecretIntelAttributeGapRow>();

            if (!string.IsNullOrWhiteSpace(primaryTeam.FallbackName))
                teamName = primaryTeam.FallbackName;

            var outfieldMaps = new List<Dictionary<string, int>>(primaryTeam.Players.Count);
            var allMaps = new List<Dictionary<string, int>>(primaryTeam.Players.Count);

            for (int i = 0; i < primaryTeam.Players.Count; i++)
            {
                var p = primaryTeam.Players[i];
                if (p == null || p.Uid <= 0) continue;
                if (_ramEngine.TryReadPlayerTacticsRam(p.DbIndex, p.Uid, out var tSnap) && tSnap != null && tSnap.Attrs != null)
                {
                    var posFiltered = SecretIntelHelper.BuildPositionAwareSquadGapAttrMap(tSnap.Attrs, tSnap.PositionRatings, p.IsGoalkeeper);
                    if (posFiltered != null && posFiltered.Count > 0)
                        outfieldMaps.Add(posFiltered);
                    if (!p.IsGoalkeeper)
                        allMaps.Add(tSnap.Attrs);
                }
            }

            var targetMaps = outfieldMaps.Count >= 5 ? outfieldMaps : allMaps;
            sampleSize = targetMaps.Count;
            return SecretIntelHelper.ComputeSquadAttributeGaps(targetMaps, SecretIntelHelper.EliteAttributeBenchmark);
        }

        private static string SecretIntelSerializeRadarJson(
            long elapsedMs,
            long ramScanMs,
            bool ramReady,
            string ramError,
            int clubsScanned,
            string managedClubName,
            long managedClubUid,
            int managedClubDbIdx,
            bool isInTakeover,
            bool chairmanSelling,
            bool isEmergingSugarDaddy,
            string mediaSpeculation,
            string sugarDaddyDebug,
            string embargoDebug,
            string escDebugSummary,
            long loanCountReported,
            List<SecretIntelClubRamRow> sugarDaddies,
            List<SecretIntelClubRamRow> crisisClubs,
            List<SecretIntelClubRamRow> richestClubs,
            List<SecretIntelLoanWatchRow> loanWatch,
            List<SecretIntelAttributeGapRow> gapRows,
            int gapSampleSize,
            string gapTeamName)
        {
            var sb = new StringBuilder(8192);
            sb.Append("{\"ok\":true,");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            sb.Append($"\"ramScanMs\":{MiniJson.Num(ramScanMs)},");
            sb.Append($"\"ramReady\":{(ramReady ? "true" : "false")},");
            sb.Append($"\"ramError\":{MiniJson.Esc(ramError ?? "")},");
            sb.Append($"\"clubsScanned\":{MiniJson.Num(clubsScanned)},");

            sb.Append("\"managedClub\":{");
            sb.Append($"\"name\":{MiniJson.Esc(managedClubName ?? "")},");
            sb.Append($"\"uid\":{MiniJson.Num(managedClubUid)},");
            sb.Append($"\"dbIndex\":{MiniJson.Num(managedClubDbIdx)},");
            sb.Append($"\"isInTakeoverProcess\":{(isInTakeover ? "true" : "false")},");
            sb.Append($"\"chairmanLookingToSell\":{(chairmanSelling ? "true" : "false")},");
            sb.Append($"\"isEmergingSugarDaddy\":{(isEmergingSugarDaddy ? "true" : "false")},");
            sb.Append($"\"managerMediaSpeculation\":{MiniJson.Esc(mediaSpeculation ?? "")},");
            sb.Append($"\"sugarDaddyDebug\":{MiniJson.Esc(sugarDaddyDebug ?? "")},");
            sb.Append($"\"embargoDebug\":{MiniJson.Esc(embargoDebug ?? "")},");
            sb.Append($"\"escDebugSummary\":{MiniJson.Esc(escDebugSummary ?? "")},");
            sb.Append($"\"playersOutOnLoanCount\":{MiniJson.Num(loanCountReported > 0 ? loanCountReported : (loanWatch != null ? loanWatch.Count : 0))}");
            sb.Append("},");

            sb.Append("\"sugarDaddies\":[");
            if (sugarDaddies != null)
            {
                for (int i = 0; i < sugarDaddies.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    SecretIntelHelper.AppendClubRowJson(sb, sugarDaddies[i]);
                }
            }
            sb.Append("],");

            sb.Append("\"crisisClubs\":[");
            if (crisisClubs != null)
            {
                for (int i = 0; i < crisisClubs.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    SecretIntelHelper.AppendClubRowJson(sb, crisisClubs[i]);
                }
            }
            sb.Append("],");

            sb.Append("\"richestClubs\":[");
            if (richestClubs != null)
            {
                for (int i = 0; i < richestClubs.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    SecretIntelHelper.AppendClubRowJson(sb, richestClubs[i]);
                }
            }
            sb.Append("],");

            sb.Append("\"loanWatch\":[");
            if (loanWatch != null)
            {
                for (int i = 0; i < loanWatch.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    var lw = loanWatch[i];
                    sb.Append('{');
                    sb.Append($"\"refKey\":{MiniJson.Esc(lw.RefKey ?? "")},");
                    sb.Append($"\"uid\":{MiniJson.Num(lw.Uid)},");
                    sb.Append($"\"name\":{MiniJson.Esc(lw.Name ?? "")},");
                    sb.Append($"\"age\":{MiniJson.Num(lw.Age)},");
                    sb.Append($"\"position\":{MiniJson.Esc(lw.Position ?? "")},");
                    sb.Append($"\"naturalPosition\":{MiniJson.Esc(lw.NaturalPosition ?? "")},");
                    sb.Append($"\"ca\":{MiniJson.Num(lw.Ca)},");
                    sb.Append($"\"pa\":{MiniJson.Num(lw.Pa)},");
                    sb.Append($"\"loanClubName\":{MiniJson.Esc(lw.LoanClubName ?? "")},");
                    sb.Append($"\"loanClubUid\":{MiniJson.Num(lw.LoanClubUid)},");
                    sb.Append($"\"loanClubRefKey\":{MiniJson.Esc(lw.LoanClubRefKey ?? "")},");
                    sb.Append($"\"appearances\":{MiniJson.Num(lw.Appearances)},");
                    sb.Append($"\"goals\":{MiniJson.Num(lw.Goals)},");
                    sb.Append($"\"assists\":{MiniJson.Num(lw.Assists)},");
                    sb.Append($"\"averageRating\":{MiniJson.Num(lw.AverageRating)},");
                    sb.Append($"\"happiness\":{MiniJson.Esc(lw.Happiness ?? "")},");
                    sb.Append($"\"lastPositionPlayed\":{MiniJson.Esc(lw.LastPositionPlayed ?? "")},");
                    sb.Append($"\"reportComments\":{MiniJson.Esc(lw.ReportComments ?? "")},");
                    sb.Append($"\"canRecall\":{(lw.CanRecall ? "true" : "false")},");
                    sb.Append($"\"alertSeverity\":{MiniJson.Esc(lw.AlertSeverity ?? "ok")},");
                    sb.Append($"\"alertReason\":{MiniJson.Esc(lw.AlertReason ?? "")}");
                    sb.Append('}');
                }
            }
            sb.Append("],");

            sb.Append("\"squadAttributeGaps\":{");
            sb.Append($"\"benchmark\":{MiniJson.Num(SecretIntelHelper.EliteAttributeBenchmark)},");
            sb.Append($"\"sampleSize\":{MiniJson.Num(gapSampleSize)},");
            sb.Append($"\"teamName\":{MiniJson.Esc(gapTeamName ?? "Đội 1")},");
            sb.Append("\"items\":[");
            if (gapRows != null)
            {
                for (int i = 0; i < gapRows.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    var g = gapRows[i];
                    sb.Append('{');
                    sb.Append($"\"key\":{MiniJson.Esc(g.Key ?? "")},");
                    sb.Append($"\"label\":{MiniJson.Esc(g.Label ?? "")},");
                    sb.Append($"\"category\":{MiniJson.Esc(g.Category ?? "")},");
                    sb.Append($"\"squadAverage\":{MiniJson.Num(g.SquadAverage)},");
                    sb.Append($"\"benchmark\":{MiniJson.Num(g.Benchmark)},");
                    sb.Append($"\"gap\":{MiniJson.Num(g.Gap)},");
                    sb.Append($"\"severity\":{MiniJson.Esc(g.Severity ?? "ok")},");
                    sb.Append($"\"sampleSize\":{MiniJson.Num(g.SampleSize)}");
                    sb.Append('}');
                }
            }
            sb.Append("]}}");
            return sb.ToString();
        }

        // ==================== GET /api/intel/radar?limit=60 ====================
        private void HandleSecretIntelRadar(int limit, Action<string> onDone)
        {
            if (onDone == null) return;
            int doneFlag = 0;
            Action<string> finish = json => { if (Interlocked.Exchange(ref doneFlag, 1) == 0) onDone(json); };

            var totalSw = Stopwatch.StartNew();
            try
            {
                int cap = SecretIntelHelper.ClampRadarLimit(limit);

                EnsureRamEngineReady();
                var ramSw = Stopwatch.StartNew();
                bool ramReady = _ramEngine != null && _ramEngine.IsReady;
                string ramErr = ramReady ? "" : (_ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready"));
                List<SecretIntelClubRamRow> sugarDaddies = new List<SecretIntelClubRamRow>();
                List<SecretIntelClubRamRow> crisisClubs = new List<SecretIntelClubRamRow>();
                List<SecretIntelClubRamRow> richestClubs = new List<SecretIntelClubRamRow>();
                int clubsScanned = 0;

                if (ramReady)
                {
                    if (!_ramEngine.ScanWorldSecretIntelClubsRam(cap, out sugarDaddies, out crisisClubs, out richestClubs, out clubsScanned, out string scanErr))
                    {
                        ramErr = scanErr ?? "world_club_scan_failed";
                    }
                }
                ramSw.Stop();
                long ramScanMs = ramSw.ElapsedMilliseconds;

                if (!EnsureSubsystems(out _))
                {
                    var fallbackGaps = SecretIntelComputeRamSquadGaps(_cachedClubUid, -1, out int fbSample, out string fbTeam);
                    totalSw.Stop();
                    finish(SecretIntelSerializeRadarJson(
                        totalSw.ElapsedMilliseconds, ramScanMs, ramReady, ramErr, clubsScanned,
                        "", _cachedClubUid, -1, false, false, false, "", "", "", "", 0,
                        sugarDaddies, crisisClubs, richestClubs, new List<SecretIntelLoanWatchRow>(),
                        fallbackGaps, fbSample, fbTeam));
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        var clubRef = _cachedClubRef;
                        if (clubRef == null)
                        {
                            var noClubGaps = SecretIntelComputeRamSquadGaps(_cachedClubUid, -1, out int ncSample, out string ncTeam);
                            totalSw.Stop();
                            finish(SecretIntelSerializeRadarJson(
                                totalSw.ElapsedMilliseconds, ramScanMs, ramReady, ramErr, clubsScanned,
                                "", _cachedClubUid, -1, false, false, false, "", "", "", "", 0,
                                sugarDaddies, crisisClubs, richestClubs, new List<SecretIntelLoanWatchRow>(),
                                noClubGaps, ncSample, ncTeam));
                            return;
                        }

                        CaptureSaveGuid(clubRef);
                        int clubDbIdx = ExtractCategoryDbIndex(clubRef, EntityCategory.Club);
                        var clubProps = new List<string>
                        {
                            "Name",
                            "UniqueId",
                            "IsInTakeoverProcess",
                            "ChairmanLookingToSellNotInTakeover",
                            "IsEmergingFrontEndSugarDaddyClub",
                            "DebugManagerMediaSpeculation",
                            "FinanceDebugSugarDaddyType",
                            "FinanceDebugEmbargo",
                            "DebugEscString",
                            "PlayersOutOnLoan",
                            "PlayersOutOnLoanCount"
                        };

                        BindObjPropsWithContext(clubRef, clubProps, 600, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _clubScope) =>
                        {
                            try
                            {
                                string clubName = MiniJson.CleanRichText(TvToStrOrDyn(cVals.GetValueOrDefault("Name")));
                                long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? _cachedClubUid;
                                if (clubUid > 0) _cachedClubUid = clubUid;

                                bool isInTakeover = TvToBool(cVals.GetValueOrDefault("IsInTakeoverProcess"));
                                bool chairmanSelling = TvToBool(cVals.GetValueOrDefault("ChairmanLookingToSellNotInTakeover"));
                                bool isEmergingSugar = TvToBool(cVals.GetValueOrDefault("IsEmergingFrontEndSugarDaddyClub"));
                                string mediaSpec = MiniJson.CleanRichText(TvToStrOrDyn(cVals.GetValueOrDefault("DebugManagerMediaSpeculation")));
                                string sugarDebug = MiniJson.CleanRichText(TvToStrOrDyn(cVals.GetValueOrDefault("FinanceDebugSugarDaddyType")));
                                string embargoDebug = MiniJson.CleanRichText(TvToStrOrDyn(cVals.GetValueOrDefault("FinanceDebugEmbargo")));
                                string escDebug = MiniJson.CleanRichText(TvToStrOrDyn(cVals.GetValueOrDefault("DebugEscString")));
                                long loanCountReported = TvToLongOrDyn(cVals.GetValueOrDefault("PlayersOutOnLoanCount")) ?? 0;

                                var gapRows = SecretIntelComputeRamSquadGaps(clubUid, clubDbIdx, out int gapSampleSize, out string gapTeamName);

                                Il2CppSystem.Collections.Generic.List<TypedValue> loanTvList = null;
                                try { loanTvList = cVals.GetValueOrDefault("PlayersOutOnLoan")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }

                                if (loanTvList == null || loanTvList.Count == 0)
                                {
                                    totalSw.Stop();
                                    finish(SecretIntelSerializeRadarJson(
                                        totalSw.ElapsedMilliseconds, ramScanMs, ramReady, ramErr, clubsScanned,
                                        clubName, clubUid, clubDbIdx, isInTakeover, chairmanSelling, isEmergingSugar,
                                        mediaSpec, sugarDebug, embargoDebug, escDebug, loanCountReported,
                                        sugarDaddies, crisisClubs, richestClubs, new List<SecretIntelLoanWatchRow>(),
                                        gapRows, gapSampleSize, gapTeamName));
                                    return;
                                }

                                int loanTake = Math.Min(loanTvList.Count, SecretIntelHelper.MaxLoanWatchRead);
                                var loanRows = new SecretIntelLoanWatchRow[loanTake];
                                var loanPlayerProps = new List<string>
                                {
                                    "Name",
                                    "UniqueId",
                                    "Age",
                                    "PositionCombinedString",
                                    "NaturalPositionShortString",
                                    "LoanClub",
                                    "LoanAppearances",
                                    "LoanGoals",
                                    "LoanAssists",
                                    "LoanAverageRating",
                                    "LoanHappiness",
                                    "LoanLastPositionPlayed",
                                    "LoanMostUsedPositionRoleData",
                                    "LoanReportComments",
                                    "CanHumanTerminateLoan"
                                };

                                BoundedAsyncWindow.Run(
                                    loanTake,
                                    BoundedAsyncWindow.DefaultBindWindow,
                                    (slotIdx, finishSlot) =>
                                    {
                                        int capturedIdx = slotIdx;
                                        InteropReference pref = null;
                                        try { pref = loanTvList[capturedIdx]?.Get()?.TryCast<InteropReference>(); } catch { }
                                        if (pref == null)
                                        {
                                            finishSlot();
                                            return;
                                        }

                                        CaptureSaveGuid(pref);
                                        BindObjPropsWithContext(pref, loanPlayerProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (pVals, _pScope) =>
                                        {
                                            try
                                            {
                                                long pUid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                int pDbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                string pRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, pDbIdx, $"loan_{MiniJson.Num(capturedIdx)}");
                                                CacheEntity(pRefKey, pref);
                                                if (pUid > 0) CacheEntity($"p_{MiniJson.Num(pUid)}", pref);

                                                string pName = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("Name")));
                                                long pAge = TvToLongOrDyn(pVals.GetValueOrDefault("Age")) ?? 0;
                                                string combinedPos = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("PositionCombinedString")));
                                                string natPos = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("NaturalPositionShortString")));
                                                if (string.IsNullOrEmpty(combinedPos)) combinedPos = natPos;
                                                if (string.IsNullOrEmpty(natPos)) natPos = combinedPos;

                                                int apps = (int)(TvToStatLong(pVals.GetValueOrDefault("LoanAppearances")) ?? 0);
                                                int goals = (int)(TvToStatLong(pVals.GetValueOrDefault("LoanGoals")) ?? 0);
                                                int assists = (int)(TvToStatLong(pVals.GetValueOrDefault("LoanAssists")) ?? 0);
                                                double avgRating = TvToStatDouble(pVals.GetValueOrDefault("LoanAverageRating")) ?? 0.0;
                                                string happy = SecretIntelHelper.FormatLoanHappiness(TvToStrOrDyn(pVals.GetValueOrDefault("LoanHappiness")));

                                                string lastPos = "";
                                                var mostUsedTv = pVals.GetValueOrDefault("LoanMostUsedPositionRoleData");
                                                if (mostUsedTv != null && !mostUsedTv.IsNull)
                                                {
                                                    DynamicReference muDyn = null;
                                                    try { muDyn = mostUsedTv.Get()?.TryCast<DynamicReference>(); } catch { }
                                                    if (muDyn != null)
                                                    {
                                                        string pStr = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(muDyn, "Posi", Cc("Posi")))).Trim();
                                                        string rStr = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(muDyn, "Posj", Cc("Posj")))).Trim();
                                                        if (!string.IsNullOrEmpty(pStr) && !string.Equals(pStr, "Không có", StringComparison.OrdinalIgnoreCase) && !string.Equals(pStr, "None", StringComparison.OrdinalIgnoreCase))
                                                        {
                                                            lastPos = (!string.IsNullOrEmpty(rStr) && !string.Equals(rStr, "Không có", StringComparison.OrdinalIgnoreCase) && !string.Equals(rStr, "None", StringComparison.OrdinalIgnoreCase))
                                                                ? $"{pStr} ({rStr})"
                                                                : pStr;
                                                        }
                                                    }
                                                }
                                                if (string.IsNullOrEmpty(lastPos))
                                                    lastPos = SecretIntelHelper.DecodeLoanPositionBitmask(TvToStrOrDyn(pVals.GetValueOrDefault("LoanLastPositionPlayed")));

                                                string comments = "";
                                                var commentsTv = pVals.GetValueOrDefault("LoanReportComments");
                                                var commentList = TryGetTypedList(commentsTv);
                                                if (commentList != null && commentList.Count > 0)
                                                {
                                                    var rawComments = new List<string>(Math.Min(commentList.Count, 6));
                                                    int cCap = Math.Min(commentList.Count, 6);
                                                    for (int ci = 0; ci < cCap; ci++)
                                                    {
                                                        try { rawComments.Add(TvToStrOrDyn(commentList[ci])); } catch { }
                                                    }
                                                    comments = SecretIntelHelper.JoinCleanLoanComments(rawComments);
                                                }
                                                else
                                                {
                                                    comments = SecretIntelHelper.JoinCleanLoanComments(new[] { TvToStrOrDyn(commentsTv) });
                                                }
                                                bool canRecall = TvToBool(pVals.GetValueOrDefault("CanHumanTerminateLoan"));

                                                int ca = 0;
                                                int pa = 0;
                                                if (ramReady && pUid > 0 && _ramEngine.TryReadPlayerTacticsRam(pDbIdx, pUid, out var ramSnap) && ramSnap != null)
                                                {
                                                    ca = ramSnap.Ca;
                                                    pa = ramSnap.Pa;
                                                }

                                                var alert = SecretIntelHelper.EvaluateLoanRecallAlert(apps, avgRating, happy, lastPos, natPos);

                                                var row = new SecretIntelLoanWatchRow
                                                {
                                                    RefKey = pRefKey,
                                                    Uid = pUid,
                                                    Name = string.IsNullOrEmpty(pName) ? $"Player #{pUid}" : pName,
                                                    Age = pAge,
                                                    Position = combinedPos,
                                                    NaturalPosition = natPos,
                                                    Ca = ca,
                                                    Pa = pa,
                                                    Appearances = apps,
                                                    Goals = goals,
                                                    Assists = assists,
                                                    AverageRating = Math.Round(avgRating, 2),
                                                    Happiness = happy,
                                                    LastPositionPlayed = lastPos,
                                                    ReportComments = comments,
                                                    CanRecall = canRecall,
                                                    AlertSeverity = alert.Severity,
                                                    AlertReason = alert.Reason
                                                };

                                                var loanClubTv = pVals.GetValueOrDefault("LoanClub");
                                                InteropReference loanClubRef = null;
                                                try { loanClubRef = loanClubTv?.Get()?.TryCast<InteropReference>(); } catch { }

                                                if (loanClubRef != null)
                                                {
                                                    CaptureSaveGuid(loanClubRef);
                                                    BindObjPropsWithContext(loanClubRef, new List<string> { "Name", "ShortName", "UniqueId" }, 240, false, _cachedMgrRef, _cachedTeamRef, clubRef, (lcVals, _lcScope) =>
                                                    {
                                                        try
                                                        {
                                                            string lcName = MiniJson.CleanRichText(TvToStrOrDyn(lcVals.GetValueOrDefault("Name")));
                                                            if (string.IsNullOrEmpty(lcName))
                                                                lcName = MiniJson.CleanRichText(TvToStrOrDyn(lcVals.GetValueOrDefault("ShortName")));
                                                            long lcUid = TvToLong(lcVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                            int lcDb = ExtractCategoryDbIndex(loanClubRef, EntityCategory.Club);
                                                            string lcKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, lcUid, lcDb, $"lclub_{MiniJson.Num(capturedIdx)}");
                                                            if (!string.IsNullOrEmpty(lcKey)) CacheEntity(lcKey, loanClubRef);

                                                            row.LoanClubName = lcName;
                                                            row.LoanClubUid = lcUid;
                                                            row.LoanClubRefKey = lcKey;
                                                        }
                                                        catch { }
                                                        loanRows[capturedIdx] = row;
                                                        finishSlot();
                                                    });
                                                    return;
                                                }

                                                row.LoanClubName = MiniJson.CleanRichText(TvToStrOrDyn(loanClubTv));
                                                loanRows[capturedIdx] = row;
                                                finishSlot();
                                            }
                                            catch
                                            {
                                                finishSlot();
                                            }
                                        });
                                    },
                                    () =>
                                    {
                                        var finalLoans = new List<SecretIntelLoanWatchRow>(loanTake);
                                        for (int j = 0; j < loanRows.Length; j++)
                                        {
                                            if (loanRows[j] != null)
                                                finalLoans.Add(loanRows[j]);
                                        }
                                        finalLoans.Sort((a, b) =>
                                        {
                                            int sevCmp = SecretIntelHelper.GetSeveritySortRank(a.AlertSeverity)
                                                .CompareTo(SecretIntelHelper.GetSeveritySortRank(b.AlertSeverity));
                                            if (sevCmp != 0) return sevCmp;
                                            int paCmp = b.Pa.CompareTo(a.Pa);
                                            if (paCmp != 0) return paCmp;
                                            return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
                                        });

                                        totalSw.Stop();
                                        finish(SecretIntelSerializeRadarJson(
                                            totalSw.ElapsedMilliseconds, ramScanMs, ramReady, ramErr, clubsScanned,
                                            clubName, clubUid, clubDbIdx, isInTakeover, chairmanSelling, isEmergingSugar,
                                            mediaSpec, sugarDebug, embargoDebug, escDebug, loanCountReported,
                                            sugarDaddies, crisisClubs, richestClubs, finalLoans,
                                            gapRows, gapSampleSize, gapTeamName));
                                    });
                            }
                            catch (Exception ex)
                            {
                                totalSw.Stop();
                                finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(totalSw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        totalSw.Stop();
                        finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(totalSw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            }
            catch (Exception ex)
            {
                totalSw.Stop();
                finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(totalSw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        // ==================== GET /api/intel/work-permit?refKey=... ====================
        private void HandleWorkPermitIntel(string personRefKey, Action<string> onDone)
        {
            if (onDone == null) return;
            int doneFlag = 0;
            Action<string> finish = json => { if (Interlocked.Exchange(ref doneFlag, 1) == 0) onDone(json); };

            var sw = Stopwatch.StartNew();
            try
            {
                string trimmedKey = (personRefKey ?? "").Trim();
                if (string.IsNullOrEmpty(trimmedKey))
                {
                    finish("{\"ok\":false,\"error\":\"Thiếu refKey cầu thủ để kiểm tra Work Permit\"}");
                    return;
                }

                if (!EnsureSubsystems(out var subErr))
                {
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(subErr)}}}");
                    return;
                }

                EnsureRamEngineReady();
                EnsureContextRefsThen(() =>
                {
                    ResolveEntity("person", trimmedKey, (personRef, rErr) =>
                    {
                        if (personRef == null)
                        {
                            sw.Stop();
                            finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(rErr ?? "Không tìm thấy cầu thủ")}}}");
                            return;
                        }

                        CaptureSaveGuid(personRef);
                        var extraCtx = new Dictionary<string, TypedValue>();
                        if (_cachedTeamRef != null)
                            extraCtx["BuyingTeam"] = TypedValue.Create(_cachedTeamRef);

                        var personProps = new List<string>
                        {
                            "Name",
                            "UniqueId",
                            "PositionCombinedString",
                            "NaturalPositionShortString",
                            "Age",
                            "NationalityText",
                            "BrexitWorkPermitPoints",
                            "WorkPermitChance",
                            "RequiresPlayingWorkPermit",
                            "DebugWorkPermitPointsInfo",
                            "WorkPermitData"
                        };

                        BindObjPropsWithContextCore(
                            personRef,
                            personProps,
                            650,
                            false,
                            _cachedMgrRef,
                            _cachedTeamRef,
                            _cachedClubRef,
                            extraCtx,
                            null,
                            SettleDebounceMs,
                            (pVals, _pKeys, _pScope) =>
                            {
                                try
                                {
                                    long pUid = TvToLong(pVals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int pDbIdx = ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                                    string resolvedRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, pDbIdx, trimmedKey);
                                    CacheEntity(resolvedRefKey, personRef);
                                    if (pUid > 0) CacheEntity($"p_{MiniJson.Num(pUid)}", personRef);

                                    string pName = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("Name")));
                                    string pPos = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("PositionCombinedString")));
                                    if (string.IsNullOrEmpty(pPos))
                                        pPos = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("NaturalPositionShortString")));
                                    long pAge = TvToLongOrDyn(pVals.GetValueOrDefault("Age")) ?? 0;
                                    string pNat = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("NationalityText")));

                                    long? rawPts = TvToLongOrDyn(pVals.GetValueOrDefault("BrexitWorkPermitPoints"));
                                    int? points = (rawPts.HasValue && rawPts.Value >= 0) ? (int?)rawPts.Value : null;
                                    string pointsDebug = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("DebugWorkPermitPointsInfo")));
                                    string wpChance = MiniJson.CleanRichText(TvToStrOrDyn(pVals.GetValueOrDefault("WorkPermitChance")));
                                    var reqTv = pVals.GetValueOrDefault("RequiresPlayingWorkPermit");
                                    bool? requiresPermit = (reqTv != null && !reqTv.IsNull) ? (bool?)TvToBool(reqTv) : null;

                                    int ca = 0;
                                    int pa = 0;
                                    if (_ramEngine != null && _ramEngine.IsReady && pUid > 0
                                        && _ramEngine.TryReadPlayerTacticsRam(pDbIdx, pUid, out var ramSnap) && ramSnap != null)
                                    {
                                        ca = ramSnap.Ca;
                                        pa = ramSnap.Pa;
                                    }

                                    var wpDataTv = pVals.GetValueOrDefault("WorkPermitData");
                                    var wpProps = new List<string>
                                    {
                                        "WorkPermitStatus",
                                        "WorkPermitFutureApplicationWouldBeGranted",
                                        "WorkPermitFutureApplicationFeedback",
                                        "WorkPermitCriteriaIntro",
                                        "WorkPermitCriteria",
                                        "WorkPermitEscExplanation",
                                        "WorkPermitEscSlotsAllowed",
                                        "WorkPermitEscSlotsEmpty",
                                        "WorkPermitEscSlotsFull",
                                        "WorkPermitApplicationCost",
                                        "WorkPermitAppealCost",
                                        "WorkPermitHasCurrentApplication",
                                        "WorkPermitCurrentApplicationStatus",
                                        "WorkPermitCurrentApplicationDetails",
                                        "WorkPermitDaysBeforeApplicationAllowed",
                                        "WorkPermitEscMatchesPlayed",
                                        "WorkPermitEscCurrentGamesPlayedPercentage",
                                        "WorkPermitEscRequiredGamesPlayedPercentage",
                                        "EndDate"
                                    };

                                    SecretIntelReadChildProps(wpDataTv, wpProps, 600, _cachedTeamRef, _cachedClubRef, extraCtx, wpVals =>
                                    {
                                        try
                                        {
                                            string wpStatus = SecretIntelHelper.SanitizeWorkPermitText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitStatus")));
                                            var grantTv = wpVals.GetValueOrDefault("WorkPermitFutureApplicationWouldBeGranted");
                                            bool? wouldGrant = (grantTv != null && !grantTv.IsNull) ? (bool?)TvToBool(grantTv) : null;
                                            string feedback = MiniJson.CleanRichText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitFutureApplicationFeedback")));
                                            string criteriaIntro = MiniJson.CleanRichText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitCriteriaIntro")));
                                            string escExplanation = MiniJson.CleanRichText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitEscExplanation")));

                                            long? escAllowed = TvToLongOrDyn(wpVals.GetValueOrDefault("WorkPermitEscSlotsAllowed"));
                                            long? escEmpty = TvToLongOrDyn(wpVals.GetValueOrDefault("WorkPermitEscSlotsEmpty"));
                                            long? escFull = TvToLongOrDyn(wpVals.GetValueOrDefault("WorkPermitEscSlotsFull"));
                                            long? escMatches = TvToLongOrDyn(wpVals.GetValueOrDefault("WorkPermitEscMatchesPlayed"));
                                            double? escCurPct = TvToStatDouble(wpVals.GetValueOrDefault("WorkPermitEscCurrentGamesPlayedPercentage"));
                                            double? escReqPct = TvToStatDouble(wpVals.GetValueOrDefault("WorkPermitEscRequiredGamesPlayedPercentage"));

                                            string appCost = SecretIntelHelper.SanitizeWorkPermitText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitApplicationCost")));
                                            string appealCost = SecretIntelHelper.SanitizeWorkPermitText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitAppealCost")));
                                            bool hasCurrentApp = TvToBool(wpVals.GetValueOrDefault("WorkPermitHasCurrentApplication"));
                                            string curAppStatus = SecretIntelHelper.SanitizeWorkPermitText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitCurrentApplicationStatus")));
                                            string curAppDetails = MiniJson.CleanRichText(TvToStrOrDyn(wpVals.GetValueOrDefault("WorkPermitCurrentApplicationDetails")));
                                            long? daysBefore = TvToLongOrDyn(wpVals.GetValueOrDefault("WorkPermitDaysBeforeApplicationAllowed"));
                                            string endDateRaw = FormatDateOrStr(wpVals.GetValueOrDefault("EndDate"));
                                            string endDate = GameDateFormatHelper.TryParseToIsoDate(endDateRaw, out string isoEnd) ? isoEnd : MiniJson.CleanRichText(endDateRaw);

                                            var criteriaItems = new List<string>();
                                            var critTv = wpVals.GetValueOrDefault("WorkPermitCriteria");
                                            if (critTv != null && !critTv.IsNull)
                                            {
                                                Il2CppSystem.Collections.Generic.List<TypedValue> cList = null;
                                                try { cList = critTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                                                if (cList != null && cList.Count > 0)
                                                {
                                                    int capC = Math.Min(cList.Count, 24);
                                                    for (int ci = 0; ci < capC; ci++)
                                                    {
                                                        string txt = MiniJson.CleanRichText(TvToStrOrDyn(cList[ci]));
                                                        if (!string.IsNullOrWhiteSpace(txt))
                                                            criteriaItems.Add(txt);
                                                    }
                                                }
                                                else
                                                {
                                                    string singleCrit = MiniJson.CleanRichText(TvToStrOrDyn(critTv));
                                                    if (!string.IsNullOrWhiteSpace(singleCrit))
                                                        criteriaItems.Add(singleCrit);
                                                }
                                            }

                                            var verdict = SecretIntelHelper.ClassifyWorkPermitVerdict(
                                                wouldGrant,
                                                requiresPermit == false && string.IsNullOrEmpty(wpStatus) ? "not required" : wpStatus,
                                                wpChance,
                                                points);

                                            sw.Stop();
                                            var sb = new StringBuilder(2048);
                                            sb.Append("{\"ok\":true,");
                                            sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                                            sb.Append("\"player\":{");
                                            sb.Append($"\"refKey\":{MiniJson.Esc(resolvedRefKey)},");
                                            sb.Append($"\"uid\":{MiniJson.Num(pUid)},");
                                            sb.Append($"\"name\":{MiniJson.Esc(string.IsNullOrEmpty(pName) ? $"Player #{pUid}" : pName)},");
                                            sb.Append($"\"position\":{MiniJson.Esc(pPos)},");
                                            sb.Append($"\"age\":{MiniJson.Num(pAge)},");
                                            sb.Append($"\"nationality\":{MiniJson.Esc(pNat)},");
                                            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                            sb.Append($"\"pa\":{MiniJson.Num(pa)}");
                                            sb.Append("},");
                                            sb.Append("\"points\":");
                                            sb.Append(points.HasValue ? MiniJson.Num(points.Value) : "null");
                                            sb.Append($",\"pointsDebug\":{MiniJson.Esc(pointsDebug)},");
                                            sb.Append($"\"workPermitChance\":{MiniJson.Esc(wpChance)},");
                                            sb.Append("\"requiresPlayingWorkPermit\":");
                                            sb.Append(requiresPermit.HasValue ? (requiresPermit.Value ? "true" : "false") : "null");
                                            sb.Append($",\"status\":{MiniJson.Esc(wpStatus)},");
                                            sb.Append("\"wouldBeGranted\":");
                                            sb.Append(wouldGrant.HasValue ? (wouldGrant.Value ? "true" : "false") : "null");
                                            sb.Append($",\"feedback\":{MiniJson.Esc(feedback)},");
                                            sb.Append($"\"criteriaIntro\":{MiniJson.Esc(criteriaIntro)},");
                                            sb.Append("\"criteria\":[");
                                            for (int ci = 0; ci < criteriaItems.Count; ci++)
                                            {
                                                if (ci > 0) sb.Append(',');
                                                sb.Append(MiniJson.Esc(criteriaItems[ci]));
                                            }
                                            sb.Append($"],\"escExplanation\":{MiniJson.Esc(escExplanation)},");
                                            sb.Append("\"escSlotsAllowed\":");
                                            sb.Append(escAllowed.HasValue ? MiniJson.Num(escAllowed.Value) : "null");
                                            sb.Append(",\"escSlotsEmpty\":");
                                            sb.Append(escEmpty.HasValue ? MiniJson.Num(escEmpty.Value) : "null");
                                            sb.Append(",\"escSlotsFull\":");
                                            sb.Append(escFull.HasValue ? MiniJson.Num(escFull.Value) : "null");
                                            sb.Append(",\"escMatchesPlayed\":");
                                            sb.Append(escMatches.HasValue ? MiniJson.Num(escMatches.Value) : "null");
                                            sb.Append(",\"escCurrentGamesPct\":");
                                            sb.Append(escCurPct.HasValue ? MiniJson.Num(escCurPct.Value) : "null");
                                            sb.Append(",\"escRequiredGamesPct\":");
                                            sb.Append(escReqPct.HasValue ? MiniJson.Num(escReqPct.Value) : "null");
                                            sb.Append($",\"applicationCost\":{MiniJson.Esc(appCost)},");
                                            sb.Append($"\"appealCost\":{MiniJson.Esc(appealCost)},");
                                            sb.Append($"\"hasCurrentApplication\":{(hasCurrentApp ? "true" : "false")},");
                                            sb.Append($"\"currentApplicationStatus\":{MiniJson.Esc(curAppStatus)},");
                                            sb.Append($"\"currentApplicationDetails\":{MiniJson.Esc(curAppDetails)},");
                                            sb.Append("\"daysBeforeAllowed\":");
                                            sb.Append(daysBefore.HasValue ? MiniJson.Num(daysBefore.Value) : "null");
                                            sb.Append($",\"endDate\":{MiniJson.Esc(endDate)},");
                                            sb.Append($"\"verdict\":{MiniJson.Esc(verdict.Verdict)},");
                                            sb.Append($"\"verdictLabel\":{MiniJson.Esc(verdict.Label)},");
                                            sb.Append($"\"verdictSummary\":{MiniJson.Esc(verdict.Summary)}");
                                            sb.Append('}');
                                            finish(sb.ToString());
                                        }
                                        catch (Exception ex)
                                        {
                                            sw.Stop();
                                            finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                                        }
                                    });
                                }
                                catch (Exception ex)
                                {
                                    sw.Stop();
                                    finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                    });
                });
            }
            catch (Exception ex)
            {
                sw.Stop();
                finish($"{{\"ok\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        // ==================== GET /api/intel/fixture-conditions ====================
        private void HandleFixtureConditions(Action<string> onDone)
        {
            if (onDone == null) return;
            int doneFlag = 0;
            Action<string> finish = json => { if (Interlocked.Exchange(ref doneFlag, 1) == 0) onDone(json); };

            var sw = Stopwatch.StartNew();
            try
            {
                if (!EnsureSubsystems(out var subErr))
                {
                    finish($"{{\"ok\":false,\"hasFixture\":false,\"error\":{MiniJson.Esc(subErr)}}}");
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    if (_cachedTeamRef == null)
                    {
                        sw.Stop();
                        finish($"{{\"ok\":false,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":\"Không tìm thấy đội đang dẫn dắt\"}}");
                        return;
                    }

                    var teamProps = new List<string>
                    {
                        "NextFixture",
                        "NextMatchDaysText",
                        "NextMatchLocationString"
                    };

                    BindObjPropsWithContext(_cachedTeamRef, teamProps, 550, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tVals, _tScope) =>
                    {
                        try
                        {
                            string daysText = MiniJson.CleanRichText(TvToStrOrDyn(tVals.GetValueOrDefault("NextMatchDaysText")));
                            string locFallback = MiniJson.CleanRichText(TvToStrOrDyn(tVals.GetValueOrDefault("NextMatchLocationString")));

                            InteropReference fixRef = null;
                            try { fixRef = tVals.GetValueOrDefault("NextFixture")?.Get()?.TryCast<InteropReference>(); } catch { }
                            if (fixRef == null)
                            {
                                sw.Stop();
                                finish($"{{\"ok\":true,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"daysText\":{MiniJson.Esc(daysText)}}}");
                                return;
                            }

                            CaptureSaveGuid(fixRef);
                            var fixProps = new List<string>
                            {
                                "FixtureName",
                                "FixtureNameNoComp",
                                "FixtureNameWithOpponentPosition",
                                "FixtureDate",
                                "FixtureDateDistanceInDays",
                                "KickoffTime",
                                "MatchVenue",
                                "MatchVenueShort",
                                "MatchReferee",
                                "FixtureImportanceReason",
                                "Competition",
                                "HomeTeam",
                                "AwayTeam",
                                "Stadium",
                                "Odds",
                                "Weather"
                            };

                            BindObjPropsWithContext(fixRef, fixProps, 600, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (fVals, _fScope) =>
                            {
                                try
                                {
                                    string rawFixName = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("FixtureNameNoComp")));
                                    if (string.IsNullOrEmpty(rawFixName))
                                        rawFixName = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("FixtureName")));
                                    if (string.IsNullOrEmpty(rawFixName))
                                        rawFixName = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("FixtureNameWithOpponentPosition")));

                                    string rawDate = FormatDateOrStr(fVals.GetValueOrDefault("FixtureDate"));
                                    string cleanDateRaw = MiniJson.CleanRichText(rawDate);
                                    string isoDate = GameDateFormatHelper.TryParseToIsoDate(cleanDateRaw, out string parsedIso) ? parsedIso : cleanDateRaw;
                                    long? distDays = TvToLongOrDyn(fVals.GetValueOrDefault("FixtureDateDistanceInDays"));
                                    string kickoff = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("KickoffTime")));

                                    string venue = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("MatchVenue")));
                                    if (string.IsNullOrEmpty(venue)) venue = locFallback;
                                    string venueShort = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("MatchVenueShort")));
                                    string importance = MiniJson.CleanRichText(TvToStrOrDyn(fVals.GetValueOrDefault("FixtureImportanceReason")));

                                    var oddsTv = fVals.GetValueOrDefault("Odds");
                                    var weatherTv = fVals.GetValueOrDefault("Weather");
                                    var refTv = fVals.GetValueOrDefault("MatchReferee");
                                    var compTv = fVals.GetValueOrDefault("Competition");
                                    var homeTv = fVals.GetValueOrDefault("HomeTeam");
                                    var awayTv = fVals.GetValueOrDefault("AwayTeam");
                                    var stadiumTv = fVals.GetValueOrDefault("Stadium");

                                    InteropReference compRef = null;
                                    try { compRef = compTv?.Get()?.TryCast<InteropReference>(); } catch { }
                                    InteropReference refObj = null;
                                    try { refObj = refTv?.Get()?.TryCast<InteropReference>(); } catch { }

                                    string homeTeamName = "";
                                    long homeTeamUid = 0;
                                    string awayTeamName = "";
                                    long awayTeamUid = 0;
                                    string compName = MiniJson.CleanRichText(TvToStrOrDyn(compTv));
                                    string stadiumName = MiniJson.CleanRichText(TvToStrOrDyn(stadiumTv));
                                    string refereeName = MiniJson.CleanRichText(TvToStrOrDyn(refTv));
                                    long refereeUid = 0;

                                    double? homePct = null;
                                    double? drawPct = null;
                                    double? awayPct = null;
                                    string fansVoted = "";

                                    double? tempC = null;
                                    string weatherDesc = "";
                                    string windDesc = "";
                                    long? windCode = null;
                                    string precipIntensity = "";
                                    string forecast = "";
                                    string weatherType = "";
                                    string tempType = "";

                                    int pending = 1;
                                    int initialReleased = 0;
                                    Action releaseBranch = () =>
                                    {
                                        if (Interlocked.Decrement(ref pending) != 0) return;
                                        try
                                        {
                                            string finalTitle = rawFixName;
                                            if (!string.IsNullOrEmpty(homeTeamName) && !string.IsNullOrEmpty(awayTeamName))
                                                finalTitle = $"{homeTeamName} vs {awayTeamName}";

                                            sw.Stop();
                                            var sb = new StringBuilder(1536);
                                            sb.Append("{\"ok\":true,\"hasFixture\":true,");
                                            sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                                            sb.Append($"\"fixtureName\":{MiniJson.Esc(finalTitle ?? "")},");
                                            sb.Append($"\"homeTeamName\":{MiniJson.Esc(homeTeamName ?? "")},");
                                            sb.Append($"\"homeTeamUid\":{MiniJson.Num(homeTeamUid)},");
                                            sb.Append($"\"awayTeamName\":{MiniJson.Esc(awayTeamName ?? "")},");
                                            sb.Append($"\"awayTeamUid\":{MiniJson.Num(awayTeamUid)},");
                                            sb.Append($"\"competitionName\":{MiniJson.Esc(compName ?? "")},");
                                            sb.Append($"\"fixtureDate\":{MiniJson.Esc(isoDate ?? "")},");
                                            sb.Append($"\"fixtureDateRaw\":{MiniJson.Esc(cleanDateRaw ?? "")},");
                                            sb.Append($"\"kickoffTime\":{MiniJson.Esc(kickoff ?? "")},");
                                            sb.Append("\"daysUntilMatch\":");
                                            sb.Append(distDays.HasValue ? MiniJson.Num(distDays.Value) : "null");
                                            sb.Append($",\"daysText\":{MiniJson.Esc(daysText ?? "")},");
                                            sb.Append($"\"venue\":{MiniJson.Esc(venue ?? "")},");
                                            sb.Append($"\"venueShort\":{MiniJson.Esc(venueShort ?? "")},");
                                            sb.Append($"\"stadiumName\":{MiniJson.Esc(stadiumName ?? "")},");
                                            sb.Append($"\"refereeName\":{MiniJson.Esc(refereeName ?? "")},");
                                            sb.Append($"\"refereeUid\":{MiniJson.Num(refereeUid)},");
                                            sb.Append($"\"importanceReason\":{MiniJson.Esc(importance ?? "")},");

                                            sb.Append("\"odds\":{");
                                            sb.Append("\"homePct\":");
                                            sb.Append(homePct.HasValue ? MiniJson.Num(homePct.Value) : "null");
                                            sb.Append(",\"drawPct\":");
                                            sb.Append(drawPct.HasValue ? MiniJson.Num(drawPct.Value) : "null");
                                            sb.Append(",\"awayPct\":");
                                            sb.Append(awayPct.HasValue ? MiniJson.Num(awayPct.Value) : "null");
                                            sb.Append($",\"fansVoted\":{MiniJson.Esc(fansVoted ?? "")}");
                                            sb.Append("},");

                                            sb.Append("\"weather\":{");
                                            sb.Append("\"temperatureC\":");
                                            sb.Append(tempC.HasValue ? MiniJson.Num(tempC.Value) : "null");
                                            sb.Append($",\"description\":{MiniJson.Esc(weatherDesc ?? "")},");
                                            sb.Append($"\"windDescription\":{MiniJson.Esc(windDesc ?? "")},");
                                            sb.Append("\"windCode\":");
                                            sb.Append(windCode.HasValue ? MiniJson.Num(windCode.Value) : "null");
                                            sb.Append($",\"precipitationIntensity\":{MiniJson.Esc(precipIntensity ?? "")},");
                                            sb.Append($"\"forecast\":{MiniJson.Esc(forecast ?? "")},");
                                            sb.Append($"\"weatherType\":{MiniJson.Esc(weatherType ?? "")},");
                                            sb.Append($"\"temperatureType\":{MiniJson.Esc(tempType ?? "")}");
                                            sb.Append("}}");
                                            finish(sb.ToString());
                                        }
                                        catch (Exception fex)
                                        {
                                            sw.Stop();
                                            finish($"{{\"ok\":false,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(fex.Message)}}}");
                                        }
                                    };

                                    Func<Action> createBranchGuard = () =>
                                    {
                                        Interlocked.Increment(ref pending);
                                        int branchFlag = 0;
                                        return () =>
                                        {
                                            if (Interlocked.Exchange(ref branchFlag, 1) == 0)
                                                releaseBranch();
                                        };
                                    };

                                    Action releaseInitialOnce = () =>
                                    {
                                        if (Interlocked.Exchange(ref initialReleased, 1) == 0)
                                            releaseBranch();
                                    };

                                    try
                                    {
                                        // 1. Odds
                                        if (oddsTv != null && !oddsTv.IsNull)
                                        {
                                            var doneOdds = createBranchGuard();
                                            try
                                            {
                                                SecretIntelReadChildProps(
                                                    oddsTv,
                                                    new List<string> { "HomePercentage", "DrawPercentage", "AwayPercentage", "FansVotedString" },
                                                    450,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    null,
                                                    oVals =>
                                                    {
                                                        try
                                                        {
                                                            homePct = TvToStatDouble(oVals.GetValueOrDefault("HomePercentage"));
                                                            drawPct = TvToStatDouble(oVals.GetValueOrDefault("DrawPercentage"));
                                                            awayPct = TvToStatDouble(oVals.GetValueOrDefault("AwayPercentage"));
                                                            fansVoted = MiniJson.CleanRichText(TvToStrOrDyn(oVals.GetValueOrDefault("FansVotedString")));
                                                        }
                                                        catch { }
                                                        finally { doneOdds(); }
                                                    });
                                            }
                                            catch { doneOdds(); }
                                        }

                                        // 2. Weather
                                        if (weatherTv != null && !weatherTv.IsNull)
                                        {
                                            var doneWeather = createBranchGuard();
                                            try
                                            {
                                                SecretIntelReadChildProps(
                                                    weatherTv,
                                                    new List<string>
                                                    {
                                                        "WeatherTemperature",
                                                        "WeatherDescriptionString",
                                                        "WeatherWindDescriptionString",
                                                        "WeatherWind",
                                                        "WeatherPrecipitationIntensity",
                                                        "WeatherForecast",
                                                        "WeatherType",
                                                        "WeatherTemperatureType"
                                                    },
                                                    450,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    null,
                                                    wVals =>
                                                    {
                                                        try
                                                        {
                                                            tempC = TvToStatDouble(wVals.GetValueOrDefault("WeatherTemperature"));
                                                            weatherDesc = SecretIntelHelper.SanitizeWeatherText(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherDescriptionString")));
                                                            windDesc = SecretIntelHelper.SanitizeWeatherText(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherWindDescriptionString")));
                                                            windCode = TvToLongOrDyn(wVals.GetValueOrDefault("WeatherWind"));
                                                            precipIntensity = SecretIntelHelper.FormatWeatherEnum(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherPrecipitationIntensity")), true);
                                                            forecast = SecretIntelHelper.FormatWeatherEnum(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherForecast")), false);
                                                            weatherType = SecretIntelHelper.FormatWeatherEnum(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherType")), false);
                                                            tempType = SecretIntelHelper.FormatWeatherEnum(TvToStrOrDyn(wVals.GetValueOrDefault("WeatherTemperatureType")), false);
                                                        }
                                                        catch { }
                                                        finally { doneWeather(); }
                                                    });
                                            }
                                            catch { doneWeather(); }
                                        }

                                        // 3. HomeTeam & AwayTeam (for clean match title + crests)
                                        if (homeTv != null && !homeTv.IsNull)
                                        {
                                            var doneHome = createBranchGuard();
                                            try
                                            {
                                                SecretIntelReadChildProps(homeTv, new List<string> { "Name", "ShortName", "UniqueId", "Club" }, 320, _cachedTeamRef, _cachedClubRef, null, hVals =>
                                                {
                                                    bool delegated = false;
                                                    try
                                                    {
                                                        homeTeamName = MiniJson.CleanRichText(TvToStrOrDyn(hVals.GetValueOrDefault("Name")));
                                                        if (string.IsNullOrEmpty(homeTeamName))
                                                            homeTeamName = MiniJson.CleanRichText(TvToStrOrDyn(hVals.GetValueOrDefault("ShortName")));
                                                        homeTeamUid = TvToLong(hVals.GetValueOrDefault("UniqueId")) ?? 0;

                                                        InteropReference hClub = null;
                                                        try { hClub = hVals.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>(); } catch { }
                                                        if (hClub != null)
                                                        {
                                                            delegated = true;
                                                            BindObjPropsWithContext(hClub, new List<string> { "Name", "UniqueId" }, 220, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (hcVals, _hcScope) =>
                                                            {
                                                                try
                                                                {
                                                                    string cName = MiniJson.CleanRichText(TvToStrOrDyn(hcVals.GetValueOrDefault("Name")));
                                                                    if (!string.IsNullOrEmpty(cName)) homeTeamName = cName;
                                                                    long cUid = TvToLong(hcVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                                    if (cUid > 0) homeTeamUid = cUid;
                                                                }
                                                                catch { }
                                                                finally { doneHome(); }
                                                            });
                                                        }
                                                    }
                                                    catch { delegated = false; }
                                                    finally
                                                    {
                                                        if (!delegated) doneHome();
                                                    }
                                                });
                                            }
                                            catch { doneHome(); }
                                        }

                                        if (awayTv != null && !awayTv.IsNull)
                                        {
                                            var doneAway = createBranchGuard();
                                            try
                                            {
                                                SecretIntelReadChildProps(awayTv, new List<string> { "Name", "ShortName", "UniqueId", "Club" }, 320, _cachedTeamRef, _cachedClubRef, null, aVals =>
                                                {
                                                    bool delegated = false;
                                                    try
                                                    {
                                                        awayTeamName = MiniJson.CleanRichText(TvToStrOrDyn(aVals.GetValueOrDefault("Name")));
                                                        if (string.IsNullOrEmpty(awayTeamName))
                                                            awayTeamName = MiniJson.CleanRichText(TvToStrOrDyn(aVals.GetValueOrDefault("ShortName")));
                                                        awayTeamUid = TvToLong(aVals.GetValueOrDefault("UniqueId")) ?? 0;

                                                        InteropReference aClub = null;
                                                        try { aClub = aVals.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>(); } catch { }
                                                        if (aClub != null)
                                                        {
                                                            delegated = true;
                                                            BindObjPropsWithContext(aClub, new List<string> { "Name", "UniqueId" }, 220, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (acVals, _acScope) =>
                                                            {
                                                                try
                                                                {
                                                                    string cName = MiniJson.CleanRichText(TvToStrOrDyn(acVals.GetValueOrDefault("Name")));
                                                                    if (!string.IsNullOrEmpty(cName)) awayTeamName = cName;
                                                                    long cUid = TvToLong(acVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                                    if (cUid > 0) awayTeamUid = cUid;
                                                                }
                                                                catch { }
                                                                finally { doneAway(); }
                                                            });
                                                        }
                                                    }
                                                    catch { delegated = false; }
                                                    finally
                                                    {
                                                        if (!delegated) doneAway();
                                                    }
                                                });
                                            }
                                            catch { doneAway(); }
                                        }

                                        // 4. Competition name
                                        if (compRef != null && string.IsNullOrEmpty(compName))
                                        {
                                            var doneComp = createBranchGuard();
                                            try
                                            {
                                                BindObjPropsWithContext(compRef, new List<string> { "Name", "ShortName" }, 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cpVals, _cpScope) =>
                                                {
                                                    try
                                                    {
                                                        compName = MiniJson.CleanRichText(TvToStrOrDyn(cpVals.GetValueOrDefault("Name")));
                                                        if (string.IsNullOrEmpty(compName))
                                                            compName = MiniJson.CleanRichText(TvToStrOrDyn(cpVals.GetValueOrDefault("ShortName")));
                                                    }
                                                    catch { }
                                                    finally { doneComp(); }
                                                });
                                            }
                                            catch { doneComp(); }
                                        }

                                        // 5. Stadium name
                                        if (stadiumTv != null && !stadiumTv.IsNull && string.IsNullOrEmpty(stadiumName))
                                        {
                                            var doneStadium = createBranchGuard();
                                            try
                                            {
                                                SecretIntelReadChildProps(stadiumTv, new List<string> { "Name" }, 260, _cachedTeamRef, _cachedClubRef, null, stVals =>
                                                {
                                                    try
                                                    {
                                                        stadiumName = MiniJson.CleanRichText(TvToStrOrDyn(stVals.GetValueOrDefault("Name")));
                                                    }
                                                    catch { }
                                                    finally { doneStadium(); }
                                                });
                                            }
                                            catch { doneStadium(); }
                                        }

                                        // 6. MatchReferee (bind directly or re-bind with Competition context if needed)
                                        if (refObj != null)
                                        {
                                            var doneRef = createBranchGuard();
                                            try
                                            {
                                                BindObjPropsWithContext(refObj, new List<string> { "Name", "UniqueId" }, 280, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (rfVals, _rfScope) =>
                                                {
                                                    try
                                                    {
                                                        refereeName = MiniJson.CleanRichText(TvToStrOrDyn(rfVals.GetValueOrDefault("Name")));
                                                        refereeUid = TvToLong(rfVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                    }
                                                    catch { }
                                                    finally { doneRef(); }
                                                });
                                            }
                                            catch { doneRef(); }
                                        }
                                        else if (string.IsNullOrEmpty(refereeName) && compRef != null)
                                        {
                                            var doneRef2 = createBranchGuard();
                                            try
                                            {
                                                var refCtx = new Dictionary<string, TypedValue>
                                                {
                                                    ["Competition"] = TypedValue.Create(compRef)
                                                };
                                                BindObjPropsWithContextCore(
                                                    fixRef,
                                                    new List<string> { "MatchReferee" },
                                                    300,
                                                    false,
                                                    _cachedMgrRef,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    refCtx,
                                                    null,
                                                    SettleDebounceMs,
                                                    (rVals, _rk, _rs) =>
                                                    {
                                                        bool delegated = false;
                                                        try
                                                        {
                                                            var r2Tv = rVals.GetValueOrDefault("MatchReferee");
                                                            InteropReference r2Ref = null;
                                                            try { r2Ref = r2Tv?.Get()?.TryCast<InteropReference>(); } catch { }
                                                            if (r2Ref != null)
                                                            {
                                                                delegated = true;
                                                                BindObjPropsWithContext(r2Ref, new List<string> { "Name", "UniqueId" }, 250, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (r2Vals, _r2s) =>
                                                                {
                                                                    try
                                                                    {
                                                                        refereeName = MiniJson.CleanRichText(TvToStrOrDyn(r2Vals.GetValueOrDefault("Name")));
                                                                        refereeUid = TvToLong(r2Vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                                    }
                                                                    catch { }
                                                                    finally { doneRef2(); }
                                                                });
                                                            }
                                                            else
                                                            {
                                                                refereeName = MiniJson.CleanRichText(TvToStrOrDyn(r2Tv));
                                                            }
                                                        }
                                                        catch { delegated = false; }
                                                        finally
                                                        {
                                                            if (!delegated) doneRef2();
                                                        }
                                                    });
                                            }
                                            catch { doneRef2(); }
                                        }
                                    }
                                    finally
                                    {
                                        releaseInitialOnce();
                                    }
                                }
                                catch (Exception ex)
                                {
                                    sw.Stop();
                                    finish($"{{\"ok\":false,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            sw.Stop();
                            finish($"{{\"ok\":false,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    });
                });
            }
            catch (Exception ex)
            {
                sw.Stop();
                finish($"{{\"ok\":false,\"hasFixture\":false,\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        // ==================== POST /api/intel/action ====================
        private void HandleSecretIntelAction(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            int doneFlag = 0;
            Action<string> finish = json => { if (Interlocked.Exchange(ref doneFlag, 1) == 0) onDone(json); };

            try
            {
                if (!EnsureSubsystems(out var subErr))
                {
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(subErr)}}}");
                    return;
                }

                var dict = MiniJson.ParseFlatObject(body ?? "");
                string op = GetDictVal(dict, "op", "action").Trim().ToLowerInvariant();
                string refKey = GetDictVal(dict, "refKey", "personRefKey").Trim();

                switch (op)
                {
                    case "recall_loan":
                        if (string.IsNullOrEmpty(refKey))
                        {
                            finish("{\"ok\":false,\"op\":\"recall_loan\",\"error\":\"Thiếu refKey cầu thủ để gọi về từ hợp đồng cho mượn\"}");
                            return;
                        }
                        DispatchCanonicalAction(ActionID.PersonRecallPlayerFromLoan, "person", refKey, finish);
                        return;

                    case "apply_work_permit":
                        if (string.IsNullOrEmpty(refKey))
                        {
                            finish("{\"ok\":false,\"op\":\"apply_work_permit\",\"error\":\"Thiếu refKey cầu thủ để nộp đơn xin Work Permit\"}");
                            return;
                        }
                        DispatchCanonicalAction(ActionID.PersonApplyForWorkPermit, "person", refKey, finish);
                        return;

                    case "trigger_sugar_daddy_dump":
                        EnsureContextRefsThen(() =>
                        {
                            InteropReference target = null;
                            try { target = GameReference.Instance; } catch { }
                            SendTypedInteropEvent(
                                InteropEventIDs.EventFmxGlobalDebugOutputSugarDaddiesInfo,
                                target ?? _cachedClubRef ?? _cachedMgrRef,
                                TypedValue.Null,
                                "trigger_sugar_daddy_dump",
                                finish);
                        });
                        return;

                    case "trigger_sack_chances_dump":
                        EnsureContextRefsThen(() =>
                        {
                            InteropReference target = null;
                            try { target = GameReference.Instance; } catch { }
                            SendTypedInteropEvent(
                                InteropEventIDs.EventFmxGlobalDebugBoardSackingManagerChances,
                                target ?? _cachedClubRef ?? _cachedMgrRef,
                                TypedValue.Null,
                                "trigger_sack_chances_dump",
                                finish);
                        });
                        return;

                    case "trigger_takeover_dump":
                        EnsureContextRefsThen(() =>
                        {
                            InteropReference target = null;
                            try { target = GameReference.Instance; } catch { }
                            SendTypedInteropEvent(
                                InteropEventIDs.EventFmxGlobalDebugOutputCurrentBoardTakeovers,
                                target ?? _cachedClubRef ?? _cachedMgrRef,
                                TypedValue.Null,
                                "trigger_takeover_dump",
                                finish);
                        });
                        return;

                    default:
                        finish($"{{\"ok\":false,\"op\":{MiniJson.Esc(op)},\"error\":\"Lệnh Secret Intel không hợp lệ\"}}");
                        return;
                }
            }
            catch (Exception ex)
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }
    }
}
