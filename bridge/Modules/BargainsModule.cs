using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed class BargainHit
    {
        public long Uid;
        public int DbIdx;
        public long Ca;
        public long Pa;
        public long EffectivePa;
        public int BargainScore;
        public int ValueDiscountPct;
        public string RefKey;
        public string Json;
        public InteropReference PersonRef;
    }

    internal sealed class ExtendedDbTableInfo
    {
        public int TableType;
        public string Key;
        public string Label;
        public string Category;
        public string Icon;
        public string Description;
    }

    internal static class BargainsHelper
    {
        public const int DefaultLimit = 80;
        public const int MaxLimit = 150;
        public const int DefaultContractMonths = 12;
        public const int Stage0SoftBudgetMs = 4200;
        public const int TotalSoftBudgetMs = 11200;
        public const int WaveSize = 60;
        public const int MaxEliteClubsToHarvest = 36;
        public const int MaxElitePlayersToInspect = 720;
        public const int MaxElitePlayersPerClub = 24;
        public const int StandardTargetScanRows = 1100;
        public const int ExpandedTargetScanRows = 1600;

        public static readonly ExtendedDbTableInfo[] ExtendedTables = new[]
        {
            new ExtendedDbTableInfo { TableType = 21, Key = "Stadium", Label = "Sân vận động", Category = "extended", Icon = "building", Description = "Sức chứa, mặt cỏ, năm xây dựng và thông số sân bãi" },
            new ExtendedDbTableInfo { TableType = 0,  Key = "Award", Label = "Giải thưởng", Category = "extended", Icon = "trophy", Description = "Quả bóng vàng, Chiếc giày vàng và các danh hiệu giải đấu" },
            new ExtendedDbTableInfo { TableType = 18, Key = "Derby", Label = "Cặp trận Derby", Category = "extended", Icon = "flame", Description = "Các trận cầu kình địch lịch sử giữa những CLB" },
            new ExtendedDbTableInfo { TableType = 6,  Key = "Injury", Label = "Loại chấn thương", Category = "extended", Icon = "heart-pulse", Description = "Danh mục chấn thương, mức độ nghiêm trọng và thời gian hồi phục" },
            new ExtendedDbTableInfo { TableType = 2,  Key = "City", Label = "Thành phố", Category = "extended", Icon = "map-pin", Description = "Tọa độ địa lý, dân số, sức hút và khí hậu thành phố" },
            new ExtendedDbTableInfo { TableType = 7,  Key = "MediaSource", Label = "Kênh truyền thông", Category = "extended", Icon = "newspaper", Description = "Báo chí, nhà đài và nguồn tin bóng đá trong save" },
            new ExtendedDbTableInfo { TableType = 8,  Key = "Language", Label = "Ngôn ngữ", Category = "extended", Icon = "languages", Description = "Danh mục ngôn ngữ ảnh hưởng tới hòa nhập đội hình" },
            new ExtendedDbTableInfo { TableType = 5,  Key = "Continent", Label = "Châu lục", Category = "extended", Icon = "globe", Description = "Liên đoàn châu lục (UEFA, CONMEBOL, AFC, CAF...)" },
            new ExtendedDbTableInfo { TableType = 19, Key = "Region", Label = "Khu vực địa lý", Category = "extended", Icon = "compass", Description = "Phân vùng scouting và khu vực địa lý trên thế giới" },
            new ExtendedDbTableInfo { TableType = 47, Key = "LocalRegion", Label = "Vùng địa phương", Category = "extended", Icon = "map-pin", Description = "Tiểu vùng địa lý, nơi sinh và nguồn đào tạo cầu thủ địa phương" },
            new ExtendedDbTableInfo { TableType = 27, Key = "Weather", Label = "Thời tiết", Category = "extended", Icon = "cloud-sun", Description = "Mẫu thời tiết theo mùa ảnh hưởng điều kiện thi đấu" },
            new ExtendedDbTableInfo { TableType = 56, Key = "Agreement", Label = "Hiệp định & Luật", Category = "extended", Icon = "file-text", Description = "Hiệp định EU, giấy phép lao động và quy chế chuyển nhượng" },
            new ExtendedDbTableInfo { TableType = 41, Key = "CurrencyRecord", Label = "Tiền tệ", Category = "extended", Icon = "scale", Description = "Đơn vị tiền tệ và tỷ giá hối đoái trong nền kinh tế FM27" },
            new ExtendedDbTableInfo { TableType = 4,  Key = "Colour", Label = "Bảng màu CLB", Category = "extended", Icon = "tag", Description = "Bảng mã màu chuẩn hệ thống dùng cho CLB và giải đấu" },
            new ExtendedDbTableInfo { TableType = 24, Key = "Team", Label = "Đội bóng (B / U21 / Nữ)", Category = "core", Icon = "users", Description = "Từng đội hình riêng biệt (Đội 1, U21, U18, Đội B, Đội nữ)" },
            new ExtendedDbTableInfo { TableType = 1,  Key = "Person", Label = "Cầu thủ & Nhân sự", Category = "core", Icon = "users", Description = "Toàn bộ cầu thủ, HLV, tuyển trạch viên và chủ tịch" },
            new ExtendedDbTableInfo { TableType = 3,  Key = "Club", Label = "Câu lạc bộ", Category = "core", Icon = "shield", Description = "Tài chính, danh tiếng, cơ sở vật chất và đội hình CLB" },
            new ExtendedDbTableInfo { TableType = 25, Key = "Comp", Label = "Giải đấu", Category = "core", Icon = "medal", Description = "Giải VĐQG, cúp châu lục và hệ thống giải thưởng" },
            new ExtendedDbTableInfo { TableType = 10, Key = "Nation", Label = "Quốc gia", Category = "core", Icon = "flag", Description = "Liên đoàn quốc gia, chỉ số đào tạo trẻ và danh tiếng" },
            new ExtendedDbTableInfo { TableType = 9,  Key = "NationalTeamContainer", Label = "Đội tuyển QG", Category = "core", Icon = "flag", Description = "Đội tuyển quốc gia các cấp độ (ĐTQG, U21, U19)" },
            new ExtendedDbTableInfo { TableType = 14, Key = "PlayingHistory", Label = "Lịch sử thi đấu", Category = "history", Icon = "file-text", Description = "Bản ghi lịch sử ra sân, bàn thắng và chuyển nhượng theo mùa" },
            new ExtendedDbTableInfo { TableType = 44, Key = "NonPlayingHistory", Label = "Lịch sử huấn luyện", Category = "history", Icon = "file-text", Description = "Lịch sử dẫn dắt và công tác của HLV/nhân sự qua các mùa" },
            new ExtendedDbTableInfo { TableType = 12, Key = "AwardHistory", Label = "Lịch sử giải thưởng", Category = "history", Icon = "award", Description = "Danh sách các cá nhân/đội bóng từng giành giải thưởng" },
            new ExtendedDbTableInfo { TableType = 26, Key = "CompHistory", Label = "Lịch sử giải đấu", Category = "history", Icon = "trophy", Description = "Đội vô địch, á quân và bảng vàng lịch sử từng mùa giải" },
            new ExtendedDbTableInfo { TableType = 22, Key = "StadiumChange", Label = "Lịch sử đổi sân", Category = "history", Icon = "building", Description = "Kế hoạch xây sân mới, mở rộng hoặc chuyển sân vận động" },
            new ExtendedDbTableInfo { TableType = 23, Key = "StageName", Label = "Tên vòng đấu", Category = "history", Icon = "medal", Description = "Tên các vòng bảng, tứ kết, bán kết, chung kết giải đấu" },
            new ExtendedDbTableInfo { TableType = 57, Key = "FixtureName", Label = "Tên trận đấu đặc biệt", Category = "history", Icon = "flame", Description = "Tên các trận chung kết, siêu cúp và sự kiện đặc biệt" },
            new ExtendedDbTableInfo { TableType = 35, Key = "PlayerType", Label = "Phân loại cầu thủ", Category = "history", Icon = "users", Description = "Các nhóm phân loại cầu thủ nội bộ trong cơ sở dữ liệu" },
            new ExtendedDbTableInfo { TableType = 28, Key = "RemovedRecord", Label = "Bản ghi đã gỡ", Category = "history", Icon = "file-text", Description = "Danh mục bản ghi lịch sử đã đánh dấu loại bỏ trong DB" }
        };

        public static string NormalizeMode(string raw)
        {
            string m = (raw ?? "").Trim().ToLowerInvariant();
            switch (m)
            {
                case "release_clause":
                case "expiring":
                case "free":
                case "unhappy":
                case "undervalued":
                    return m;
                default:
                    return "all";
            }
        }

        public static int ClampLimit(int raw)
        {
            if (raw <= 0) return DefaultLimit;
            if (raw > MaxLimit) return MaxLimit;
            return raw;
        }

        public static int ClampContractMonths(int raw)
        {
            if (raw <= 0) return DefaultContractMonths;
            if (raw > 60) return 60;
            return raw;
        }

        public static int ComputeDiscountPct(long releaseClause, long estimatedValueMax)
        {
            if (releaseClause <= 0 || estimatedValueMax <= releaseClause) return 0;
            double pct = ((double)(estimatedValueMax - releaseClause) / (double)estimatedValueMax) * 100.0;
            int rounded = (int)Math.Round(pct);
            if (rounded < 0) return 0;
            if (rounded > 99) return 99;
            return rounded;
        }

        public static long EstimateFairMarketValue(long ca, long effPa, long age)
        {
            long anchor = Math.Max(ca, effPa - 10);
            if (anchor < 110) return 1_000_000L;

            double baseVal;
            if (anchor >= 170) baseVal = 75_000_000.0;
            else if (anchor >= 160) baseVal = 52_000_000.0;
            else if (anchor >= 150) baseVal = 34_000_000.0;
            else if (anchor >= 140) baseVal = 20_000_000.0;
            else if (anchor >= 130) baseVal = 11_000_000.0;
            else if (anchor >= 120) baseVal = 5_000_000.0;
            else baseVal = 2_000_000.0;

            if (age > 0 && age <= 21 && effPa >= 150) baseVal *= 1.35;
            else if (age >= 31) baseVal *= 0.45;
            else if (age >= 29) baseVal *= 0.70;

            return (long)Math.Round(baseVal);
        }

        public static bool IsUndervaluedVsAbility(long ca, long effPa, long age, long estimatedValueMax)
        {
            if (estimatedValueMax <= 0) return false;
            if (effPa < 125 && ca < 125) return false;
            long fair = EstimateFairMarketValue(ca, effPa, age);
            return fair > 0 && estimatedValueMax <= (long)(fair * 0.62);
        }

        public static List<string> BuildBargainTags(
            long ca,
            long effPa,
            long age,
            long estimatedValueMax,
            long releaseClause,
            int discountPct,
            int monthsLeft,
            int contractMonthsThreshold,
            bool isFreeAgent,
            bool isUnhappy,
            bool isTransferListed)
        {
            var tags = new List<string>(6);
            if (releaseClause > 0) tags.Add("release_clause");
            if (isFreeAgent) tags.Add("free_agent");
            if (!isFreeAgent && monthsLeft >= 0 && monthsLeft <= contractMonthsThreshold) tags.Add("expiring");
            if (isUnhappy) tags.Add("unhappy");
            if (isTransferListed) tags.Add("transfer_listed");
            if (age > 0 && age <= 21 && effPa >= 150) tags.Add("wonderkid");
            if (discountPct >= 20 || (!isFreeAgent && IsUndervaluedVsAbility(ca, effPa, age, estimatedValueMax)))
                tags.Add("undervalued");
            return tags;
        }

        public static int ComputeBargainScore(
            long ca,
            long effPa,
            long age,
            long estimatedValueMax,
            long releaseClause,
            int discountPct,
            int monthsLeft,
            int contractMonthsThreshold,
            bool isFreeAgent,
            bool isUnhappy,
            bool isTransferListed,
            long consistency,
            long importantMatches,
            long professionalism,
            long injuryProneness,
            bool isUndervalued)
        {
            int score = 0;

            // 1. Ability & Potential foundation (max ~34 pts)
            if (effPa >= 180) score += 22;
            else if (effPa >= 170) score += 19;
            else if (effPa >= 160) score += 16;
            else if (effPa >= 150) score += 13;
            else if (effPa >= 140) score += 10;
            else if (effPa >= 130) score += 7;
            else if (effPa >= 120) score += 4;
            else score += 1;

            long gap = effPa > ca ? (effPa - ca) : 0;
            if (age > 0 && age <= 21 && effPa >= 150) score += 9;
            else if (age > 0 && age <= 24 && effPa >= 145) score += 6;
            else if (ca >= 145) score += 6;
            else if (ca >= 130) score += 4;
            else if (ca >= 118) score += 2;

            if (gap >= 25 && age > 0 && age <= 22) score += 4;
            else if (gap >= 15 && age > 0 && age <= 23) score += 2;

            // 2. Financial / Contract leverage (max ~48 pts)
            int dealPts = 0;
            if (releaseClause > 0)
            {
                if (discountPct >= 50) dealPts = Math.Max(dealPts, 38);
                else if (discountPct >= 35) dealPts = Math.Max(dealPts, 32);
                else if (discountPct >= 25) dealPts = Math.Max(dealPts, 26);
                else if (discountPct >= 15) dealPts = Math.Max(dealPts, 19);
                else if (discountPct > 0) dealPts = Math.Max(dealPts, 14);
                else dealPts = Math.Max(dealPts, 11);
            }

            if (isFreeAgent)
            {
                int freePts = (effPa >= 145 || ca >= 135) ? 34 : ((effPa >= 130 || ca >= 120) ? 26 : 16);
                dealPts = Math.Max(dealPts, freePts);
            }
            else if (monthsLeft >= 0 && monthsLeft <= contractMonthsThreshold)
            {
                int expPts = monthsLeft <= 6 ? 30 : (monthsLeft <= 12 ? 22 : 13);
                dealPts = Math.Max(dealPts, expPts);
            }

            if (isTransferListed) dealPts += 12;
            if (isUnhappy) dealPts += 9;

            if (isUndervalued && discountPct < 15 && !isFreeAgent)
            {
                long fair = EstimateFairMarketValue(ca, effPa, age);
                if (fair > 0 && estimatedValueMax > 0)
                {
                    double ratio = (double)estimatedValueMax / (double)fair;
                    int uvPts = ratio <= 0.35 ? 24 : (ratio <= 0.50 ? 18 : 13);
                    dealPts = Math.Max(dealPts, uvPts);
                }
                else
                {
                    dealPts = Math.Max(dealPts, 12);
                }
            }

            if (dealPts > 50) dealPts = 50;
            score += dealPts;

            // 3. Hidden attributes reliability (max +16 / min -8)
            if (consistency >= 15) score += 5;
            else if (consistency >= 12) score += 2;

            if (importantMatches >= 15) score += 5;
            else if (importantMatches >= 12) score += 2;

            if (professionalism >= 15) score += 6;
            else if (professionalism >= 12) score += 3;

            if (injuryProneness >= 16) score -= 8;
            else if (injuryProneness >= 13) score -= 4;

            if (score < 0) return 0;
            if (score > 100) return 100;
            return score;
        }

        public static bool MatchesBargainMode(
            string mode,
            long maxFee,
            long estimatedValueMax,
            long releaseClause,
            int discountPct,
            int monthsLeft,
            int contractMonths,
            bool isFreeAgent,
            bool isUnhappy,
            bool isTransferListed,
            bool isUndervalued,
            int bargainScore)
        {
            long effectiveFee = isFreeAgent
                ? 0L
                : (releaseClause > 0 ? releaseClause : estimatedValueMax);

            switch (mode)
            {
                case "release_clause":
                    if (releaseClause <= 0) return false;
                    if (maxFee > 0 && releaseClause > maxFee) return false;
                    return true;

                case "expiring":
                    if (isFreeAgent || monthsLeft < 0 || monthsLeft > contractMonths) return false;
                    if (maxFee > 0 && monthsLeft > 6 && effectiveFee > maxFee) return false;
                    return true;

                case "free":
                    return isFreeAgent;

                case "unhappy":
                    if (!isUnhappy && !isTransferListed) return false;
                    if (maxFee > 0 && effectiveFee > maxFee) return false;
                    return true;

                case "undervalued":
                    if (!isUndervalued && discountPct < 15) return false;
                    if (maxFee > 0 && effectiveFee > maxFee) return false;
                    return true;

                default:
                {
                    bool hasAnySignal = releaseClause > 0
                        || isFreeAgent
                        || (monthsLeft >= 0 && monthsLeft <= contractMonths)
                        || isUnhappy
                        || isTransferListed
                        || isUndervalued
                        || bargainScore >= 58;
                    if (!hasAnySignal) return false;
                    if (maxFee > 0 && !isFreeAgent && !(monthsLeft >= 0 && monthsLeft <= 6) && effectiveFee > maxFee)
                        return false;
                    return true;
                }
            }
        }

        public static int CompareHits(BargainHit a, BargainHit b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = b.BargainScore.CompareTo(a.BargainScore);
            if (cmp != 0) return cmp;
            cmp = b.ValueDiscountPct.CompareTo(a.ValueDiscountPct);
            if (cmp != 0) return cmp;
            cmp = b.EffectivePa.CompareTo(a.EffectivePa);
            if (cmp != 0) return cmp;
            cmp = b.Ca.CompareTo(a.Ca);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }
    }

    internal sealed partial class BridgeController
    {
        private static readonly List<string> BargainPersonProps = new List<string>
        {
            "UniqueId", "Name", "NameSortOrder",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "Age", "PositionCombinedString", "NaturalPositionShortString",
            "NationalityText",
            "IsPlayer", "IsUnemployed", "IsGoalkeeper", "IsPersonFemale",
            "TransferValueRange", "ContextContractWeeklyWage",
            "Consistency", "ImportantMatches", "InjuryProneness", "AttributeProfessionalism",
            "HierarchyOverallHappinessLevel", "HappinessNegativesCount", "Morale",
            "IsUnhappy", "IsTransferListed", "IsListedForLoan",
            "ContractClub", "FullContract"
        };

        private static readonly List<string> BargainContractProps = new List<string>
        {
            "EndDate", "EndDateShortText",
            "IsContractExpiringSoon", "WillLeaveAtEndOfContract",
            "MinimumFeeReleaseClauseValue",
            "MinimumFeeReleaseClauseForeignClubsValue",
            "MinimumFeeReleaseClauseHigherDivisionValue",
            "RelegationReleaseClauseValue",
            "ReleaseClause",
            "ForeignClubReleaseClause",
            "ChampionsLeagueReleaseClause",
            "RelegationReleaseClause"
        };

        // ==================== /api/db/tables (v6.0 Extended Database Tables Metadata) ====================
        internal static void HandleExtendedDbTables(Action<string> onDone)
        {
            if (onDone == null) return;
            try
            {
                var tables = BargainsHelper.ExtendedTables;
                var sb = new StringBuilder(2048);
                sb.Append("{\"ok\":true,\"count\":");
                sb.Append(MiniJson.Num(tables.Length));
                sb.Append(",\"tables\":[");
                for (int i = 0; i < tables.Length; i++)
                {
                    if (i > 0) sb.Append(",");
                    var t = tables[i];
                    bool nativeSearch = DbTableTypeHelper.IsNativeSearchSupported(t.TableType);
                    bool waveFallback = DbTableTypeHelper.TryGetFallbackWaveScanLimit(t.TableType, out _);
                    string resolvedName = DbTableTypeHelper.GetTableTypeName(t.TableType);
                    sb.Append("{");
                    sb.Append($"\"tableType\":{MiniJson.Num(t.TableType)},");
                    sb.Append($"\"key\":{MiniJson.Esc(t.Key)},");
                    sb.Append($"\"name\":{MiniJson.Esc(resolvedName)},");
                    sb.Append($"\"label\":{MiniJson.Esc(t.Label)},");
                    sb.Append($"\"category\":{MiniJson.Esc(t.Category)},");
                    sb.Append($"\"icon\":{MiniJson.Esc(t.Icon)},");
                    sb.Append($"\"nativeSearch\":{(nativeSearch ? "true" : "false")},");
                    sb.Append($"\"waveFallback\":{(waveFallback ? "true" : "false")},");
                    sb.Append($"\"description\":{MiniJson.Esc(t.Description)}");
                    sb.Append("}");
                }
                sb.Append("]}");
                onDone(sb.ToString());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"tables\":[]}}");
            }
        }

        // ==================== /api/bargains (v6.0 Bargain & Release Clause Hunter) ====================
        private void HandleBargains(
            string mode,
            int maxAge,
            int minPa,
            long maxFee,
            int contractMonths,
            int limit,
            string genderFilter,
            Func<bool> isCancelled,
            Action<string> onDone)
        {
            string normMode = BargainsHelper.NormalizeMode(mode);
            int effLimit = BargainsHelper.ClampLimit(limit);
            int effContractMonths = BargainsHelper.ClampContractMonths(contractMonths);
            int effMaxAge = maxAge > 0 ? Math.Min(maxAge, 48) : 45;
            int effMinPa = minPa > 0 ? Math.Min(minPa, 200) : 0;
            long effMaxFee = maxFee > 0 ? maxFee : 0L;

            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"mode\":{MiniJson.Esc(normMode)},\"gameDate\":\"\",\"scanned\":0,\"count\":0,\"items\":[]}}");
                return;
            }

            EnsureSaveGuidThen(
                () => EnsureContextRefsThen(() =>
                {
                    EnsureGameDateIsoThen(gameDate =>
                    {
                        string safeGameDate = gameDate ?? "";
                        var sw = Stopwatch.StartNew();
                        int safePersonUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Person);
                        int safeClubUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Club);

                        var stateLock = new object();
                        var seenUids = new HashSet<long>();
                        var hits = new List<BargainHit>();
                        int totalScanned = 0;
                        bool usedRamTurbo = false;
                        long ramScanMs = 0;
                        int finishedFlag = 0;

                        Func<long, bool> claimUid = uid =>
                        {
                            lock (stateLock) return seenUids.Add(uid);
                        };

                        Action<BargainHit> recordHit = hit =>
                        {
                            if (hit == null) return;
                            lock (stateLock) hits.Add(hit);
                        };

                        Action<string> finishBargains = errMsg =>
                        {
                            if (Interlocked.Exchange(ref finishedFlag, 1) != 0) return;
                            try
                            {
                                int scannedSnap = Volatile.Read(ref totalScanned);
                                string ramMeta = $"\"ramTurbo\":{(usedRamTurbo ? "true" : "false")},\"ramScanMs\":{MiniJson.Num(ramScanMs)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)}";
                                if (!string.IsNullOrEmpty(errMsg))
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errMsg)},\"mode\":{MiniJson.Esc(normMode)},\"gameDate\":{MiniJson.Esc(safeGameDate)},{ramMeta},\"scanned\":{MiniJson.Num(scannedSnap)},\"count\":0,\"items\":[]}}");
                                    return;
                                }

                                List<BargainHit> finalHits;
                                lock (stateLock)
                                {
                                    finalHits = new List<BargainHit>(hits);
                                }
                                finalHits.Sort(BargainsHelper.CompareHits);
                                if (finalHits.Count > effLimit)
                                    finalHits.RemoveRange(effLimit, finalHits.Count - effLimit);

                                var itemJsons = new List<string>(finalHits.Count);
                                for (int i = 0; i < finalHits.Count; i++)
                                {
                                    var h = finalHits[i];
                                    if (h.PersonRef != null && !string.IsNullOrEmpty(h.RefKey))
                                    {
                                        CacheEntity(h.RefKey, h.PersonRef);
                                        if (h.Uid > 0) CacheEntity($"p_{MiniJson.Num(h.Uid)}", h.PersonRef);
                                    }
                                    itemJsons.Add(h.Json);
                                }

                                onDone($"{{\"ok\":true,\"mode\":{MiniJson.Esc(normMode)},\"gameDate\":{MiniJson.Esc(safeGameDate)},{ramMeta},\"scanned\":{MiniJson.Num(scannedSnap)},\"count\":{MiniJson.Num(itemJsons.Count)},\"items\":[{string.Join(",", itemJsons)}]}}");
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"mode\":{MiniJson.Esc(normMode)},\"gameDate\":{MiniJson.Esc(safeGameDate)},\"ramTurbo\":false,\"ramScanMs\":0,\"elapsedMs\":0,\"scanned\":0,\"count\":0,\"items\":[]}}");
                            }
                        };

                        // Stage 1: Multi-band Person DB scan
                        Action runStage1Bands = () =>
                        {
                            if (isCancelled != null && isCancelled())
                            {
                                finishBargains("Request timed out");
                                return;
                            }
                            if (sw.ElapsedMilliseconds >= BargainsHelper.TotalSoftBudgetMs)
                            {
                                finishBargains(null);
                                return;
                            }

                            int existingHits;
                            lock (stateLock) existingHits = hits.Count;
                            if (existingHits >= effLimit && normMode != "free")
                            {
                                finishBargains(null);
                                return;
                            }

                            int[] anchorsRaw = SmartScoutHelper.PlayerProbeAnchors;
                            var probeAnchors = new List<int>(anchorsRaw.Length);
                            for (int ai = 0; ai < anchorsRaw.Length; ai++)
                            {
                                int a = anchorsRaw[ai];
                                if (a >= 0 && a <= safePersonUpper) probeAnchors.Add(a);
                            }

                            var probeStatsArr = new BandProbeStats[probeAnchors.Count];
                            var probeTasks = new List<(int anchorSlot, int dbIdx)>(probeAnchors.Count * 2);
                            for (int ai = 0; ai < probeAnchors.Count; ai++)
                            {
                                int anchor = probeAnchors[ai];
                                int secondIdx = Math.Min(safePersonUpper, anchor + 19);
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

                            Action startBandWaves = () =>
                            {
                                if (isCancelled != null && isCancelled())
                                {
                                    finishBargains("Request timed out");
                                    return;
                                }
                                if (sw.ElapsedMilliseconds >= BargainsHelper.TotalSoftBudgetMs)
                                {
                                    finishBargains(null);
                                    return;
                                }

                                var pseudoFilter = new ScoutFilterCriteria
                                {
                                    MaxAge = effMaxAge < 45 ? (long?)effMaxAge : null,
                                    MinPa = effMinPa > 0 ? (long?)effMinPa : null,
                                    FreeAgentOnly = normMode == "free",
                                    ContractExpiringMonths = normMode == "expiring" ? (int?)effContractMonths : null
                                };

                                int targetRows = (normMode == "free" || normMode == "release_clause" || normMode == "expiring")
                                    ? BargainsHelper.ExpandedTargetScanRows
                                    : BargainsHelper.StandardTargetScanRows;

                                List<int> scanIndices = SmartScoutHelper.BuildSmartScanIndices(
                                    probeStatsArr, pseudoFilter, targetRows, safePersonUpper);

                                // Small custom DB fallback (< 5000 persons)
                                if (scanIndices.Count == 0)
                                {
                                    int fallbackCount = Math.Min(400, safePersonUpper + 1);
                                    for (int idx = 0; idx < fallbackCount; idx++)
                                        scanIndices.Add(idx);
                                }

                                if (scanIndices.Count == 0)
                                {
                                    finishBargains(null);
                                    return;
                                }

                                var touchedBands = new HashSet<int>();
                                Action<int> runBandWave = null;
                                runBandWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishBargains("Request timed out");
                                        return;
                                    }
                                    if (waveOffset >= scanIndices.Count || sw.ElapsedMilliseconds >= BargainsHelper.TotalSoftBudgetMs)
                                    {
                                        finishBargains(null);
                                        return;
                                    }
                                    if (touchedBands.Count >= SmartScoutHelper.MinBandsBeforeEarlyStop)
                                    {
                                        int curHits;
                                        lock (stateLock) curHits = hits.Count;
                                        if (curHits >= effLimit)
                                        {
                                            finishBargains(null);
                                            return;
                                        }
                                    }

                                    int waveCount = Math.Min(BargainsHelper.WaveSize, scanIndices.Count - waveOffset);
                                    for (int wi = 0; wi < waveCount; wi++)
                                        touchedBands.Add(SmartScoutHelper.ResolveBandBucket(scanIndices[waveOffset + wi], false));

                                    int waveRem = waveCount;
                                    Action finishSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                        {
                                            if (!usedRamTurbo)
                                                Interlocked.Add(ref totalScanned, waveCount);
                                            runBandWave(waveOffset + waveCount);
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

                                        InspectPersonForBargain(
                                            pref, dbIdx, "", normMode, effMaxAge, effMinPa, effMaxFee,
                                            effContractMonths, safeGameDate, genderFilter, claimUid, hit =>
                                            {
                                                recordHit(hit);
                                                finishSlot();
                                            });
                                    }
                                };

                                runBandWave(0);
                            };

                            if (probeRem == 0)
                            {
                                startBandWaves();
                                return;
                            }

                            Action finishProbeSlot = () =>
                            {
                                if (Interlocked.Decrement(ref probeRem) == 0)
                                    startBandWaves();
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
                                    BindObjPropsWithContext(pRef, probeProps, 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (pv, ___) =>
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
                                                bool isActive = isP && age >= SimilarityHelper.MinMaxAge && age <= 48 && pca > 0;
                                                bool isAgeMatch = isActive && age <= effMaxAge;

                                                lock (probeLock)
                                                {
                                                    var st = probeStatsArr[anchorSlot];
                                                    st.ValidRows++;
                                                    if (isActive) st.ActivePlayers++;
                                                    if (isAgeMatch) st.AgeMatches++;
                                                    if (isActive && pca > st.MaxCa) st.MaxCa = (int)pca;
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

                        // [v6.2.0] RAM Turbo 119k World Scanner Fast Path for Bargains & Release Clauses
                        EnsureRamEngineReady();
                        if (_ramEngine.IsReady)
                        {
                            int bargainRamPool = (normMode == "free" || normMode == "release_clause" || normMode == "expiring" || normMode == "unhappy")
                                ? 480
                                : 300;
                            var ramScan = RamTurboScanner.ScanBargainCandidates(_ramEngine, effMinPa, bargainRamPool);
                            if (ramScan.Ok && ramScan.TotalPeopleScanned > 0)
                            {
                                usedRamTurbo = true;
                                ramScanMs = ramScan.ElapsedMs;
                                Volatile.Write(ref totalScanned, ramScan.TotalPeopleScanned);

                                if (ramScan.Candidates.Count == 0)
                                {
                                    finishBargains(null);
                                    return;
                                }

                                var ramCandidates = ramScan.Candidates;
                                Action<int> runRamBargainWave = null;
                                runRamBargainWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishBargains("Request timed out");
                                        return;
                                    }

                                    int curHits;
                                    lock (stateLock) curHits = hits.Count;
                                    if (curHits >= effLimit)
                                    {
                                        finishBargains(null);
                                        return;
                                    }

                                    if (waveOffset >= ramCandidates.Count || sw.ElapsedMilliseconds >= BargainsHelper.TotalSoftBudgetMs)
                                    {
                                        if (curHits < Math.Min(effLimit, 15)
                                            && ramScan.MatchedBeforeCap > ramCandidates.Count
                                            && sw.ElapsedMilliseconds < BargainsHelper.TotalSoftBudgetMs - 2000)
                                        {
                                            runStage1Bands();
                                        }
                                        else
                                        {
                                            finishBargains(null);
                                        }
                                        return;
                                    }

                                    int waveCount = Math.Min(BargainsHelper.WaveSize, ramCandidates.Count - waveOffset);
                                    int waveRem = waveCount;
                                    Action finishRamSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                            runRamBargainWave(waveOffset + waveCount);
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

                                        InspectPersonForBargain(
                                            pref, dbIdx, "", normMode, effMaxAge, effMinPa, effMaxFee,
                                            effContractMonths, safeGameDate, genderFilter, claimUid, hit =>
                                            {
                                                recordHit(hit);
                                                finishRamSlot();
                                            });
                                    }
                                };

                                runRamBargainWave(0);
                                return;
                            }
                        }

                        // Free agent mode skips club roster stage
                        if (normMode == "free")
                        {
                            runStage1Bands();
                            return;
                        }

                        // Stage 0: Elite & Major Clubs Roster Harvest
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
                            runStage1Bands();
                            return;
                        }

                        var clubProbeProps = new List<string> { "UniqueId", "Name", "Reputation", "MainTeam" };
                        var clubLock = new object();
                        var seenClubUids = new HashSet<long>();
                        var probedClubs = new List<(long uid, int dbIdx, string name, long rep, InteropReference clubRef, InteropReference mainTeamRef)>();

                        Action harvestClubs = () =>
                        {
                            if (isCancelled != null && isCancelled())
                            {
                                finishBargains("Request timed out");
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
                                int take = Math.Min(BargainsHelper.MaxEliteClubsToHarvest, probedClubs.Count);
                                selectedClubs = probedClubs.GetRange(0, take);
                            }

                            if (selectedClubs.Count == 0 || sw.ElapsedMilliseconds >= BargainsHelper.Stage0SoftBudgetMs)
                            {
                                runStage1Bands();
                                return;
                            }

                            var teamPlayersProps = new List<string> { "Players" };
                            var eliteLock = new object();
                            var seenKeys = new HashSet<string>(StringComparer.Ordinal);
                            var elitePlayers = new List<(InteropReference pref, int dbIdx, string clubName)>(BargainsHelper.MaxElitePlayersToInspect);
                            int teamsRem = selectedClubs.Count;

                            Action startEliteWaves = () =>
                            {
                                if (elitePlayers.Count == 0 || sw.ElapsedMilliseconds >= BargainsHelper.Stage0SoftBudgetMs)
                                {
                                    runStage1Bands();
                                    return;
                                }

                                Action<int> runEliteWave = null;
                                runEliteWave = waveOffset =>
                                {
                                    if (isCancelled != null && isCancelled())
                                    {
                                        finishBargains("Request timed out");
                                        return;
                                    }
                                    if (waveOffset >= elitePlayers.Count || sw.ElapsedMilliseconds >= BargainsHelper.Stage0SoftBudgetMs)
                                    {
                                        runStage1Bands();
                                        return;
                                    }

                                    int waveCount = Math.Min(BargainsHelper.WaveSize, elitePlayers.Count - waveOffset);
                                    int waveRem = waveCount;
                                    Action finishEliteSlot = () =>
                                    {
                                        if (Interlocked.Decrement(ref waveRem) == 0)
                                        {
                                            Interlocked.Add(ref totalScanned, waveCount);
                                            runEliteWave(waveOffset + waveCount);
                                        }
                                    };

                                    for (int ei = 0; ei < waveCount; ei++)
                                    {
                                        var ep = elitePlayers[waveOffset + ei];
                                        InspectPersonForBargain(
                                            ep.pref, ep.dbIdx, ep.clubName, normMode, effMaxAge, effMinPa, effMaxFee,
                                            effContractMonths, safeGameDate, genderFilter, claimUid, hit =>
                                            {
                                                recordHit(hit);
                                                finishEliteSlot();
                                            });
                                    }
                                };

                                runEliteWave(0);
                            };

                            Action finishTeamSlot = () =>
                            {
                                if (Interlocked.Decrement(ref teamsRem) == 0)
                                    startEliteWaves();
                            };

                            for (int si = 0; si < selectedClubs.Count; si++)
                            {
                                var sc = selectedClubs[si];
                                try
                                {
                                    BindObjPropsWithContext(sc.mainTeamRef, teamPlayersProps, 380, false, _cachedMgrRef, sc.mainTeamRef, sc.clubRef, (tVals, ___) =>
                                    {
                                        try
                                        {
                                            var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                            int pCount = list != null ? Math.Min(BargainsHelper.MaxElitePlayersPerClub, list.Count) : 0;
                                            for (int pi = 0; pi < pCount; pi++)
                                            {
                                                InteropReference pref = null;
                                                try { pref = list[pi]?.Get()?.TryCast<InteropReference>(); } catch { }
                                                if (pref == null) continue;

                                                int pDbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                string dedupKey = pDbIdx >= 0 ? $"i_{MiniJson.Num(pDbIdx)}" : SafePersistentId(pref);
                                                lock (eliteLock)
                                                {
                                                    if (elitePlayers.Count >= BargainsHelper.MaxElitePlayersToInspect) break;
                                                    if (!string.IsNullOrEmpty(dedupKey) && !seenKeys.Add(dedupKey)) continue;
                                                    elitePlayers.Add((pref, pDbIdx, sc.name));
                                                }
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleBargains stage0 team[{sc.dbIdx}] error: {ex.Message}");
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
                                finishBargains("Request timed out");
                                return;
                            }
                            if (cOffset >= clubProbes.Count || sw.ElapsedMilliseconds >= BargainsHelper.Stage0SoftBudgetMs)
                            {
                                harvestClubs();
                                return;
                            }

                            int cWaveCount = Math.Min(SimilarityHelper.EliteClubProbeWaveSize, clubProbes.Count - cOffset);
                            int cWaveRem = cWaveCount;
                            Action finishClubSlot = () =>
                            {
                                if (Interlocked.Decrement(ref cWaveRem) == 0)
                                    runClubProbeWave(cOffset + cWaveCount);
                            };

                            for (int ci = 0; ci < cWaveCount; ci++)
                            {
                                var cp = clubProbes[cOffset + ci];
                                try
                                {
                                    BindObjPropsWithContext(cp.clubRef, clubProbeProps, 300, false, _cachedMgrRef, _cachedTeamRef, cp.clubRef, (cv, ___) =>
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
                                                        probedClubs.Add((cUid, cp.dbIdx, cName ?? "", cRep, cp.clubRef, mainTeam));
                                                }
                                            }
                                        }
                                        catch { }
                                        finally
                                        {
                                            finishClubSlot();
                                        }
                                    });
                                }
                                catch
                                {
                                    finishClubSlot();
                                }
                            }
                        };

                        runClubProbeWave(0);
                    });
                }),
                guidErr => onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"mode\":{MiniJson.Esc(normMode)},\"gameDate\":\"\",\"scanned\":0,\"count\":0,\"items\":[]}}"));
        }

        private void InspectPersonForBargain(
            InteropReference personRef,
            int knownDbIdx,
            string fallbackClubName,
            string mode,
            int maxAge,
            int minPa,
            long maxFee,
            int contractMonths,
            string gameDateIso,
            string genderFilter,
            Func<long, bool> claimUid,
            Action<BargainHit> onDone)
        {
            if (personRef == null)
            {
                onDone(null);
                return;
            }

            try
            {
                CaptureSaveGuid(personRef);
                BindObjPropsWithContext(personRef, BargainPersonProps, 360, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, __) =>
                {
                    bool delegatedPhase2 = false;
                    BargainHit immediateHit = null;
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                        if (uid <= 0 || string.IsNullOrEmpty(name)) return;

                        if (claimUid != null && !claimUid(uid)) return;

                        long pca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                        long ppa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                        bool isPlayerProp = TvToBool(vals.GetValueOrDefault("IsPlayer"));
                        bool isPlayer = isPlayerProp || IsPlayerAbilities(pca, ppa);
                        if (!isPlayer || (pca <= 0 && ppa == 0)) return;

                        bool isFemale = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));
                        if (!GenderFlagHelper.MatchesGenderFilter(isFemale, genderFilter)) return;

                        long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                        if (age < SimilarityHelper.MinMaxAge || age > maxAge) return;

                        long effPa = ScoutFilterHelper.EffectivePotential(ppa);
                        if (minPa > 0 && effPa < minPa) return;

                        var clubRef = vals.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                        var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                        bool isFreeAgent = TvToBool(vals.GetValueOrDefault("IsUnemployed"))
                            || (clubRef == null && contractRef == null && string.IsNullOrEmpty(fallbackClubName));

                        if (mode == "free" && !isFreeAgent) return;
                        if ((mode == "release_clause" || mode == "expiring") && contractRef == null) return;

                        long? hierHappiness = TvToLongOrDyn(vals.GetValueOrDefault("HierarchyOverallHappinessLevel"));
                        long negCount = TvToLongOrDyn(vals.GetValueOrDefault("HappinessNegativesCount")) ?? 0;
                        long morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;
                        bool isUnhappy = TvToBool(vals.GetValueOrDefault("IsUnhappy"))
                            || ClubAuditHelper.ComputeIsUnhappy(hierHappiness, negCount, morale);
                        bool isTransferListed = TvToBool(vals.GetValueOrDefault("IsTransferListed"));
                        bool isLoanListed = TvToBool(vals.GetValueOrDefault("IsListedForLoan"));
                        bool effectiveTransferListed = isTransferListed || isLoanListed;

                        if (mode == "unhappy" && !isUnhappy && !effectiveTransferListed)
                            return;

                        int dbIdx = knownDbIdx >= 0 ? knownDbIdx : ExtractCategoryDbIndex(personRef, EntityCategory.Person);
                        string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx);

                        string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                        if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                        string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
                        long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

                        var tvrTv = vals.GetValueOrDefault("TransferValueRange");
                        string valRange = TvToTransferValueRange(tvrTv);
                        long estValMax = TvToTransferValueMax(tvrTv, valRange);

                        long consistency = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("Consistency")), true);
                        long impMatches = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")), true);
                        long injProne = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")), true);
                        long prof = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("AttributeProfessionalism")));
                        long gap = effPa > pca ? (effPa - pca) : 0;

                        Func<string, string, int, long, string, BargainHit> buildHit = (clubName, contractExpiry, monthsLeft, releaseClause, clauseType) =>
                        {
                            int discountPct = BargainsHelper.ComputeDiscountPct(releaseClause, estValMax);
                            bool isUndervalued = discountPct >= 20
                                || (!isFreeAgent && BargainsHelper.IsUndervaluedVsAbility(pca, effPa, age, estValMax));

                            var tags = BargainsHelper.BuildBargainTags(
                                pca, effPa, age, estValMax, releaseClause, discountPct,
                                monthsLeft, contractMonths, isFreeAgent, isUnhappy, effectiveTransferListed);

                            int score = BargainsHelper.ComputeBargainScore(
                                pca, effPa, age, estValMax, releaseClause, discountPct,
                                monthsLeft, contractMonths, isFreeAgent, isUnhappy, effectiveTransferListed,
                                consistency, impMatches, prof, injProne, isUndervalued);

                            if (!BargainsHelper.MatchesBargainMode(
                                mode, maxFee, estValMax, releaseClause, discountPct,
                                monthsLeft, contractMonths, isFreeAgent, isUnhappy,
                                effectiveTransferListed, isUndervalued, score))
                            {
                                return null;
                            }

                            var sb = new StringBuilder(576);
                            sb.Append("{");
                            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"dbIdx\":{MiniJson.Num(dbIdx)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"age\":{MiniJson.Num(age)},");
                            sb.Append($"\"isFemale\":{(isFemale ? "true" : "false")},");
                            sb.Append($"\"position\":{MiniJson.Esc(pos ?? "")},");
                            sb.Append($"\"club\":{MiniJson.Esc(clubName ?? "")},");
                            sb.Append($"\"nationality\":{MiniJson.Esc(nat ?? "")},");
                            sb.Append($"\"ca\":{MiniJson.Num(pca)},");
                            sb.Append($"\"pa\":{MiniJson.Num(ppa)},");
                            sb.Append($"\"gap\":{MiniJson.Num(gap)},");
                            sb.Append($"\"valueRange\":{MiniJson.Esc(valRange ?? "")},");
                            sb.Append($"\"estimatedValueMax\":{MiniJson.Num(estValMax)},");
                            sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                            sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                            sb.Append($"\"monthsLeft\":{MiniJson.Num(monthsLeft)},");
                            sb.Append($"\"releaseClause\":{MiniJson.Num(releaseClause)},");
                            sb.Append($"\"releaseClauseType\":{MiniJson.Esc(clauseType ?? "")},");
                            sb.Append($"\"valueDiscountPct\":{MiniJson.Num(discountPct)},");
                            sb.Append($"\"isUnhappy\":{(isUnhappy ? "true" : "false")},");
                            sb.Append($"\"isTransferListed\":{(isTransferListed ? "true" : "false")},");
                            sb.Append($"\"isFreeAgent\":{(isFreeAgent ? "true" : "false")},");
                            sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
                            sb.Append($"\"importantMatches\":{MiniJson.Num(impMatches)},");
                            sb.Append($"\"professionalism\":{MiniJson.Num(prof)},");
                            sb.Append($"\"injuryProneness\":{MiniJson.Num(injProne)},");
                            sb.Append($"\"bargainScore\":{MiniJson.Num(score)},");
                            sb.Append("\"bargainTags\":[");
                            for (int ti = 0; ti < tags.Count; ti++)
                            {
                                if (ti > 0) sb.Append(",");
                                sb.Append(MiniJson.Esc(tags[ti]));
                            }
                            sb.Append("]}");

                            return new BargainHit
                            {
                                Uid = uid,
                                DbIdx = dbIdx,
                                Ca = pca,
                                Pa = ppa,
                                EffectivePa = effPa,
                                BargainScore = score,
                                ValueDiscountPct = discountPct,
                                RefKey = refKey,
                                Json = sb.ToString(),
                                PersonRef = personRef
                            };
                        };

                        bool needClubBind = !isFreeAgent && clubRef != null && string.IsNullOrEmpty(fallbackClubName);
                        bool needContractBind = !isFreeAgent && contractRef != null;
                        int subPending = (needClubBind ? 1 : 0) + (needContractBind ? 1 : 0);

                        if (subPending == 0)
                        {
                            immediateHit = buildHit(isFreeAgent ? "" : (fallbackClubName ?? ""), "", -1, 0, "");
                            return;
                        }

                        delegatedPhase2 = true;
                        string resolvedClubName = fallbackClubName ?? "";
                        string resolvedExpiry = "";
                        int resolvedMonthsLeft = -1;
                        long resolvedClause = 0;
                        string resolvedClauseType = "";

                        Action subDone = () =>
                        {
                            if (Interlocked.Decrement(ref subPending) == 0)
                            {
                                BargainHit hit = null;
                                try
                                {
                                    hit = buildHit(resolvedClubName, resolvedExpiry, resolvedMonthsLeft, resolvedClause, resolvedClauseType);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"InspectPersonForBargain phase2[{dbIdx}] error: {ex.Message}");
                                }
                                finally
                                {
                                    onDone(hit);
                                }
                            }
                        };

                        if (needClubBind)
                        {
                            try
                            {
                                BindObjProps(clubRef, new List<string> { "Name" }, 200, false, (cv, ___) =>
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

                        if (needContractBind)
                        {
                            try
                            {
                                BindObjPropsWithContext(contractRef, BargainContractProps, 240, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cv, ___) =>
                                {
                                    try
                                    {
                                        string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                        string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                        string isoEnd = "";
                                        if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                            isoEnd = parsedEndIso;
                                        else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                            isoEnd = parsedShortIso;

                                        string rawExpiry = !string.IsNullOrEmpty(isoEnd)
                                            ? isoEnd
                                            : (!string.IsNullOrEmpty(shortText) ? shortText : endRaw);
                                        string sanitized = SimilarityHelper.SanitizeContractExpiry(rawExpiry);
                                        bool wasBogus = !string.IsNullOrWhiteSpace(rawExpiry) && string.IsNullOrEmpty(sanitized);
                                        resolvedExpiry = sanitized;

                                        bool expSoon = !wasBogus && TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                        resolvedMonthsLeft = wasBogus
                                            ? -1
                                            : ClubAuditHelper.ComputeContractMonthsLeft(resolvedExpiry, gameDateIso, expSoon);

                                        // Check release clause variants and pick the lowest active positive clause
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("MinimumFeeReleaseClauseValue")), "Minimum Fee", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("ReleaseClause")), "Minimum Fee", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("ChampionsLeagueReleaseClause")), "CL Clubs", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("MinimumFeeReleaseClauseHigherDivisionValue")), "CL Clubs", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("ForeignClubReleaseClause")), "Foreign Clubs", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("MinimumFeeReleaseClauseForeignClubsValue")), "Foreign Clubs", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("RelegationReleaseClause")), "Relegation", ref resolvedClause, ref resolvedClauseType);
                                        TryConsiderClause(TvToMoneyLong(cv.GetValueOrDefault("RelegationReleaseClauseValue")), "Relegation", ref resolvedClause, ref resolvedClauseType);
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
                        Plugin.WriteLog($"InspectPersonForBargain[{knownDbIdx}] error: {ex.Message}");
                    }
                    finally
                    {
                        if (!delegatedPhase2) onDone(immediateHit);
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"InspectPersonForBargain bind[{knownDbIdx}] error: {ex.Message}");
                onDone(null);
            }
        }

        private static void TryConsiderClause(long candidate, string clauseLabel, ref long bestClause, ref string bestLabel)
        {
            if (candidate <= 0) return;
            if (bestClause <= 0 || candidate < bestClause)
            {
                bestClause = candidate;
                bestLabel = clauseLabel;
            }
        }
    }
}
