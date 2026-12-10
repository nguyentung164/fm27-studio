using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;

namespace FM27StudioBridge
{
    internal static class RamPhase4ClauseOffsets
    {
        // All offsets below are strictly READ-ONLY and verified directly from FM27 game_plugin.dll disassembly:
        //
        // 1. db::FULL_CONTRACT (vtable 0x184C5DFB8):
        //    - +0x68..+0x70: std::vector<CONTRACT_BONUS_CLAUSE_8B> (stride 8 bytes; sanity cap <= 64 elements)
        //    - Each 8-byte element:
        //        +0x00: int32 Value (base currency GBP amount)
        //        +0x04: int16 SubValue (-1 / 0xFFFF if unused; percentage, landmark count, or extension years)
        //        +0x06: byte Type (0..41 = 0x00..0x29; verified @ 0x184F158A8 + 0x184186D50)
        //        +0x07: byte Flags
        public const int FullContractEntriesBeginOffset = 0x68;
        public const int FullContractEntriesEndOffset = 0x70;
        public const int ClauseEntryStride = 8;
        public const int ClauseValueOffset = 0x00;
        public const int ClauseSubValueOffset = 0x04;
        public const int ClauseTypeOffset = 0x06;
        public const int ClauseFlagsOffset = 0x07;

        public const byte MaxClauseTypeId = 41;
        public const int MaxEntriesPerContract = 64;

        // Verified bitmasks from FM27 game_plugin.dll disassembly:
        public const ulong HasValueMask = 0x3FF880F2407UL;
        public const ulong HasSubValueMask = 0x3002778EF38UL;
        // Release clause types: {0, 1, 2, 16, 17, 18, 27, 31}
        public const ulong ReleaseClauseMask =
            (1UL << 0) | (1UL << 1) | (1UL << 2)
            | (1UL << 16) | (1UL << 17) | (1UL << 18)
            | (1UL << 27) | (1UL << 31);

        // Verified person & club display-name string offsets from FM27 game_plugin.dll disassembly:
        // - db::ACTUAL_PERSON:
        //     +0x18: sicore::STRING* Nickname (verified in slot +0x158 @ 0x1816B39C0 & 0x1816B3961)
        //     +0x28: NAME_ENTRY* FirstName  -> *(ptr + 0x00) = sicore::STRING* (slot +0x138 @ 0x1816B38B0)
        //     +0x30: NAME_ENTRY* SecondName -> *(ptr + 0x00) = sicore::STRING* (slot +0x140 @ 0x1816B38D0)
        //     +0x38: NAME_ENTRY* CommonName -> *(ptr + 0x00) = sicore::STRING* (slot +0x148 @ 0x1816B38F0)
        // - db::CLUB:
        //     +0xC0: sicore::STRING* FullName  (verified in CLUB::GetName @ 0x1811311F1 & slot +0x100 @ 0x18119EC60)
        //     +0xC8: sicore::STRING* ShortName (verified in CLUB::GetName @ 0x181131243 & slot +0x108 @ 0x18119EC70)
        public const int ActualPersonNicknamePtrOffset = 0x18;
        public const int ActualPersonFirstNameEntryPtrOffset = 0x28;
        public const int ActualPersonSecondNameEntryPtrOffset = 0x30;
        public const int ActualPersonCommonNameEntryPtrOffset = 0x38;
        public const int ClubFullNamePtrOffset = 0xC0;
        public const int ClubShortNamePtrOffset = 0xC8;
        // Verified from game_plugin.dll @ 0x18112CDE0 (`mov rax, [rcx+0xD8]; ret`), 0x182424600 & 0x1841875D1 (`[CLUB+0xD8] = db::NATION*`, `[NATION+0x0C] = NationUid`)
        public const int ClubNationPtrOffset = 0xD8;

        public const int DefaultScanLimit = 200;
        public const int MaxScanLimit = 500;
        public const int DefaultNationClubsLimit = 60;
        public const int MaxNationClubsLimit = 200;
    }

    internal sealed class RamContractClauseEntry
    {
        public int TypeId;
        public string Code = "";
        public string Category = "other";
        public string Label = "";
        public int Value;
        public int? SubValue;
        public int Flags;
        public bool IsReleaseClause;
    }

    internal sealed class RamReleaseClauseHit
    {
        public string RefKey = "";
        public long Uid;
        public int DbIndex = -1;
        public string Name = "";
        public int Age;
        public string DobIso = "";
        public int Ca;
        public int Pa;
        public int Headroom;
        public long ClubUid;
        public int ClubDbIndex = -1;
        public string ClubRefKey = "";
        public string ClubName = "";
        public int WeeklyWage;
        public string ExpiryDateIso = "";
        public bool IsNewgen;
        public bool IsFemale;
        public int ClauseTypeId;
        public string ClauseCode = "";
        public string ClauseLabel = "";
        public int ReleaseFee;
        public int Flags;
        public int Professionalism;
        public int Ambition;
        public int Consistency;
        public int ImportantMatches;
        public int InjuryProneness;
    }

    internal sealed class RamReleaseClauseScanQuery
    {
        public int? MaxFee;
        public int? MinFee;
        public int? MinCa;
        public int? MinPa;
        public int? MaxAge;
        public string ClauseType = "all";
        public bool NewgenOnly;
        public int Limit = RamPhase4ClauseOffsets.DefaultScanLimit;
        public DateTime? ReferenceDateUtc;
    }

    internal sealed class RamReleaseClauseScanResult
    {
        public bool Ok;
        public string Source = "ram";
        public long ElapsedMs;
        public int ScannedPersons;
        public int MatchedTotal;
        public List<RamReleaseClauseHit> Items = new List<RamReleaseClauseHit>();
        public string Error = "";
    }

    internal sealed class RamNationClubItem
    {
        public string RefKey = "";
        public long Uid;
        public int DbIndex = -1;
        public string Name = "";
        public string ShortName = "";
        public long NationUid;
        public bool IsFemale;
        public int Reputation;
        public int WorldReputation;
        public int? Balance;
        public int? TransferBudget;
        public int? WageBudget;
        public int? TrainingFacilities;
        public int? YouthFacilities;
        public int? JuniorCoaching;
        public int? YouthRecruitment;
    }

    internal sealed class RamNationClubsResult
    {
        public bool Ok;
        public string Source = "ram";
        public long NationUid;
        public string GenderFilter = "all";
        public long ElapsedMs;
        public int ScannedClubs;
        public int TotalMatched;
        public int MaleCount;
        public int FemaleCount;
        public List<RamNationClubItem> Clubs = new List<RamNationClubItem>();
        public string Error = "";
    }

    internal static class RamPhase4ClauseHelper
    {
        private readonly struct ClauseMeta
        {
            public readonly string Code;
            public readonly string Category;
            public readonly string Label;

            public ClauseMeta(string code, string category, string label)
            {
                Code = code;
                Category = category;
                Label = label;
            }
        }

        // Exact 42-entry table (0..41) verified from FM27 game_plugin.dll @ 0x184F158A8 + 0x184186D50
        private static readonly ClauseMeta[] ClauseTable = new ClauseMeta[]
        {
            new ClauseMeta("min_fee_release",            "release_clause", "Min Fee Release Clause"),                     // 0
            new ClauseMeta("relegation_release",         "release_clause", "Relegation Release Clause"),                  // 1
            new ClauseMeta("non_promotion_release",      "release_clause", "Non-Promotion Release Clause"),               // 2
            new ClauseMeta("yearly_wage_rise",           "wage_clause",    "Yearly Wage Rise"),                           // 3
            new ClauseMeta("promotion_wage_rise",        "wage_clause",    "Promotion Wage Rise"),                        // 4
            new ClauseMeta("relegation_wage_drop",       "wage_clause",    "Relegation Wage Drop"),                       // 5
            new ClauseMeta("non_playing_job_release",    "other",          "Non-Playing Job Offer Release"),              // 6
            new ClauseMeta("release_any_time",           "other",          "Release At Any Time"),                        // 7
            new ClauseMeta("sell_on_fee_pct",            "sell_on",        "Sell-On Fee Percentage"),                     // 8
            new ClauseMeta("sell_on_profit_pct",         "sell_on",        "Sell-On Profit Percentage"),                  // 9
            new ClauseMeta("goal_landmark_bonus",        "bonus",          "Goal Landmark Bonus"),                        // 10
            new ClauseMeta("one_year_ext_games",         "extension",      "1-Year Extension After League Games"),        // 11
            new ClauseMeta("match_highest_earner",       "wage_clause",    "Match Highest Earner"),                       // 12
            new ClauseMeta("wage_rise_league_games",     "wage_clause",    "Wage Rise After League Games"),               // 13
            new ClauseMeta("promotion_wage_rise_alt",    "wage_clause",    "Promotion Wage Rise"),                        // 14
            new ClauseMeta("relegation_wage_drop_alt",   "wage_clause",    "Relegation Wage Drop"),                       // 15
            new ClauseMeta("min_fee_release_foreign",    "release_clause", "Min Fee Release (Foreign Clubs)"),            // 16
            new ClauseMeta("min_fee_release_higher_div", "release_clause", "Min Fee Release (Higher Division)"),          // 17
            new ClauseMeta("min_fee_release_domestic",   "release_clause", "Min Fee Release (Domestic Clubs)"),           // 18
            new ClauseMeta("wage_rise_intl_caps",        "wage_clause",    "Wage Rise After Intl Caps"),                  // 19
            new ClauseMeta("sponsor_wage_pct",           "wage_clause",    "% Wages Paid By Sponsor"),                    // 20
            new ClauseMeta("gate_receipts_pct",          "wage_clause",    "% Gate Receipts To Player"),                  // 21
            new ClauseMeta("club_option_ext",            "extension",      "Optional Club Extension"),                      // 22
            new ClauseMeta("waive_manager_comp",         "other",          "Waive Compensation (Manager Job)"),           // 23
            new ClauseMeta("compensation_leave_pct",     "sell_on",        "% Compensation Required To Leave"),           // 24
            new ClauseMeta("one_year_ext_promoted",      "extension",      "1-Year Ext After Games (If Promoted)"),       // 25
            new ClauseMeta("one_year_ext_avoid_rel",     "extension",      "1-Year Ext After Games (Avoid Relegation)"),  // 26
            new ClauseMeta("min_fee_release_main_cont",  "release_clause", "Min Fee Release (Main Continental)"),         // 27
            new ClauseMeta("mls_guaranteed",             "other",          "MLS Guaranteed Contract"),                    // 28
            new ClauseMeta("auto_ext_promoted",          "extension",      "Automatic Extension (If Promoted)"),          // 29
            new ClauseMeta("injury_release",             "other",          "Injury Release Clause"),                      // 30
            new ClauseMeta("min_fee_release_any_cont",   "release_clause", "Min Fee Release (Any Continental)"),          // 31
            new ClauseMeta("appearance_bonus",           "bonus",          "Appearance Bonus"),                           // 32
            new ClauseMeta("goal_bonus",                 "bonus",          "Goal Bonus"),                                 // 33
            new ClauseMeta("clean_sheet_bonus",          "bonus",          "Clean Sheet Bonus"),                          // 34
            new ClauseMeta("season_bonus_35",            "bonus",          "Season Milestone Bonus"),                     // 35
            new ClauseMeta("season_bonus_36",            "bonus",          "Competition Bonus"),                          // 36
            new ClauseMeta("intl_cap_bonus",             "bonus",          "International Cap Bonus"),                    // 37
            new ClauseMeta("unused_sub_bonus",           "bonus",          "Unused Sub Bonus"),                           // 38
            new ClauseMeta("assist_bonus",               "bonus",          "Assist Bonus"),                               // 39
            new ClauseMeta("assist_landmark_bonus",      "bonus",          "Assist Landmark Bonus"),                      // 40
            new ClauseMeta("ga_landmark_bonus",          "bonus",          "Goals & Assists Landmark Bonus")              // 41
        };

        private static readonly Dictionary<string, int> ReleaseClauseCodeToTypeId =
            new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
            {
                ["min_fee_release"] = 0,
                ["relegation_release"] = 1,
                ["non_promotion_release"] = 2,
                ["min_fee_release_foreign"] = 16,
                ["min_fee_release_higher_div"] = 17,
                ["min_fee_release_domestic"] = 18,
                ["min_fee_release_main_cont"] = 27,
                ["min_fee_release_any_cont"] = 31
            };

        public static bool IsReleaseClauseType(byte typeId)
        {
            return typeId <= RamPhase4ClauseOffsets.MaxClauseTypeId
                && ((RamPhase4ClauseOffsets.ReleaseClauseMask >> typeId) & 1UL) != 0UL;
        }

        public static bool HasValueField(byte typeId)
        {
            return typeId <= RamPhase4ClauseOffsets.MaxClauseTypeId
                && ((RamPhase4ClauseOffsets.HasValueMask >> typeId) & 1UL) != 0UL;
        }

        public static bool HasSubValueField(byte typeId)
        {
            return typeId <= RamPhase4ClauseOffsets.MaxClauseTypeId
                && ((RamPhase4ClauseOffsets.HasSubValueMask >> typeId) & 1UL) != 0UL;
        }

        public static int ClampLimit(int requested)
        {
            if (requested <= 0) return RamPhase4ClauseOffsets.DefaultScanLimit;
            if (requested > RamPhase4ClauseOffsets.MaxScanLimit) return RamPhase4ClauseOffsets.MaxScanLimit;
            return requested;
        }

        public static int ClampNationClubsLimit(int requested)
        {
            if (requested <= 0) return RamPhase4ClauseOffsets.DefaultNationClubsLimit;
            if (requested > RamPhase4ClauseOffsets.MaxNationClubsLimit) return RamPhase4ClauseOffsets.MaxNationClubsLimit;
            return requested;
        }

        public static string NormalizeGenderFilter(string gender)
        {
            if (string.IsNullOrWhiteSpace(gender)) return "all";
            string norm = gender.Trim().ToLowerInvariant();
            if (norm == "male" || norm == "men" || norm == "nam") return "male";
            if (norm == "female" || norm == "women" || norm == "nu") return "female";
            return "all";
        }

        public static int CompareNationClubs(RamNationClubItem a, RamNationClubItem b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = b.Reputation.CompareTo(a.Reputation);
            if (cmp != 0) return cmp;
            cmp = b.WorldReputation.CompareTo(a.WorldReputation);
            if (cmp != 0) return cmp;
            cmp = string.Compare(a.Name ?? "", b.Name ?? "", StringComparison.OrdinalIgnoreCase);
            if (cmp != 0) return cmp;
            return a.Uid.CompareTo(b.Uid);
        }

        // Returns false when clauseType is "all"/empty (no filter).
        // Returns true with filterTypeId >= 0 for a valid release clause filter, or filterTypeId = -2 for an unrecognized filter.
        public static bool TryParseClauseTypeFilter(string clauseType, out int filterTypeId)
        {
            filterTypeId = -1;
            if (string.IsNullOrWhiteSpace(clauseType)) return false;
            string norm = clauseType.Trim();
            if (string.Equals(norm, "all", StringComparison.OrdinalIgnoreCase))
                return false;

            if (ReleaseClauseCodeToTypeId.TryGetValue(norm, out int byCode))
            {
                filterTypeId = byCode;
                return true;
            }

            if (int.TryParse(norm, NumberStyles.Integer, CultureInfo.InvariantCulture, out int numId)
                && numId >= 0 && numId <= RamPhase4ClauseOffsets.MaxClauseTypeId
                && IsReleaseClauseType((byte)numId))
            {
                filterTypeId = numId;
                return true;
            }

            filterTypeId = -2;
            return true;
        }

        public static RamContractClauseEntry DecodeEntry(int rawValue, short rawSubValue, byte typeId, byte flags)
        {
            string code;
            string category;
            string label;
            bool hasValue;
            bool hasSubValue;

            if (typeId <= RamPhase4ClauseOffsets.MaxClauseTypeId)
            {
                ClauseMeta meta = ClauseTable[typeId];
                code = meta.Code;
                category = meta.Category;
                label = meta.Label;
                hasValue = HasValueField(typeId);
                hasSubValue = HasSubValueField(typeId);
            }
            else
            {
                code = $"clause_{typeId}";
                category = "other";
                label = $"Clause #{typeId}";
                hasValue = true;
                hasSubValue = true;
            }

            bool isRelease = IsReleaseClauseType(typeId);
            int decodedValue = hasValue ? rawValue : 0;
            int? decodedSubValue = (hasSubValue && rawSubValue >= 0) ? (int?)rawSubValue : null;

            return new RamContractClauseEntry
            {
                TypeId = typeId,
                Code = code,
                Category = category,
                Label = label,
                Value = decodedValue,
                SubValue = decodedSubValue,
                Flags = flags,
                IsReleaseClause = isRelease
            };
        }

        public static bool TryReadContractEntries(
            IntPtr contractPtr,
            int maxEntries,
            out List<RamContractClauseEntry> clauses,
            out List<RamContractClauseEntry> bonuses,
            out List<RamContractClauseEntry> releaseClauses,
            out int? minReleaseFee)
        {
            return TryReadContractEntries(
                Win32RamAccessor.Instance,
                contractPtr,
                maxEntries,
                out clauses,
                out bonuses,
                out releaseClauses,
                out minReleaseFee);
        }

        public static bool TryReadContractEntries(
            ILiveRamAccessor mem,
            IntPtr contractPtr,
            int maxEntries,
            out List<RamContractClauseEntry> clauses,
            out List<RamContractClauseEntry> bonuses,
            out List<RamContractClauseEntry> releaseClauses,
            out int? minReleaseFee)
        {
            clauses = new List<RamContractClauseEntry>();
            bonuses = new List<RamContractClauseEntry>();
            releaseClauses = new List<RamContractClauseEntry>();
            minReleaseFee = null;

            if (mem == null || contractPtr == IntPtr.Zero)
                return false;

            long cAddr = contractPtr.ToInt64();
            IntPtr vecSlot = new IntPtr(cAddr + RamPhase4ClauseOffsets.FullContractEntriesBeginOffset);
            if (!mem.IsReadable(vecSlot, 16))
                return false;

            IntPtr begin = mem.ReadPtr(vecSlot);
            IntPtr end = mem.ReadPtr(new IntPtr(cAddr + RamPhase4ClauseOffsets.FullContractEntriesEndOffset));

            if (begin == IntPtr.Zero && end == IntPtr.Zero)
                return true;

            long span = end.ToInt64() - begin.ToInt64();
            if (begin == IntPtr.Zero || span <= 0 || (span % RamPhase4ClauseOffsets.ClauseEntryStride) != 0)
                return false;

            long rawCount = span / RamPhase4ClauseOffsets.ClauseEntryStride;
            if (rawCount < 1 || rawCount > RamPhase4ClauseOffsets.MaxEntriesPerContract)
                return false;

            int cap = maxEntries > 0
                ? Math.Min(maxEntries, RamPhase4ClauseOffsets.MaxEntriesPerContract)
                : RamPhase4ClauseOffsets.MaxEntriesPerContract;
            int readCount = (int)Math.Min(rawCount, cap);

            if (!mem.IsReadable(begin, readCount * RamPhase4ClauseOffsets.ClauseEntryStride))
                return false;

            long baseAddr = begin.ToInt64();
            for (int i = 0; i < readCount; i++)
            {
                long elemAddr = baseAddr + (long)i * RamPhase4ClauseOffsets.ClauseEntryStride;
                int rawVal = mem.ReadInt32(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseValueOffset));
                short rawSub = mem.ReadInt16(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseSubValueOffset));
                byte typeId = mem.ReadByte(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseTypeOffset));
                byte flags = mem.ReadByte(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseFlagsOffset));

                if (typeId > RamPhase4ClauseOffsets.MaxClauseTypeId)
                    continue;

                var entry = DecodeEntry(rawVal, rawSub, typeId, flags);
                if (string.Equals(entry.Category, "bonus", StringComparison.Ordinal))
                {
                    bonuses.Add(entry);
                }
                else
                {
                    clauses.Add(entry);
                    if (entry.IsReleaseClause)
                    {
                        releaseClauses.Add(entry);
                        if (entry.Value > 0 && (!minReleaseFee.HasValue || entry.Value < minReleaseFee.Value))
                            minReleaseFee = entry.Value;
                    }
                }
            }

            return true;
        }

        public static int ComputeAgeFromGameDob(int dobYear, int rawDobDayOfYear, DateTime referenceDate)
        {
            if (dobYear < 1900 || dobYear > 2200) return 0;
            int dayOfYear = rawDobDayOfYear & 0x1FF;
            if (dayOfYear < 0 || dayOfYear > 366) return 0;
            int maxDay = DateTime.IsLeapYear(dobYear) ? 365 : 364;
            if (dayOfYear > maxDay) dayOfYear = maxDay;
            try
            {
                DateTime dob = new DateTime(dobYear, 1, 1).AddDays(dayOfYear);
                int age = referenceDate.Year - dob.Year;
                if (referenceDate.Month < dob.Month || (referenceDate.Month == dob.Month && referenceDate.Day < dob.Day))
                    age--;
                return age >= 0 ? age : 0;
            }
            catch
            {
                return 0;
            }
        }

        public static bool MatchesReleaseClauseQuery(RamReleaseClauseHit hit, RamReleaseClauseScanQuery query)
        {
            if (hit == null || hit.ReleaseFee <= 0) return false;
            if (query == null) return true;

            if (query.MaxFee.HasValue && query.MaxFee.Value > 0 && hit.ReleaseFee > query.MaxFee.Value)
                return false;
            if (query.MinFee.HasValue && query.MinFee.Value > 0 && hit.ReleaseFee < query.MinFee.Value)
                return false;
            if (query.MinCa.HasValue && query.MinCa.Value > 0 && hit.Ca < query.MinCa.Value)
                return false;
            if (query.MinPa.HasValue && query.MinPa.Value > 0 && hit.Pa < query.MinPa.Value)
                return false;
            if (query.MaxAge.HasValue && query.MaxAge.Value > 0 && (hit.Age <= 0 || hit.Age > query.MaxAge.Value))
                return false;
            if (query.NewgenOnly && !hit.IsNewgen)
                return false;

            if (TryParseClauseTypeFilter(query.ClauseType, out int filterTypeId))
            {
                if (filterTypeId < 0 || hit.ClauseTypeId != filterTypeId)
                    return false;
            }

            return true;
        }

        public static int CompareReleaseClauseHits(RamReleaseClauseHit a, RamReleaseClauseHit b)
        {
            if (ReferenceEquals(a, b)) return 0;
            if (a == null) return 1;
            if (b == null) return -1;

            int cmp = b.Pa.CompareTo(a.Pa);
            if (cmp != 0) return cmp;
            cmp = a.ReleaseFee.CompareTo(b.ReleaseFee);
            if (cmp != 0) return cmp;
            cmp = b.Ca.CompareTo(a.Ca);
            if (cmp != 0) return cmp;
            cmp = a.Age.CompareTo(b.Age);
            if (cmp != 0) return cmp;
            cmp = a.Uid.CompareTo(b.Uid);
            if (cmp != 0) return cmp;
            return a.ClauseTypeId.CompareTo(b.ClauseTypeId);
        }

        public static List<RamReleaseClauseHit> FilterSortAndCapHits(
            IReadOnlyList<RamReleaseClauseHit> source,
            RamReleaseClauseScanQuery query,
            out int matchedTotal)
        {
            matchedTotal = 0;
            var filtered = new List<RamReleaseClauseHit>();
            if (source == null || source.Count == 0)
                return filtered;

            for (int i = 0; i < source.Count; i++)
            {
                var h = source[i];
                if (MatchesReleaseClauseQuery(h, query))
                    filtered.Add(h);
            }

            matchedTotal = filtered.Count;
            filtered.Sort(CompareReleaseClauseHits);

            int cap = ClampLimit(query?.Limit ?? RamPhase4ClauseOffsets.DefaultScanLimit);
            if (filtered.Count > cap)
                filtered.RemoveRange(cap, filtered.Count - cap);

            return filtered;
        }

        public static void AppendClauseEntryJson(StringBuilder sb, RamContractClauseEntry e)
        {
            if (sb == null) return;
            if (e == null)
            {
                sb.Append("null");
                return;
            }

            sb.Append("{");
            sb.Append($"\"typeId\":{MiniJson.Num(e.TypeId)},");
            sb.Append($"\"code\":{MiniJson.Esc(e.Code ?? "")},");
            sb.Append($"\"category\":{MiniJson.Esc(e.Category ?? "other")},");
            sb.Append($"\"label\":{MiniJson.Esc(e.Label ?? "")},");
            sb.Append($"\"value\":{MiniJson.Num(e.Value)},");
            sb.Append("\"subValue\":");
            if (e.SubValue.HasValue) sb.Append(MiniJson.Num(e.SubValue.Value));
            else sb.Append("null");
            sb.Append(",");
            sb.Append($"\"flags\":{MiniJson.Num(e.Flags)},");
            sb.Append($"\"isReleaseClause\":{(e.IsReleaseClause ? "true" : "false")}");
            sb.Append("}");
        }

        public static string SerializeClauseEntryJson(RamContractClauseEntry entry)
        {
            var sb = new StringBuilder(160);
            AppendClauseEntryJson(sb, entry);
            return sb.ToString();
        }

        public static void AppendClauseListJson(StringBuilder sb, IReadOnlyList<RamContractClauseEntry> entries)
        {
            sb.Append("[");
            if (entries != null)
            {
                for (int i = 0; i < entries.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    AppendClauseEntryJson(sb, entries[i]);
                }
            }
            sb.Append("]");
        }

        public static string SerializeReleaseClausesJson(RamReleaseClauseScanResult result)
        {
            if (result == null || !result.Ok)
            {
                string err = result?.Error ?? "release_clause_scan_unavailable";
                string src = string.IsNullOrEmpty(result?.Source) ? "unavailable" : result.Source;
                return $"{{\"ok\":false,\"source\":{MiniJson.Esc(src)},\"elapsedMs\":{MiniJson.Num(result?.ElapsedMs ?? 0)},\"scannedPersons\":{MiniJson.Num(result?.ScannedPersons ?? 0)},\"matchedTotal\":0,\"count\":0,\"items\":[],\"error\":{MiniJson.Esc(err)}}}";
            }

            int count = result.Items?.Count ?? 0;
            var sb = new StringBuilder(256 + count * 360);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"source\":{MiniJson.Esc(string.IsNullOrEmpty(result.Source) ? "ram" : result.Source)},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(result.ElapsedMs)},");
            sb.Append($"\"scannedPersons\":{MiniJson.Num(result.ScannedPersons)},");
            sb.Append($"\"matchedTotal\":{MiniJson.Num(result.MatchedTotal)},");
            sb.Append($"\"count\":{MiniJson.Num(count)},");
            sb.Append("\"items\":[");
            if (result.Items != null)
            {
                for (int i = 0; i < result.Items.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var h = result.Items[i];
                    sb.Append("{");
                    sb.Append($"\"refKey\":{MiniJson.Esc(h.RefKey ?? "")},");
                    sb.Append($"\"uid\":{MiniJson.Num(h.Uid)},");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(h.DbIndex)},");
                    sb.Append($"\"name\":{MiniJson.Esc(h.Name ?? "")},");
                    sb.Append($"\"age\":{MiniJson.Num(h.Age)},");
                    sb.Append($"\"dobIso\":{MiniJson.Esc(h.DobIso ?? "")},");
                    sb.Append($"\"ca\":{MiniJson.Num(h.Ca)},");
                    sb.Append($"\"pa\":{MiniJson.Num(h.Pa)},");
                    sb.Append($"\"headroom\":{MiniJson.Num(h.Headroom)},");
                    sb.Append($"\"clubUid\":{MiniJson.Num(h.ClubUid)},");
                    sb.Append($"\"clubDbIndex\":{MiniJson.Num(h.ClubDbIndex)},");
                    sb.Append($"\"clubRefKey\":{MiniJson.Esc(h.ClubRefKey ?? "")},");
                    sb.Append($"\"clubName\":{MiniJson.Esc(h.ClubName ?? "")},");
                    sb.Append($"\"weeklyWage\":{MiniJson.Num(h.WeeklyWage)},");
                    sb.Append($"\"expiryDateIso\":{MiniJson.Esc(h.ExpiryDateIso ?? "")},");
                    sb.Append($"\"isNewgen\":{(h.IsNewgen ? "true" : "false")},");
                    sb.Append($"\"isFemale\":{(h.IsFemale ? "true" : "false")},");
                    sb.Append($"\"clauseTypeId\":{MiniJson.Num(h.ClauseTypeId)},");
                    sb.Append($"\"clauseCode\":{MiniJson.Esc(h.ClauseCode ?? "")},");
                    sb.Append($"\"clauseLabel\":{MiniJson.Esc(h.ClauseLabel ?? "")},");
                    sb.Append($"\"releaseFee\":{MiniJson.Num(h.ReleaseFee)},");
                    sb.Append($"\"flags\":{MiniJson.Num(h.Flags)},");
                    sb.Append($"\"professionalism\":{MiniJson.Num(h.Professionalism)},");
                    sb.Append($"\"ambition\":{MiniJson.Num(h.Ambition)},");
                    sb.Append($"\"consistency\":{MiniJson.Num(h.Consistency)},");
                    sb.Append($"\"importantMatches\":{MiniJson.Num(h.ImportantMatches)},");
                    sb.Append($"\"injuryProneness\":{MiniJson.Num(h.InjuryProneness)}");
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static void AppendNullableInt(StringBuilder sb, string key, int? val)
        {
            sb.Append($"\"{key}\":");
            if (val.HasValue) sb.Append(MiniJson.Num(val.Value));
            else sb.Append("null");
        }

        public static string SerializeNationClubsJson(RamNationClubsResult result)
        {
            if (result == null || !result.Ok)
            {
                string err = result?.Error ?? "nation_clubs_scan_unavailable";
                string src = string.IsNullOrEmpty(result?.Source) ? "unavailable" : result.Source;
                long natUid = result?.NationUid ?? 0L;
                string gFilter = NormalizeGenderFilter(result?.GenderFilter);
                return $"{{\"ok\":false,\"source\":{MiniJson.Esc(src)},\"nationUid\":{MiniJson.Num(natUid)},\"gender\":{MiniJson.Esc(gFilter)},\"elapsedMs\":{MiniJson.Num(result?.ElapsedMs ?? 0)},\"scannedClubs\":{MiniJson.Num(result?.ScannedClubs ?? 0)},\"totalMatched\":0,\"maleCount\":0,\"femaleCount\":0,\"count\":0,\"clubs\":[],\"error\":{MiniJson.Esc(err)}}}";
            }

            int count = result.Clubs?.Count ?? 0;
            var sb = new StringBuilder(256 + count * 300);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"source\":{MiniJson.Esc(string.IsNullOrEmpty(result.Source) ? "ram" : result.Source)},");
            sb.Append($"\"nationUid\":{MiniJson.Num(result.NationUid)},");
            sb.Append($"\"gender\":{MiniJson.Esc(NormalizeGenderFilter(result.GenderFilter))},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(result.ElapsedMs)},");
            sb.Append($"\"scannedClubs\":{MiniJson.Num(result.ScannedClubs)},");
            sb.Append($"\"totalMatched\":{MiniJson.Num(result.TotalMatched)},");
            sb.Append($"\"maleCount\":{MiniJson.Num(result.MaleCount)},");
            sb.Append($"\"femaleCount\":{MiniJson.Num(result.FemaleCount)},");
            sb.Append($"\"count\":{MiniJson.Num(count)},");
            sb.Append("\"clubs\":[");
            if (result.Clubs != null)
            {
                for (int i = 0; i < result.Clubs.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var c = result.Clubs[i];
                    sb.Append("{");
                    sb.Append($"\"refKey\":{MiniJson.Esc(c.RefKey ?? "")},");
                    sb.Append($"\"uid\":{MiniJson.Num(c.Uid)},");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(c.DbIndex)},");
                    sb.Append($"\"name\":{MiniJson.Esc(c.Name ?? "")},");
                    sb.Append($"\"shortName\":{MiniJson.Esc(c.ShortName ?? "")},");
                    sb.Append($"\"nationUid\":{MiniJson.Num(c.NationUid)},");
                    sb.Append($"\"isFemale\":{(c.IsFemale ? "true" : "false")},");
                    sb.Append($"\"reputation\":{MiniJson.Num(c.Reputation)},");
                    sb.Append($"\"worldReputation\":{MiniJson.Num(c.WorldReputation)},");
                    AppendNullableInt(sb, "balance", c.Balance); sb.Append(",");
                    AppendNullableInt(sb, "transferBudget", c.TransferBudget); sb.Append(",");
                    AppendNullableInt(sb, "wageBudget", c.WageBudget); sb.Append(",");
                    AppendNullableInt(sb, "trainingFacilities", c.TrainingFacilities); sb.Append(",");
                    AppendNullableInt(sb, "youthFacilities", c.YouthFacilities); sb.Append(",");
                    AppendNullableInt(sb, "juniorCoaching", c.JuniorCoaching); sb.Append(",");
                    AppendNullableInt(sb, "youthRecruitment", c.YouthRecruitment);
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }
    }

    // Strictly READ-ONLY RAM Phase 4 Global Release Clause Scanner (<50ms across full FM27 PERSON table).
    // ZERO RAM writes anywhere in this module!
    internal sealed partial class HybridRamEngine
    {
        private struct Phase4PersonVtableInfo
        {
            public bool ValidPlayer;
            public int SubObjOffset;
        }

        private struct Phase4ClubInfo
        {
            public long ClubUid;
            public int ClubDbIndex;
            public string ClubRefKey;
            public string ClubName;
            public bool IsWomenClub;
        }

        private static Phase4PersonVtableInfo ResolvePlayerVtableFast(
            ILiveRamAccessor mem,
            ResolvedGamePluginLayout layout,
            Dictionary<IntPtr, Phase4PersonVtableInfo> cache,
            IntPtr vtPtr)
        {
            if (cache.TryGetValue(vtPtr, out var cached))
                return cached;

            var info = default(Phase4PersonVtableInfo);
            if (vtPtr != IntPtr.Zero)
            {
                IntPtr colSlot = new IntPtr(vtPtr.ToInt64() - 8L);
                if (mem.IsReadable(colSlot, 8))
                {
                    IntPtr colPtr = mem.ReadPtr(colSlot);
                    if (colPtr != IntPtr.Zero && mem.IsReadable(colPtr, 24))
                    {
                        uint colSig = mem.ReadUInt32(colPtr);
                        int subObjOffset = mem.ReadInt32(new IntPtr(colPtr.ToInt64() + 4));
                        uint typeDescRva = mem.ReadUInt32(new IntPtr(colPtr.ToInt64() + 12));
                        if (colSig == 1U
                            && subObjOffset >= 0
                            && subObjOffset <= 0x2000
                            && (typeDescRva == layout.ActualPlayerTypeDescRva
                                || typeDescRva == layout.PlayerAndNonPlayerTypeDescRva))
                        {
                            info.ValidPlayer = true;
                            info.SubObjOffset = subObjOffset;
                        }
                    }
                }
            }

            cache[vtPtr] = info;
            return info;
        }

        private static bool VerifyObjectRttiCached(
            ILiveRamAccessor mem,
            uint expectedTdRva,
            Dictionary<IntPtr, bool> cache,
            IntPtr objPtr)
        {
            if (expectedTdRva == 0) return true;
            if (objPtr == IntPtr.Zero || !mem.IsReadable(objPtr, 8)) return false;
            IntPtr vtPtr = mem.ReadPtr(objPtr);
            if (vtPtr == IntPtr.Zero) return false;
            if (cache.TryGetValue(vtPtr, out bool ok)) return ok;

            bool matched = false;
            IntPtr colSlot = new IntPtr(vtPtr.ToInt64() - 8L);
            if (mem.IsReadable(colSlot, 8))
            {
                IntPtr colPtr = mem.ReadPtr(colSlot);
                if (colPtr != IntPtr.Zero && mem.IsReadable(colPtr, 24))
                {
                    uint sig = mem.ReadUInt32(colPtr);
                    uint tdRva = mem.ReadUInt32(new IntPtr(colPtr.ToInt64() + 12));
                    matched = sig == 1U && tdRva == expectedTdRva;
                }
            }
            cache[vtPtr] = matched;
            return matched;
        }

        private static bool TryResolveActualPersonDeltaCached(
            ILiveRamAccessor mem,
            long modStart,
            long modEnd,
            Dictionary<IntPtr, int> cache,
            IntPtr vbtablePtr,
            out int delta)
        {
            if (cache.TryGetValue(vbtablePtr, out delta))
                return delta >= 0;

            delta = -1;
            long addr = vbtablePtr.ToInt64();
            if (vbtablePtr != IntPtr.Zero
                && (modEnd <= modStart || (addr >= modStart && addr < modEnd))
                && mem.IsReadable(vbtablePtr, 12))
            {
                int rawDelta = mem.ReadInt32(new IntPtr(addr + 8L));
                if (rawDelta >= 0 && rawDelta <= 0x2000)
                    delta = rawDelta;
            }

            cache[vbtablePtr] = delta;
            return delta >= 0;
        }

        private static bool TryReadNameEntryString(ILiveRamAccessor mem, IntPtr entryPtrSlot, byte[] scratchBuf, out string text)
        {
            text = "";
            if (!mem.IsReadable(entryPtrSlot, 8)) return false;
            IntPtr entryPtr = mem.ReadPtr(entryPtrSlot);
            if (entryPtr == IntPtr.Zero) return false;
            return TryReadSiCoreString(mem, entryPtr, scratchBuf, out text);
        }

        internal static string ReadPersonDisplayNameRam(ILiveRamAccessor mem, IntPtr actualPersonPtr, byte[] scratchBuf, long uid)
        {
            if (mem != null && actualPersonPtr != IntPtr.Zero && mem.IsReadable(actualPersonPtr, 0x40))
            {
                long apAddr = actualPersonPtr.ToInt64();

                // 1. User-assigned nickname (direct sicore::STRING* at ACTUAL_PERSON + 0x18)
                if (TryReadSiCoreString(mem, new IntPtr(apAddr + RamPhase4ClauseOffsets.ActualPersonNicknamePtrOffset), scratchBuf, out string nick))
                    return nick;

                // 2. Common name (NAME_ENTRY* at ACTUAL_PERSON + 0x38 -> +0x00 sicore::STRING*)
                if (TryReadNameEntryString(mem, new IntPtr(apAddr + RamPhase4ClauseOffsets.ActualPersonCommonNameEntryPtrOffset), scratchBuf, out string commonName))
                    return commonName;

                // 3. FirstName (+0x28) + SecondName (+0x30)
                TryReadNameEntryString(mem, new IntPtr(apAddr + RamPhase4ClauseOffsets.ActualPersonFirstNameEntryPtrOffset), scratchBuf, out string first);
                TryReadNameEntryString(mem, new IntPtr(apAddr + RamPhase4ClauseOffsets.ActualPersonSecondNameEntryPtrOffset), scratchBuf, out string second);

                if (!string.IsNullOrEmpty(first) && !string.IsNullOrEmpty(second))
                    return first + " " + second;
                if (!string.IsNullOrEmpty(second))
                    return second;
                if (!string.IsNullOrEmpty(first))
                    return first;
            }

            return uid > 0 ? $"#{uid}" : "";
        }

        private Phase4ClubInfo ReadClubInfoCached(
            ILiveRamAccessor mem,
            IntPtr rawTeamOrClubPtr,
            byte[] scratchBuf,
            Dictionary<IntPtr, Phase4ClubInfo> clubCache,
            Dictionary<IntPtr, bool> clubRttiCache)
        {
            if (rawTeamOrClubPtr == IntPtr.Zero)
                return new Phase4ClubInfo { ClubDbIndex = -1, ClubRefKey = "", ClubName = "" };

            if (clubCache.TryGetValue(rawTeamOrClubPtr, out var cached))
                return cached;

            var info = new Phase4ClubInfo { ClubDbIndex = -1, ClubRefKey = "", ClubName = "" };
            IntPtr clubPtr = IntPtr.Zero;
            uint clubTd = _layout != null ? _layout.ClubTypeDescRva : 0U;

            if (mem.IsReadable(rawTeamOrClubPtr, 0x10))
            {
                if (VerifyObjectRttiCached(mem, clubTd, clubRttiCache, rawTeamOrClubPtr))
                {
                    clubPtr = rawTeamOrClubPtr;
                }
                else if (mem.IsReadable(rawTeamOrClubPtr, RamPhase3Offsets.TeamClubPtrOffset + 8))
                {
                    // Verified in FULL_CONTRACT::slot58 @ 0x1824245A6:
                    // [CONTRACT + 0x10] = db::TEAM*; [TEAM + 0x2F] == 0 (non-national) -> [TEAM + 0x30] = db::CLUB*
                    byte isNational = mem.ReadByte(new IntPtr(rawTeamOrClubPtr.ToInt64() + RamPhase3Offsets.TeamIsNationalFlagOffset));
                    if (isNational == 0)
                    {
                        IntPtr innerClub = mem.ReadPtr(new IntPtr(rawTeamOrClubPtr.ToInt64() + RamPhase3Offsets.TeamClubPtrOffset));
                        if (innerClub != IntPtr.Zero
                            && mem.IsReadable(innerClub, 0x10)
                            && VerifyObjectRttiCached(mem, clubTd, clubRttiCache, innerClub))
                        {
                            clubPtr = innerClub;
                        }
                    }
                }
            }

            if (clubPtr != IntPtr.Zero)
            {
                long clubAddr = clubPtr.ToInt64();
                int cDb = mem.ReadInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                long cUid = mem.ReadUInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                if (cDb >= 0 && cDb <= RefKeyHelper.MaxDbIndex && cUid > 0)
                {
                    info.ClubUid = cUid;
                    info.ClubDbIndex = cDb;
                    info.ClubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, cUid, cDb);

                    // Verified in ExtendedRamModule.cs (CLUB + 0xB9 == 1 -> Women's Football club)
                    IntPtr genderAddr = new IntPtr(clubAddr + RamPhase3Offsets.ClubGenderByteOffset);
                    if (mem.IsReadable(genderAddr, 1))
                        info.IsWomenClub = mem.ReadByte(genderAddr) == 1;

                    if (TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubFullNamePtrOffset), scratchBuf, out string fullName))
                        info.ClubName = fullName;
                    else if (TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubShortNamePtrOffset), scratchBuf, out string shortName))
                        info.ClubName = shortName;
                }
            }

            clubCache[rawTeamOrClubPtr] = info;
            return info;
        }

        public RamReleaseClauseScanResult ScanReleaseClausesInRam(RamReleaseClauseScanQuery query = null)
        {
            var sw = Stopwatch.StartNew();
            var result = new RamReleaseClauseScanResult { Source = "ram" };

            if (!IsReady)
            {
                result.Error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_engine_not_ready");
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            int maxFee = query?.MaxFee.HasValue == true && query.MaxFee.Value > 0 ? query.MaxFee.Value : 0;
            int minFee = query?.MinFee.HasValue == true && query.MinFee.Value > 0 ? query.MinFee.Value : 0;
            int minCa = query?.MinCa.HasValue == true && query.MinCa.Value > 0 ? query.MinCa.Value : 0;
            int minPa = query?.MinPa.HasValue == true && query.MinPa.Value > 0 ? query.MinPa.Value : 0;
            int maxAge = query?.MaxAge.HasValue == true && query.MaxAge.Value > 0 ? query.MaxAge.Value : 0;
            bool newgenOnly = query?.NewgenOnly ?? false;
            int limit = RamPhase4ClauseHelper.ClampLimit(query?.Limit ?? RamPhase4ClauseOffsets.DefaultScanLimit);
            bool hasClauseFilter = RamPhase4ClauseHelper.TryParseClauseTypeFilter(query?.ClauseType, out int filterTypeId);
            DateTime refDate = query?.ReferenceDateUtc ?? DateTime.UtcNow;

            if (hasClauseFilter && filterTypeId < 0)
            {
                sw.Stop();
                result.Ok = true;
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            var layout = _layout;
            long modStart = _moduleBase.ToInt64();
            long modEnd = modStart + (layout != null ? (long)layout.SizeOfImage : 0L);
            IntPtr expectedPdVt = new IntPtr(modStart + layout.PlayingDataVtableRva);
            uint fullContractTd = layout.FullContractTypeDescRva;

            var personVtCache = new Dictionary<IntPtr, Phase4PersonVtableInfo>(32);
            var vbtableDeltaCache = new Dictionary<IntPtr, int>(16);
            var contractRttiCache = new Dictionary<IntPtr, bool>(16);
            var clubRttiCache = new Dictionary<IntPtr, bool>(16);
            var clubInfoCache = new Dictionary<IntPtr, Phase4ClubInfo>(2048);
            byte[] strBuf = new byte[256];

            // Small per-player map to deduplicate identical clauseTypeIds on the same contract (keep lowest positive fee)
            var bestPerClauseType = new Dictionary<byte, (int fee, byte flags)>(4);

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!TryGetPersonVector(out IntPtr beginPtr, out int count, out string vecErr))
                {
                    result.Error = vecErr;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    return result;
                }

                var mem = new RamReadRegionCache(_mem);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 2_000_000 && mem.IsReadable(beginPtr, count * 8);
                var allMatches = new List<RamReleaseClauseHit>(Math.Min(limit * 2, 1024));

                for (int i = 0; i < count; i++)
                {
                    IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                    if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                        continue;

                    IntPtr personPtr = mem.ReadPtr(slotAddr);
                    if (personPtr == IntPtr.Zero || !mem.IsReadable(personPtr, 0x80))
                        continue;

                    long personAddr = personPtr.ToInt64();
                    IntPtr vtPtr = mem.ReadPtr(personPtr);
                    var vtInfo = ResolvePlayerVtableFast(mem, layout, personVtCache, vtPtr);
                    if (!vtInfo.ValidPlayer) continue;

                    int liveDbIdx = mem.ReadInt32(new IntPtr(personAddr + 0x08));
                    if (liveDbIdx != i) continue;
                    int liveUid = mem.ReadInt32(new IntPtr(personAddr + 0x0C));
                    if (liveUid <= 0) continue;

                    bool isNewgen = (mem.ReadByte(new IntPtr(personAddr + ExtendedRamFieldRegistry.PersonFlagsOffset))
                        & ExtendedRamFieldRegistry.PersonNewgenBitMask) != 0;
                    if (newgenOnly && !isNewgen) continue;

                    long fullObjAddr = personAddr - vtInfo.SubObjOffset;
                    IntPtr fullObjPtr = new IntPtr(fullObjAddr);
                    if (!mem.IsReadable(fullObjPtr, 0x280))
                        continue;

                    IntPtr livePdVt = mem.ReadPtr(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerPlayingDataVtableOffset));
                    if (livePdVt != expectedPdVt) continue;

                    int ca = mem.ReadInt16(new IntPtr(fullObjAddr + 0x264));
                    int rawPa = mem.ReadInt16(new IntPtr(fullObjAddr + 0x266));
                    int pa = (int)ScoutFilterHelper.EffectivePotential(rawPa);

                    if (minCa > 0 && ca < minCa) continue;
                    if (minPa > 0 && pa < minPa) continue;

                    // Resolve ACTUAL_PERSON subobject via cached MSVC vbtable (+0x08 on ACTUAL_PLAYER)
                    IntPtr vbptrSlot = new IntPtr(fullObjAddr + 0x08L);
                    IntPtr vbtablePtr = mem.ReadPtr(vbptrSlot);
                    if (!TryResolveActualPersonDeltaCached(mem, modStart, modEnd, vbtableDeltaCache, vbtablePtr, out int apDelta))
                        continue;

                    long apAddr = vbptrSlot.ToInt64() + apDelta;
                    IntPtr apPtr = new IntPtr(apAddr);
                    if (!mem.IsReadable(apPtr, ExtendedRamFieldRegistry.ActualPersonU21GoalsOffset + 2))
                        continue;

                    // Check MainContract (+0x80 on ACTUAL_PERSON) -> FULL_CONTRACT -> +0x68..+0x70
                    IntPtr contractPtr = mem.ReadPtr(new IntPtr(apAddr + RamPhase3Offsets.ActualPersonMainContractPtrOffset));
                    if (contractPtr == IntPtr.Zero || !mem.IsReadable(contractPtr, RamPhase3Offsets.FullContractMinReadableBytes))
                        continue;

                    if (fullContractTd != 0 && !VerifyObjectRttiCached(mem, fullContractTd, contractRttiCache, contractPtr))
                        continue;

                    long cAddr = contractPtr.ToInt64();
                    IntPtr entriesBegin = mem.ReadPtr(new IntPtr(cAddr + RamPhase4ClauseOffsets.FullContractEntriesBeginOffset));
                    IntPtr entriesEnd = mem.ReadPtr(new IntPtr(cAddr + RamPhase4ClauseOffsets.FullContractEntriesEndOffset));
                    long span = entriesEnd.ToInt64() - entriesBegin.ToInt64();
                    if (entriesBegin == IntPtr.Zero
                        || span < RamPhase4ClauseOffsets.ClauseEntryStride
                        || (span % RamPhase4ClauseOffsets.ClauseEntryStride) != 0
                        || span > RamPhase4ClauseOffsets.MaxEntriesPerContract * RamPhase4ClauseOffsets.ClauseEntryStride)
                    {
                        continue;
                    }

                    int entryCount = (int)(span / RamPhase4ClauseOffsets.ClauseEntryStride);
                    if (!mem.IsReadable(entriesBegin, (int)span))
                        continue;

                    // Scan 8-byte entries for active release clauses (Value > 0) passing fee/type filters
                    bestPerClauseType.Clear();
                    long elemBase = entriesBegin.ToInt64();
                    for (int ei = 0; ei < entryCount; ei++)
                    {
                        long elemAddr = elemBase + (long)ei * RamPhase4ClauseOffsets.ClauseEntryStride;
                        byte typeId = mem.ReadByte(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseTypeOffset));
                        if (!RamPhase4ClauseHelper.IsReleaseClauseType(typeId))
                            continue;
                        if (hasClauseFilter && typeId != filterTypeId)
                            continue;

                        int fee = mem.ReadInt32(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseValueOffset));
                        if (fee <= 0) continue;
                        if (maxFee > 0 && fee > maxFee) continue;
                        if (minFee > 0 && fee < minFee) continue;

                        byte flags = mem.ReadByte(new IntPtr(elemAddr + RamPhase4ClauseOffsets.ClauseFlagsOffset));
                        if (!bestPerClauseType.TryGetValue(typeId, out var prev) || fee < prev.fee)
                            bestPerClauseType[typeId] = (fee, flags);
                    }

                    if (bestPerClauseType.Count == 0)
                        continue;

                    // Verify DOB & apply maxAge filter before reading strings/club
                    int dobDay = unchecked((ushort)mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonDobDayOffset))) & 0x1FF;
                    int dobYear = unchecked((ushort)mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonDobYearOffset)));
                    if (dobYear < 1900 || dobYear > 2150)
                        continue;

                    int age = RamPhase4ClauseHelper.ComputeAgeFromGameDob(dobYear, dobDay, refDate);
                    if (maxAge > 0 && (age <= 0 || age > maxAge))
                        continue;

                    int weeklyWage = mem.ReadInt32(new IntPtr(cAddr + RamPhase3Offsets.ContractWeeklyWageOffset));
                    if (weeklyWage < 0 || weeklyWage > 50_000_000)
                        weeklyWage = 0;

                    int expiryDay = unchecked((ushort)mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractExpiryDayOffset))) & 0x1FF;
                    int expiryYear = unchecked((ushort)mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractExpiryYearOffset)));
                    string expiryIso = RamPhase3Helper.FormatGameDateIso(expiryYear, expiryDay);
                    string dobIso = RamPhase3Helper.FormatGameDateIso(dobYear, dobDay);

                    IntPtr clubPtr = mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.ContractClubPtrOffset));
                    var clubInfo = ReadClubInfoCached(mem, clubPtr, strBuf, clubInfoCache, clubRttiCache);

                    string playerName = ReadPersonDisplayNameRam(mem, apPtr, strBuf, liveUid);
                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, liveUid, i);

                    int professionalism = mem.ReadByte(new IntPtr(personAddr + 0x74));
                    int ambition = mem.ReadByte(new IntPtr(personAddr + 0x71));

                    bool isScaled = unchecked((sbyte)mem.ReadByte(new IntPtr(fullObjAddr + RamFieldRegistry.ActualPlayerScaleFlagOffset))) < 0;
                    long attrBase = fullObjAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset;
                    int consistency = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, mem.ReadByte(new IntPtr(attrBase + 59)), isScaled);
                    int importantMatches = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, mem.ReadByte(new IntPtr(attrBase + 62)), isScaled);
                    int injuryProneness = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, mem.ReadByte(new IntPtr(attrBase + 63)), isScaled);
                    int headroom = Math.Max(0, pa - ca);

                    foreach (var kv in bestPerClauseType)
                    {
                        var decoded = RamPhase4ClauseHelper.DecodeEntry(kv.Value.fee, -1, kv.Key, kv.Value.flags);
                        allMatches.Add(new RamReleaseClauseHit
                        {
                            RefKey = refKey,
                            Uid = liveUid,
                            DbIndex = i,
                            Name = playerName,
                            Age = age,
                            DobIso = dobIso,
                            Ca = ca,
                            Pa = pa,
                            Headroom = headroom,
                            ClubUid = clubInfo.ClubUid,
                            ClubDbIndex = clubInfo.ClubDbIndex,
                            ClubRefKey = clubInfo.ClubRefKey,
                            ClubName = clubInfo.ClubName,
                            WeeklyWage = weeklyWage,
                            ExpiryDateIso = expiryIso,
                            IsNewgen = isNewgen,
                            IsFemale = clubInfo.IsWomenClub,
                            ClauseTypeId = decoded.TypeId,
                            ClauseCode = decoded.Code,
                            ClauseLabel = decoded.Label,
                            ReleaseFee = decoded.Value,
                            Flags = decoded.Flags,
                            Professionalism = professionalism,
                            Ambition = ambition,
                            Consistency = consistency,
                            ImportantMatches = importantMatches,
                            InjuryProneness = injuryProneness
                        });
                    }
                }

                if (TryGetPersonVector(out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    int matchedTotal = allMatches.Count;
                    allMatches.Sort(RamPhase4ClauseHelper.CompareReleaseClauseHits);
                    if (allMatches.Count > limit)
                        allMatches.RemoveRange(limit, allMatches.Count - limit);

                    sw.Stop();
                    result.Ok = true;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    result.ScannedPersons = count;
                    result.MatchedTotal = matchedTotal;
                    result.Items = allMatches;
                    return result;
                }
            }

            sw.Stop();
            result.Ok = false;
            result.Error = "person_vec_reallocated_mid_scan";
            result.ElapsedMs = sw.ElapsedMilliseconds;
            return result;
        }

        // Strictly READ-ONLY <5ms scan of db::DATABASE_TABLE<db::CLUB> filtered by [CLUB + 0xD8] -> db::NATION* -> [NATION + 0x0C] == nationUid.
        // Hydrates full name, gender (+0xB9), reputation, finances (+0x150), and facilities (+0x100) in a single RAM pass!
        public RamNationClubsResult ScanNationClubsInRam(long nationUid, string genderFilter = "all", int limit = RamPhase4ClauseOffsets.DefaultNationClubsLimit)
        {
            var sw = Stopwatch.StartNew();
            string normGender = RamPhase4ClauseHelper.NormalizeGenderFilter(genderFilter);
            int cap = RamPhase4ClauseHelper.ClampNationClubsLimit(limit);
            var result = new RamNationClubsResult
            {
                Source = "ram",
                NationUid = nationUid,
                GenderFilter = normGender
            };

            if (nationUid <= 0)
            {
                result.Error = "invalid_nation_uid";
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            if (!IsReady)
            {
                result.Error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_engine_not_ready");
                result.ElapsedMs = sw.ElapsedMilliseconds;
                return result;
            }

            uint clubTd = _layout != null ? _layout.ClubTypeDescRva : 0U;
            uint nationTd = _layout != null ? _layout.NationTypeDescRva : 0U;
            uint finTd = _layout != null ? _layout.ClubFinanceTypeDescRva : 0U;

            var clubRttiCache = new Dictionary<IntPtr, bool>(16);
            var nationRttiCache = new Dictionary<IntPtr, bool>(16);
            var finRttiCache = new Dictionary<IntPtr, bool>(16);
            byte[] strBuf = new byte[256];

            for (int attempt = 0; attempt < 2; attempt++)
            {
                if (!TryGetEntityVector(ExtendedRamEntityKind.Club, out IntPtr beginPtr, out int count, out string vecErr))
                {
                    result.Error = vecErr;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    return result;
                }

                var mem = new RamReadRegionCache(_mem);
                long beginAddr = beginPtr.ToInt64();
                bool wholeVecReadable = count > 0 && count <= 500_000 && mem.IsReadable(beginPtr, count * 8);

                var matched = new List<RamNationClubItem>(Math.Min(cap * 2, 256));
                int maleCount = 0;
                int femaleCount = 0;

                for (int i = 0; i < count; i++)
                {
                    IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                    if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                        continue;

                    IntPtr clubPtr = mem.ReadPtr(slotAddr);
                    if (clubPtr == IntPtr.Zero || !mem.IsReadable(clubPtr, RamPhase4ClauseOffsets.ClubNationPtrOffset + 8))
                        continue;

                    long clubAddr = clubPtr.ToInt64();

                    // Fast reject: read [CLUB + 0xD8] -> db::NATION* -> [NATION + 0x0C] == nationUid
                    IntPtr nationPtr = mem.ReadPtr(new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubNationPtrOffset));
                    if (nationPtr == IntPtr.Zero || !mem.IsReadable(nationPtr, 0x10))
                        continue;

                    long cNationUid = mem.ReadUInt32(new IntPtr(nationPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                    if (cNationUid != nationUid)
                        continue;

                    if (nationTd != 0 && !VerifyObjectRttiCached(mem, nationTd, nationRttiCache, nationPtr))
                        continue;
                    if (clubTd != 0 && !VerifyObjectRttiCached(mem, clubTd, clubRttiCache, clubPtr))
                        continue;

                    int liveDbIdx = mem.ReadInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                    if (liveDbIdx != i || liveDbIdx < 0 || liveDbIdx > RefKeyHelper.MaxDbIndex)
                        continue;

                    long liveUid = mem.ReadUInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                    if (liveUid <= 0)
                        continue;

                    bool isFemale = mem.ReadByte(new IntPtr(clubAddr + RamPhase3Offsets.ClubGenderByteOffset)) == 1;
                    if (isFemale) femaleCount++;
                    else maleCount++;

                    if (normGender == "male" && isFemale) continue;
                    if (normGender == "female" && !isFemale) continue;

                    TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubFullNamePtrOffset), strBuf, out string fullName);
                    TryReadSiCoreString(mem, new IntPtr(clubAddr + RamPhase4ClauseOffsets.ClubShortNamePtrOffset), strBuf, out string shortName);
                    string displayName = !string.IsNullOrWhiteSpace(fullName)
                        ? fullName
                        : (!string.IsNullOrWhiteSpace(shortName) ? shortName : $"Club #{liveUid}");
                    string displayShort = !string.IsNullOrWhiteSpace(shortName) ? shortName : displayName;

                    int worldRep = 0;
                    IntPtr worldRepAddr = new IntPtr(clubAddr + RamPhase3Offsets.ClubWorldReputationOffset);
                    if (mem.IsReadable(worldRepAddr, 2))
                    {
                        int rawWRep = mem.ReadInt16(worldRepAddr);
                        if (rawWRep > 0 && rawWRep <= 10000) worldRep = rawWRep;
                    }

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
                                    if (rawTRep > 0 && rawTRep <= 10000) mainTeamRep = rawTRep;
                                }
                            }
                        }
                    }

                    int effectiveRep = mainTeamRep > 0 ? mainTeamRep : worldRep;

                    int? balance = null;
                    int? transferBudget = null;
                    int? wageBudget = null;
                    IntPtr finSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.ClubFinancePtrOffset);
                    if (mem.IsReadable(finSlot, 8))
                    {
                        IntPtr finPtr = mem.ReadPtr(finSlot);
                        if (finPtr != IntPtr.Zero
                            && mem.IsReadable(finPtr, RamPhase3Offsets.ClubFinanceMinReadableBytes)
                            && (finTd == 0 || VerifyObjectRttiCached(mem, finTd, finRttiCache, finPtr)))
                        {
                            long finAddr = finPtr.ToInt64();
                            balance = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubBalanceOffset));
                            transferBudget = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubTransferBudgetOffset));
                            wageBudget = mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubWageBudgetOffset));
                        }
                    }

                    int? trainingFac = null;
                    int? youthFac = null;
                    int? juniorCoaching = null;
                    int? youthRecruitment = null;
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
                                if (jc > 0) juniorCoaching = jc;
                                if (yr > 0) youthRecruitment = yr;
                            }
                        }
                    }

                    matched.Add(new RamNationClubItem
                    {
                        RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, liveUid, liveDbIdx),
                        Uid = liveUid,
                        DbIndex = liveDbIdx,
                        Name = displayName,
                        ShortName = displayShort,
                        NationUid = nationUid,
                        IsFemale = isFemale,
                        Reputation = effectiveRep,
                        WorldReputation = worldRep,
                        Balance = balance,
                        TransferBudget = transferBudget,
                        WageBudget = wageBudget,
                        TrainingFacilities = trainingFac,
                        YouthFacilities = youthFac,
                        JuniorCoaching = juniorCoaching,
                        YouthRecruitment = youthRecruitment
                    });
                }

                if (TryGetEntityVector(ExtendedRamEntityKind.Club, out IntPtr postBegin, out int postCount, out _)
                    && postBegin == beginPtr
                    && postCount >= count)
                {
                    int totalMatched = matched.Count;
                    matched.Sort(RamPhase4ClauseHelper.CompareNationClubs);
                    if (matched.Count > cap)
                        matched.RemoveRange(cap, matched.Count - cap);

                    sw.Stop();
                    result.Ok = true;
                    result.ElapsedMs = sw.ElapsedMilliseconds;
                    result.ScannedClubs = count;
                    result.TotalMatched = totalMatched;
                    result.MaleCount = maleCount;
                    result.FemaleCount = femaleCount;
                    result.Clubs = matched;
                    return result;
                }
            }

            sw.Stop();
            result.Ok = false;
            result.Error = "club_vec_reallocated_mid_scan";
            result.ElapsedMs = sw.ElapsedMilliseconds;
            return result;
        }
    }
}
