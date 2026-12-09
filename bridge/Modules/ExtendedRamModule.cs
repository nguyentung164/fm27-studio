using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Interop;

namespace FM27StudioBridge
{
    internal enum ExtendedRamEntityKind
    {
        Unknown = 0,
        Club = 1,
        Nation = 2,
        Stadium = 3,
        Competition = 4,
        PersonExt = 5
    }

    internal enum ExtendedRamFieldTarget
    {
        EntityDirect = 0,
        ClubFinancePtr = 1,
        MainTeamPtr = 2,
        ActualPersonSubObj = 3,
        ClubExtraPtr = 4,
        NationContainerPtr = 5,
        NationContainerMainTeamPtr = 6,
        NationWomenContainerPtr = 7,
        NationWomenContainerMainTeamPtr = 8,
        NationMenAttendancePtr = 9,
        NationWomenAttendancePtr = 10,
        ClubAttendancePtr = 11
    }

    internal enum ExtendedRamValueType
    {
        SByte = 0,
        Byte = 1,
        Int16 = 2,
        UInt16 = 3,
        Int32 = 4,
        BoolByte = 5,
        BoolBit = 6,
        Float32 = 7
    }

    internal sealed class ExtendedRamFieldSpec
    {
        public readonly ExtendedRamEntityKind EntityKind;
        public readonly string Key;
        public readonly ExtendedRamFieldTarget Target;
        public readonly int Offset;
        public readonly ExtendedRamValueType ValueType;
        public readonly int MinValue;
        public readonly int MaxValue;
        public readonly byte BitMask;
        public readonly bool ReadOnly;

        public ExtendedRamFieldSpec(
            ExtendedRamEntityKind entityKind,
            string key,
            ExtendedRamFieldTarget target,
            int offset,
            ExtendedRamValueType valueType,
            int minValue,
            int maxValue,
            byte bitMask = 0,
            bool readOnly = false)
        {
            EntityKind = entityKind;
            Key = key;
            Target = target;
            Offset = offset;
            ValueType = valueType;
            MinValue = minValue;
            MaxValue = maxValue;
            BitMask = bitMask;
            ReadOnly = readOnly;
        }

        public int ByteWidth
        {
            get
            {
                switch (ValueType)
                {
                    case ExtendedRamValueType.Int32:
                    case ExtendedRamValueType.Float32: return 4;
                    case ExtendedRamValueType.Int16:
                    case ExtendedRamValueType.UInt16: return 2;
                    default: return 1;
                }
            }
        }
    }

    internal static class Float32CodecHelper
    {
        public static float Int32BitsToFloat(int bits)
        {
            byte[] buf = BitConverter.GetBytes(bits);
            return BitConverter.ToSingle(buf, 0);
        }

        public static int FloatToInt32Bits(float value)
        {
            byte[] buf = BitConverter.GetBytes(value);
            return BitConverter.ToInt32(buf, 0);
        }

        public static bool TryParseStrictFloat(string raw, out float value)
        {
            value = 0f;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string s = raw.Trim().Replace(",", "");
            if (!float.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out float parsed))
                return false;
            if (float.IsNaN(parsed) || float.IsInfinity(parsed))
                return false;
            value = parsed;
            return true;
        }

        public static float ClampFloat(ExtendedRamFieldSpec spec, float requested)
        {
            if (spec == null) return requested;
            if (requested < spec.MinValue) return spec.MinValue;
            if (requested > spec.MaxValue) return spec.MaxValue;
            return requested;
        }

        public static bool IsLiveFloatPreValueSaneForWrite(ExtendedRamFieldSpec spec, float livePre)
        {
            if (spec == null || float.IsNaN(livePre) || float.IsInfinity(livePre)) return false;
            float slack = spec.MaxValue <= 5000 ? 250f : 5000f;
            return livePre >= (spec.MinValue - 10f) && livePre <= (spec.MaxValue + slack);
        }

        public static string FormatFloat(float value)
        {
            if (float.IsNaN(value) || float.IsInfinity(value)) return "0";
            return value.ToString("0.##", CultureInfo.InvariantCulture);
        }
    }

    internal static class StadiumStandHelper
    {
        public const int SideListSizeBytes = 0x44;
        public const int SideListPopulatedFlagOffset = 0x40;
        public const int StandStrideBytes = 8;
        public const int StandCount = 8;

        public const byte FlagExists = 0x01;
        public const byte FlagSeats = 0x02;
        public const byte FlagNotInUse = 0x04; // INVERTED: 0 = in use, 1 = not in use
        public const byte FlagTunnel = 0x08;
        public const byte FlagRoof = 0x10;
        public const byte FlagRoofSupports = 0x20;
        public const byte FlagTempClosed = 0x40;
        public const byte FlagRenovating = 0x80;

        // Verified STADIUM_SIDE_LIST perimeter ring order: even indices = cardinal, odd = corners
        private static readonly string[] StandIds = new[]
        {
            "north", "ne", "east", "se", "south", "sw", "west", "nw"
        };

        private static readonly string[] StandLabels = new[]
        {
            "Khán đài Bắc (North)",
            "Góc Đông Bắc (NE)",
            "Khán đài Đông (East)",
            "Góc Đông Nam (SE)",
            "Khán đài Nam (South)",
            "Góc Tây Nam (SW)",
            "Khán đài Tây (West)",
            "Góc Tây Bắc (NW)"
        };

        public static string GetStandId(int index)
        {
            return (index >= 0 && index < StandIds.Length) ? StandIds[index] : "north";
        }

        public static string GetStandLabel(int index)
        {
            return (index >= 0 && index < StandLabels.Length) ? StandLabels[index] : $"Stand {index}";
        }

        public static bool TryResolveStandIndex(string idOrIndex, out int index)
        {
            index = -1;
            if (string.IsNullOrWhiteSpace(idOrIndex)) return false;
            string s = idOrIndex.Trim().ToLowerInvariant();
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int num) && num >= 0 && num < StandCount)
            {
                index = num;
                return true;
            }
            for (int i = 0; i < StandIds.Length; i++)
            {
                if (StandIds[i] == s)
                {
                    index = i;
                    return true;
                }
            }
            return false;
        }

        public static bool IsStandPreValueSane(int liveCapacity, sbyte liveCondition)
        {
            return liveCapacity >= 0 && liveCapacity <= 250_000 && liveCondition >= -1 && liveCondition <= 25;
        }

        public static byte ApplyStandFlagPatch(byte existingFlags, bool? hasRoof, bool? isSeated, bool? hasTunnel, int? newCapacity)
        {
            byte next = existingFlags;
            if (hasRoof.HasValue)
                next = hasRoof.Value ? (byte)(next | FlagRoof) : (byte)(next & ~FlagRoof);
            if (isSeated.HasValue)
                next = isSeated.Value ? (byte)(next | FlagSeats) : (byte)(next & ~FlagSeats);
            if (hasTunnel.HasValue)
                next = hasTunnel.Value ? (byte)(next | FlagTunnel) : (byte)(next & ~FlagTunnel);
            if (newCapacity.HasValue && newCapacity.Value > 0)
            {
                next = (byte)((next | FlagExists) & ~FlagNotInUse);
            }
            return next;
        }
    }

    internal static class ClubTeamRamHelper
    {
        public static bool IsPersonNewgenFlags(byte personFlagsByte)
        {
            return (personFlagsByte & ExtendedRamFieldRegistry.PersonNewgenBitMask) != 0;
        }

        public static bool TryValidateClubTeamAction(string raw, out string action)
        {
            action = (raw ?? "").Trim().ToLowerInvariant();
            switch (action)
            {
                case "inspire_all":
                case "heal_all":
                case "unban_all":
                case "destroy_all":
                case "max_tactics":
                case "max_cohesion":
                    return true;
                default:
                    action = "";
                    return false;
            }
        }

        public static string TeamTypeToCategory(byte teamType, bool isWomenClub)
        {
            if (isWomenClub) return "women";
            switch (teamType)
            {
                case 0: return "senior";
                case 1:
                case 2:
                case 14: return "reserves";
                case 3:
                case 8:
                case 10:
                case 11: return "u21";
                case 4:
                case 5:
                case 6:
                case 7:
                case 9:
                case 12:
                case 13: return "u19";
                default: return teamType == 0 ? "senior" : "other";
            }
        }

        public static string RefineCategoryFromTeamName(string currentCategory, string teamName, bool isWomenClub)
        {
            if (isWomenClub) return "women";
            if (string.IsNullOrWhiteSpace(teamName)) return currentCategory ?? "other";
            string s = teamName.Trim().ToLowerInvariant();
            if (s.Contains("u23") || s.Contains("u21") || s.Contains("u-21") || s.Contains("under 21") || s.Contains("under 23"))
                return "u21";
            if (s.Contains("u19") || s.Contains("u18") || s.Contains("u17") || s.Contains("u20") || s.Contains("under 19") || s.Contains("under 18") || s.Contains("youth") || s.Contains("trẻ"))
                return "u19";
            if (s.Contains("reserve") || s.Contains("dự bị") || s.EndsWith(" b") || s.EndsWith(" ii"))
                return "reserves";
            return currentCategory ?? "other";
        }

        public static bool TryComputeVirtualBaseTarget(long rawPtr, int vDelta, out long targetPtr)
        {
            targetPtr = 0L;
            // MSVC x64 virtual base layout for db::ACTUAL_PLAYER / db::ACTUAL_PLAYER_AND_NON_PLAYER:
            //   pdisp = 8, vdisp = 4, mdisp = 0 => db::PERSON* = rawPtr + 8 + *(int*)(vbtable + 4)
            if (rawPtr <= 0 || vDelta < 0x10 || vDelta > 0x2000) return false;
            targetPtr = rawPtr + 8L + vDelta;
            return true;
        }

        public static string TeamTypeToFallbackLabel(byte teamType, int idx, bool isWomenClub)
        {
            string suffix;
            switch (teamType)
            {
                case 0: suffix = isWomenClub ? "Đội Nữ 1 (Women)" : "Đội 1 (First Team)"; break;
                case 1: suffix = "Đội Dự bị (Reserves)"; break;
                case 2: suffix = "Đội B / II"; break;
                case 3: suffix = "U23 / U21"; break;
                case 4: suffix = "U19"; break;
                case 5: suffix = "U18"; break;
                case 6: suffix = "U20"; break;
                case 7: suffix = "U17"; break;
                case 8: suffix = "U21"; break;
                case 9: suffix = "Đội trẻ (Youth)"; break;
                default: suffix = idx == 0 ? (isWomenClub ? "Đội Nữ" : "Đội 1") : $"Đội #{idx + 1} (T{teamType})"; break;
            }
            return isWomenClub && teamType != 0 ? $"Nữ {suffix}" : suffix;
        }

        private static readonly string[] PosLabels = new[]
        {
            "GK", "SW", "DL", "DC", "DR", "DM", "ML", "MC", "MR", "AML", "AMC", "AMR", "ST", "WBL", "WBR"
        };

        public static string FormatNaturalPositions(byte[] posRatings15)
        {
            if (posRatings15 == null || posRatings15.Length < 15) return "";
            var naturals = new List<string>(3);
            int bestIdx = -1;
            int bestVal = 0;
            for (int i = 0; i < 15; i++)
            {
                byte v = posRatings15[i];
                if (v >= 18) naturals.Add(PosLabels[i]);
                if (v > bestVal) { bestVal = v; bestIdx = i; }
            }
            if (naturals.Count == 0)
            {
                for (int i = 0; i < 15; i++)
                {
                    if (posRatings15[i] >= 15) naturals.Add(PosLabels[i]);
                }
            }
            if (naturals.Count == 0 && bestIdx >= 0 && bestVal >= 10)
                naturals.Add(PosLabels[bestIdx]);
            if (naturals.Count > 3)
                naturals.RemoveRange(3, naturals.Count - 3);
            return string.Join("/", naturals);
        }
    }

    internal sealed class StadiumStandUpdate
    {
        public int Index = -1;
        public int? Capacity;
        public bool? HasRoof;
        public bool? IsSeated;
        public bool? HasTunnel;
    }

    internal sealed class RamStadiumStandInfo
    {
        public int Index;
        public string Id = "";
        public string Label = "";
        public int Capacity;
        public int Age;
        public int Condition;
        public bool Exists;
        public bool IsSeated;
        public bool InUse;
        public bool HasTunnel;
        public bool HasRoof;
        public byte RawFlags;
        public bool Editable;
    }

    internal sealed class RamStadiumDetailResult
    {
        public bool Ok;
        public long Uid;
        public int DbIndex = -1;
        public string Name = "";
        public int Capacity;
        public int SeatingCapacity;
        public int UsedCapacity;
        public int ExpansionCapacity;
        public bool Covered;
        public bool UndersoilHeating;
        public bool RetractableRoof;
        public int PitchLengthDm;
        public int PitchWidthDm;
        public int IntlLengthDm;
        public int IntlWidthDm;
        public int MinLengthDm;
        public int MinWidthDm;
        public int MaxLengthDm;
        public int MaxWidthDm;
        public int PitchCondition;
        public int Decay;
        public bool HasStandsData;
        public List<RamStadiumStandInfo> Stands = new List<RamStadiumStandInfo>();
        public string Error = "";
    }

    internal sealed class RamClubTeamPlayerRaw
    {
        public int DbIndex;
        public long Uid;
        public string RefKey = "";
        public int Ca;
        public int Pa;
        public int Age;
        public string Position = "";
        public int Morale;
        public int Sharpness;
        public int Condition;
        public int Fatigue;
        public bool IsGoalkeeper;
        public bool IsNewgen;
        public bool IsCaptain;
        public bool IsViceCaptain;
        public int? FamiliarityPct;
    }

    internal sealed class RamClubTeamRaw
    {
        public string Id = "";
        public int Index;
        public int TeamDbIndex;
        public long TeamUid;
        public byte TeamType;
        public bool IsWomenClub;
        public string Category = "senior";
        public string FallbackName = "";
        public int Reputation;
        public int? FamiliarityPct;
        public List<RamClubTeamPlayerRaw> Players = new List<RamClubTeamPlayerRaw>();
    }

    internal sealed class RamClubTeamsRawResult
    {
        public bool Ok;
        public long ClubUid;
        public int ClubDbIndex = -1;
        public long WomenClubUid;
        public int WomenClubDbIndex = -1;
        public List<RamClubTeamRaw> Teams = new List<RamClubTeamRaw>();
        public string Error = "";
    }

    internal sealed class ExtendedRamBatchRequestItem
    {
        public string Key = "";
        public long Uid;
        public int DbIndex = -1;
        public string Field = "";
        public string Value = "";
        public string Mode = "set"; // "read" | "set" | "add" | "enforce_min" | "enforce_max"
    }

    internal sealed class ExtendedRamBatchItemResult
    {
        public string Key = "";
        public long Uid;
        public int DbIndex = -1;
        public string Field = "";
        public string Mode = "";
        public bool Ok;
        public bool Written;
        public bool Skipped;
        public bool FallbackNeeded;
        public string PreviousValue = "";
        public string Value = "";
        public string Error = "";
    }

    internal sealed class ExtendedRamBatchSummary
    {
        public bool Ok;
        public string EntityKind = "";
        public int ReadCount;
        public int Applied;
        public int Skipped;
        public int FallbackNeeded;
        public int Total;
        public long ElapsedMs;
        public string Error = "";
        public List<ExtendedRamBatchItemResult> Results = new List<ExtendedRamBatchItemResult>();
    }

    internal static class ExtendedRamFieldRegistry
    {
        // Verified pointer offsets from game_plugin.dll disassembly (FM27):
        // - DATABASE_RECORD header: +0x08 int32 DbIndex, +0x0C int32 UniqueId
        // - CLUB: +0x18..+0x20 std::vector<TEAM*> (mainTeamPtr + 0xA8 = int16 Reputation)
        //         +0x100 CLUB_EXTRA* (non-virtual sub-struct holding facilities +0x120..+0x12D; CLUB_LOG_1 caller @0x01173F7D)
        //         +0x150 CLUB_FINANCE* (RTTI .?AVCLUB_FINANCE@db@@)
        // - NATION: +0x108 NATIONAL_TEAM_CONTAINER* (RTTI .?AVNATIONAL_TEAM_CONTAINER@db@@; NATION::SetProperty @0x0120E9D9)
        //           ntc + 0x18..+0x20 std::vector<TEAM*> (mainTeamPtr + 0xA8 = int16 Reputation)
        //           ntc + 0x86C..+0x88A (youth_rating, game_importance, fifa_full_member, fa_financial_power, state_of_development)
        // - STADIUM / COMP: +0x40 sicore::STRING* (ptr-4 = refCount, ptr+0 = int32 byteLen, ptr+4 = UTF-8 bytes)
        public const int RecordDbIndexOffset = 0x08;
        public const int RecordUniqueIdOffset = 0x0C;
        public const int PersonFlagsOffset = 0x18;
        public const byte PersonNewgenBitMask = 0x08;
        public const int EntityTeamsVecBeginOffset = 0x18;
        public const int EntityTeamsVecEndOffset = 0x20;
        public const int StadiumSideListPtrOffset = 0x20;
        public const int TeamTypeOffset = 0x28;
        public const int TeamPlayersVecBeginOffset = 0x38;
        public const int TeamPlayersVecEndOffset = 0x40;
        public const int EntityNameStringPtrOffset = 0x40;
        public const int TeamCaptainPtrOffset = 0x88;
        public const int TeamViceCaptainPtrOffset = 0x90;
        public const int TeamReputationOffset = 0xA8;
        public const int TeamContainerAttendancePtrOffset = 0xB0;
        public const int ClubExtraPtrOffset = 0x100;
        public const int NationTeamContainerPtrOffset = 0x108;
        public const int NationWomenTeamContainerPtrOffset = 0x110;
        public const int ClubAffiliatesVecBeginOffset = 0x118;
        public const int ClubAffiliatesVecEndOffset = 0x120;
        public const int ClubFinancePtrOffset = 0x150;

        // Verified ACTUAL_PERSON subobject field offsets (resolved via vbptr + vbtable[2]):
        // - +0x60: uint16 DayOfYear (0..365), +0x62: uint16 Year (1900..2150)
        // - +0x10C: uint16 IntlCaps, +0x10E: uint16 IntlGoals, +0x110: byte U21Caps, +0x111: byte U21Goals
        public const int ActualPersonDobDayOffset = 0x60;
        public const int ActualPersonDobYearOffset = 0x62;
        public const int ActualPersonIntlCapsOffset = 0x10C;
        public const int ActualPersonIntlGoalsOffset = 0x10E;
        public const int ActualPersonU21CapsOffset = 0x110;
        public const int ActualPersonU21GoalsOffset = 0x111;

        private static readonly Dictionary<ExtendedRamEntityKind, Dictionary<string, ExtendedRamFieldSpec>> _specs;
        private static readonly Dictionary<ExtendedRamEntityKind, List<ExtendedRamFieldSpec>> _canonicalLists;

        static ExtendedRamFieldRegistry()
        {
            _specs = new Dictionary<ExtendedRamEntityKind, Dictionary<string, ExtendedRamFieldSpec>>();
            _canonicalLists = new Dictionary<ExtendedRamEntityKind, List<ExtendedRamFieldSpec>>();
            foreach (ExtendedRamEntityKind k in new[]
            {
                ExtendedRamEntityKind.Club,
                ExtendedRamEntityKind.Nation,
                ExtendedRamEntityKind.Stadium,
                ExtendedRamEntityKind.Competition,
                ExtendedRamEntityKind.PersonExt
            })
            {
                _specs[k] = new Dictionary<string, ExtendedRamFieldSpec>(StringComparer.OrdinalIgnoreCase);
                _canonicalLists[k] = new List<ExtendedRamFieldSpec>();
            }

            // ---- 1. CLUB + CLUB_FINANCE + CLUB_EXTRA + ATTENDANCE + MAIN TEAM (22 disassembly-verified fields) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "balance", ExtendedRamFieldTarget.ClubFinancePtr, 0x0C, ExtendedRamValueType.Int32, -2000000000, 2000000000),
                "bank_balance", "số dư", "số dư ngân hàng", "club balance", "overall balance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "transfer_budget", ExtendedRamFieldTarget.ClubFinancePtr, 0x7C4, ExtendedRamValueType.Int32, 0, 2000000000),
                "transferbudget", "ngân sách chuyển nhượng", "transfer budget");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "wage_budget", ExtendedRamFieldTarget.ClubFinancePtr, 0x808, ExtendedRamValueType.Int32, 0, 500000000),
                "wagebudget", "quỹ lương", "ngân sách lương", "wage budget");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "sugar_daddy", ExtendedRamFieldTarget.ClubFinancePtr, 0x34, ExtendedRamValueType.SByte, 0, 3),
                "sugardaddy", "ông bầu", "sugar daddy");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "corporate_facilities", ExtendedRamFieldTarget.ClubFinancePtr, 0x8AD, ExtendedRamValueType.SByte, 1, 20),
                "corporatefacilities", "cơ sở thương mại", "corporate facilities");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "avg_ticket_price", ExtendedRamFieldTarget.ClubFinancePtr, 0x10, ExtendedRamValueType.Float32, 0, 5000),
                "match_ticket_price", "avgticketprice", "giá vé trung bình", "average ticket price");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "avg_season_ticket_price", ExtendedRamFieldTarget.ClubFinancePtr, 0x14, ExtendedRamValueType.Float32, 0, 50000),
                "season_ticket_price", "avgseasonticketprice", "giá vé mùa trung bình", "average season ticket price");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "transfer_embargo_type", ExtendedRamFieldTarget.ClubFinancePtr, 0x30, ExtendedRamValueType.SByte, 0, 20),
                "embargo_type", "transferembargo", "cấm chuyển nhượng", "transfer embargo");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "in_administration", ExtendedRamFieldTarget.ClubFinancePtr, 0x33, ExtendedRamValueType.BoolBit, 0, 1, 0x02),
                "inadministration", "phá sản", "kiểm soát tài chính", "in administration");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "training_facilities", ExtendedRamFieldTarget.ClubExtraPtr, 0x120, ExtendedRamValueType.SByte, 1, 20),
                "training", "trainingfacilities", "cơ sở tập luyện", "training facilities");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "club_morale", ExtendedRamFieldTarget.ClubExtraPtr, 0x121, ExtendedRamValueType.SByte, 1, 20),
                "morale", "clubmorale", "tinh thần câu lạc bộ", "club morale");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "youth_importance", ExtendedRamFieldTarget.ClubExtraPtr, 0x126, ExtendedRamValueType.SByte, 1, 20),
                "youthimportance", "tầm quan trọng đào tạo trẻ", "youth importance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "youth_facilities", ExtendedRamFieldTarget.ClubExtraPtr, 0x12B, ExtendedRamValueType.SByte, 1, 20),
                "youthfacilities", "cơ sở đào tạo trẻ", "youth facilities");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "junior_coaching", ExtendedRamFieldTarget.ClubExtraPtr, 0x12C, ExtendedRamValueType.SByte, 1, 20),
                "youth_coaching", "juniorcoaching", "huấn luyện trẻ", "junior coaching");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "youth_recruitment", ExtendedRamFieldTarget.ClubExtraPtr, 0x12D, ExtendedRamValueType.SByte, 1, 20),
                "youthrecruitment", "tuyển trạch trẻ", "tuyển mộ trẻ", "youth recruitment");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "season_ticket_holders", ExtendedRamFieldTarget.ClubExtraPtr, 0xC0, ExtendedRamValueType.Int32, 0, 250000),
                "seasonticketholders", "vé mùa", "người mua vé mùa", "season ticket holders");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "social_media_followers", ExtendedRamFieldTarget.ClubExtraPtr, 0xF8, ExtendedRamValueType.Int32, 0, 2000000000),
                "socialmediafollowers", "followers", "người theo dõi mxh", "social media followers");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "avg_attendance", ExtendedRamFieldTarget.ClubAttendancePtr, 0x68, ExtendedRamValueType.Int32, 0, 250000),
                "avgattendance", "khán giả trung bình", "average attendance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "min_attendance", ExtendedRamFieldTarget.ClubAttendancePtr, 0x6C, ExtendedRamValueType.Int32, 0, 250000),
                "minattendance", "khán giả tối thiểu", "minimum attendance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "max_attendance", ExtendedRamFieldTarget.ClubAttendancePtr, 0x70, ExtendedRamValueType.Int32, 0, 250000),
                "maxattendance", "khán giả tối đa", "maximum attendance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "world_reputation", ExtendedRamFieldTarget.EntityDirect, 0x166, ExtendedRamValueType.Int16, 0, 10000),
                "worldreputation", "danh tiếng thế giới", "world reputation");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "reputation", ExtendedRamFieldTarget.MainTeamPtr, TeamReputationOffset, ExtendedRamValueType.Int16, 0, 10000),
                "club_reputation", "danh tiếng", "danh tiếng câu lạc bộ", "club reputation");

            // ---- 2. NATION: Direct + Men's NTC (*(NATION+0x108)) + Women's NTC (*(NATION+0x110)) (32 verified fields) ----
            // Direct NATION fields
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "population", ExtendedRamFieldTarget.EntityDirect, 0x1E4, ExtendedRamValueType.Int32, 0, 2147483647, 0, readOnly: true),
                "dân số", "nation population");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "no_dual_nationality", ExtendedRamFieldTarget.EntityDirect, 0x1E9, ExtendedRamValueType.BoolBit, 0, 1, 0x02),
                "disallow_dual_nationality", "nodualnationality", "cấm song tịch", "no dual nationality");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "gain_nationality_type", ExtendedRamFieldTarget.EntityDirect, 0x1EB, ExtendedRamValueType.SByte, 0, 3),
                "gainnationalitytype", "kiểu nhập tịch", "gain nationality type");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "state_of_development", ExtendedRamFieldTarget.EntityDirect, 0x1EC, ExtendedRamValueType.SByte, 1, 3),
                "stateofdevelopment", "mức độ phát triển", "state of development");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "years_to_gain_nationality", ExtendedRamFieldTarget.EntityDirect, 0x1ED, ExtendedRamValueType.SByte, 0, 100),
                "yearstogainnationality", "số năm nhập tịch", "years to gain nationality");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "economic_factor", ExtendedRamFieldTarget.EntityDirect, 0x1F0, ExtendedRamValueType.SByte, 1, 20),
                "economicfactor", "yếu tố kinh tế", "economic factor");

            // Men's NATIONAL_TEAM_CONTAINER (*(NATION + 0x108))
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "youth_rating", ExtendedRamFieldTarget.NationContainerPtr, 0x86C, ExtendedRamValueType.Int16, 1, 200),
                "youthrating", "chỉ số đào tạo trẻ", "youth rating");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "reputation", ExtendedRamFieldTarget.NationContainerMainTeamPtr, TeamReputationOffset, ExtendedRamValueType.Int16, 0, 10000),
                "nation_reputation", "danh tiếng", "danh tiếng quốc gia", "nation reputation");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "game_importance", ExtendedRamFieldTarget.NationContainerPtr, 0x87D, ExtendedRamValueType.SByte, 1, 4),
                "gameimportance", "tầm quan trọng bóng đá", "game importance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "allow_multi_asst_mgrs", ExtendedRamFieldTarget.NationContainerPtr, 0x87E, ExtendedRamValueType.BoolByte, 0, 1),
                "allowmultiasstmgrs", "nhiều trợ lý", "allow multiple assistant managers");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fifa_full_member", ExtendedRamFieldTarget.NationContainerPtr, 0x87F, ExtendedRamValueType.BoolByte, 0, 1),
                "fifafullmember", "thành viên fifa", "fifa full member");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fa_financial_power", ExtendedRamFieldTarget.NationContainerPtr, 0x883, ExtendedRamValueType.SByte, 1, 20),
                "fafinancialpower", "tiềm lực tài chính liên đoàn", "fa financial power");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "max_youth_age", ExtendedRamFieldTarget.NationContainerPtr, 0x884, ExtendedRamValueType.SByte, 15, 25),
                "maxyouthage", "tuổi trẻ tối đa", "max youth age");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fa_patience", ExtendedRamFieldTarget.NationContainerPtr, 0x885, ExtendedRamValueType.SByte, 1, 20),
                "fapatience", "độ kiên nhẫn liên đoàn", "fa patience");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "foreign_mgr_likelihood", ExtendedRamFieldTarget.NationContainerPtr, 0x886, ExtendedRamValueType.SByte, 1, 20),
                "foreignmgrlikelihood", "khả năng thuê hlv ngoại", "foreign manager likelihood");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fifa_ranking_points", ExtendedRamFieldTarget.NationContainerPtr, 0x274, ExtendedRamValueType.Float32, 0, 5000),
                "fifarankingpoints", "fifa_points", "điểm fifa", "fifa ranking points");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "avg_attendance", ExtendedRamFieldTarget.NationMenAttendancePtr, 0x68, ExtendedRamValueType.Int32, 0, 250000),
                "men_avg_attendance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "min_attendance", ExtendedRamFieldTarget.NationMenAttendancePtr, 0x6C, ExtendedRamValueType.Int32, 0, 250000),
                "men_min_attendance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "max_attendance", ExtendedRamFieldTarget.NationMenAttendancePtr, 0x70, ExtendedRamValueType.Int32, 0, 250000),
                "men_max_attendance");

            // Women's NATIONAL_TEAM_CONTAINER (*(NATION + 0x110))
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_youth_rating", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x86C, ExtendedRamValueType.Int16, 1, 200));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_reputation", ExtendedRamFieldTarget.NationWomenContainerMainTeamPtr, TeamReputationOffset, ExtendedRamValueType.Int16, 0, 10000));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_game_importance", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x87D, ExtendedRamValueType.SByte, 1, 4));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_allow_multi_asst_mgrs", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x87E, ExtendedRamValueType.BoolByte, 0, 1));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_fifa_full_member", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x87F, ExtendedRamValueType.BoolByte, 0, 1));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_fa_financial_power", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x883, ExtendedRamValueType.SByte, 1, 20));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_max_youth_age", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x884, ExtendedRamValueType.SByte, 15, 25));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_fa_patience", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x885, ExtendedRamValueType.SByte, 1, 20));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_foreign_mgr_likelihood", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x886, ExtendedRamValueType.SByte, 1, 20));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_fifa_ranking_points", ExtendedRamFieldTarget.NationWomenContainerPtr, 0x274, ExtendedRamValueType.Float32, 0, 5000));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_avg_attendance", ExtendedRamFieldTarget.NationWomenAttendancePtr, 0x68, ExtendedRamValueType.Int32, 0, 250000));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_min_attendance", ExtendedRamFieldTarget.NationWomenAttendancePtr, 0x6C, ExtendedRamValueType.Int32, 0, 250000));
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "women_max_attendance", ExtendedRamFieldTarget.NationWomenAttendancePtr, 0x70, ExtendedRamValueType.Int32, 0, 250000));

            // ---- 3. STADIUM (17 disassembly-verified fields; pitch dimensions stored in decimeters = meters * 10!) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "capacity", ExtendedRamFieldTarget.EntityDirect, 0x7C, ExtendedRamValueType.Int32, 0, 250000),
                "sức chứa", "stadium capacity");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "seating_capacity", ExtendedRamFieldTarget.EntityDirect, 0x80, ExtendedRamValueType.Int32, 0, 250000),
                "seatingcapacity", "sức chứa ghế ngồi", "seating capacity");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "used_capacity", ExtendedRamFieldTarget.EntityDirect, 0x84, ExtendedRamValueType.Int32, 0, 250000),
                "usedcapacity", "sức chứa sử dụng", "used capacity");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "expansion_capacity", ExtendedRamFieldTarget.EntityDirect, 0x8C, ExtendedRamValueType.Int32, 0, 250000),
                "expansioncapacity", "sức chứa mở rộng", "expansion capacity");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "covered", ExtendedRamFieldTarget.EntityDirect, 0xB6, ExtendedRamValueType.BoolBit, 0, 1, 0x01),
                "roof", "mái che", "has roof");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "undersoil_heating", ExtendedRamFieldTarget.EntityDirect, 0xB6, ExtendedRamValueType.BoolBit, 0, 1, 0x02),
                "undersoilheating", "sưởi mặt sân", "undersoil heating");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "retractable_roof", ExtendedRamFieldTarget.EntityDirect, 0xB6, ExtendedRamValueType.BoolBit, 0, 1, 0x40),
                "retractableroof", "mái che di động", "retractable roof");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "pitch_length", ExtendedRamFieldTarget.EntityDirect, 0x98, ExtendedRamValueType.Int16, 900, 1200),
                "pitchlength", "chiều dài sân");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "pitch_width", ExtendedRamFieldTarget.EntityDirect, 0x9A, ExtendedRamValueType.Int16, 550, 900),
                "pitchwidth", "chiều rộng sân");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "intl_length", ExtendedRamFieldTarget.EntityDirect, 0x9C, ExtendedRamValueType.Int16, 900, 1200),
                "intllength", "chiều dài quốc tế");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "intl_width", ExtendedRamFieldTarget.EntityDirect, 0x9E, ExtendedRamValueType.Int16, 550, 900),
                "intlwidth", "chiều rộng quốc tế");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "min_length", ExtendedRamFieldTarget.EntityDirect, 0xA0, ExtendedRamValueType.Int16, 900, 1200),
                "minlength");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "min_width", ExtendedRamFieldTarget.EntityDirect, 0xA2, ExtendedRamValueType.Int16, 550, 900),
                "minwidth");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "max_length", ExtendedRamFieldTarget.EntityDirect, 0xA4, ExtendedRamValueType.Int16, 900, 1200),
                "maxlength");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "max_width", ExtendedRamFieldTarget.EntityDirect, 0xA6, ExtendedRamValueType.Int16, 550, 900),
                "maxwidth");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "pitch_condition", ExtendedRamFieldTarget.EntityDirect, 0xA8, ExtendedRamValueType.Int16, 0, 200),
                "pitchcondition", "tình trạng mặt sân");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Stadium, "decay", ExtendedRamFieldTarget.EntityDirect, 0xAA, ExtendedRamValueType.SByte, 0, 20),
                "stadium_decay", "độ xuống cấp");

            // ---- 4. COMPETITION (5 disassembly-verified fields; reputation scale is 0..200 in FM!) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "reputation", ExtendedRamFieldTarget.EntityDirect, 0x188, ExtendedRamValueType.Int16, 0, 200),
                "comp_reputation", "danh tiếng", "danh tiếng giải đấu", "competition reputation");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "crowd_tendencies", ExtendedRamFieldTarget.EntityDirect, 0x160, ExtendedRamValueType.UInt16, 0, 1000),
                "crowdtendencies", "xu hướng khán giả", "crowd tendencies");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "uses_extra_officials", ExtendedRamFieldTarget.EntityDirect, 0xFB, ExtendedRamValueType.BoolByte, 0, 1),
                "extraofficials", "trọng tài phụ", "uses extra officials");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "uses_seated_only_stadiums", ExtendedRamFieldTarget.EntityDirect, 0xFC, ExtendedRamValueType.BoolByte, 0, 1),
                "seatedonly", "chỉ sân có ghế", "uses seated only stadiums");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "overridden_sub_rules", ExtendedRamFieldTarget.EntityDirect, 0xFD, ExtendedRamValueType.SByte, -1, 12),
                "subrules", "quy định thay người", "overridden substitution rules");

            // ---- 5. PERSON EXTENDED (6 disassembly-verified ACTUAL_PERSON fields) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "dob_year", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonDobYearOffset, ExtendedRamValueType.UInt16, 1920, 2100),
                "birth_year", "năm sinh", "year of birth");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "dob_day_of_year", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonDobDayOffset, ExtendedRamValueType.UInt16, 0, 365),
                "birth_day_of_year");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "intl_caps", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonIntlCapsOffset, ExtendedRamValueType.UInt16, 0, 500),
                "international_caps", "caps", "số trận đtqg", "international caps");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "intl_goals", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonIntlGoalsOffset, ExtendedRamValueType.UInt16, 0, 500),
                "international_goals", "goals", "bàn thắng đtqg", "international goals");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "u21_caps", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonU21CapsOffset, ExtendedRamValueType.Byte, 0, 255),
                "u21_international_caps", "số trận u21", "u21 caps");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.PersonExt, "u21_goals", ExtendedRamFieldTarget.ActualPersonSubObj, ActualPersonU21GoalsOffset, ExtendedRamValueType.Byte, 0, 255),
                "u21_international_goals", "bàn thắng u21", "u21 goals");
        }

        private static void Add(ExtendedRamFieldSpec spec, params string[] aliases)
        {
            var dict = _specs[spec.EntityKind];
            dict[spec.Key] = spec;
            _canonicalLists[spec.EntityKind].Add(spec);
            for (int i = 0; i < aliases.Length; i++)
            {
                string norm = RamFieldRegistry.NormalizeLabel(aliases[i]);
                if (!string.IsNullOrEmpty(norm))
                    dict[norm] = spec;
            }
        }

        public static bool TryParseEntityKind(string raw, out ExtendedRamEntityKind kind)
        {
            kind = ExtendedRamEntityKind.Unknown;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            switch (raw.Trim().ToLowerInvariant())
            {
                case "club":
                case "clubs":
                    kind = ExtendedRamEntityKind.Club;
                    return true;
                case "nation":
                case "nations":
                    kind = ExtendedRamEntityKind.Nation;
                    return true;
                case "stadium":
                case "stadiums":
                    kind = ExtendedRamEntityKind.Stadium;
                    return true;
                case "comp":
                case "competition":
                case "competitions":
                    kind = ExtendedRamEntityKind.Competition;
                    return true;
                case "person":
                case "person_ext":
                case "personext":
                case "player":
                    kind = ExtendedRamEntityKind.PersonExt;
                    return true;
                default:
                    return false;
            }
        }

        public static string KindToString(ExtendedRamEntityKind kind)
        {
            switch (kind)
            {
                case ExtendedRamEntityKind.Club: return "club";
                case ExtendedRamEntityKind.Nation: return "nation";
                case ExtendedRamEntityKind.Stadium: return "stadium";
                case ExtendedRamEntityKind.Competition: return "competition";
                case ExtendedRamEntityKind.PersonExt: return "person_ext";
                default: return "unknown";
            }
        }

        public static bool TryResolveField(ExtendedRamEntityKind kind, string fieldOrLabel, out ExtendedRamFieldSpec spec)
        {
            spec = null;
            if (string.IsNullOrWhiteSpace(fieldOrLabel)) return false;
            if (!_specs.TryGetValue(kind, out var dict)) return false;
            string norm = RamFieldRegistry.NormalizeLabel(fieldOrLabel);
            if (dict.TryGetValue(norm, out spec)) return true;
            return dict.TryGetValue(fieldOrLabel.Trim(), out spec);
        }

        public static IReadOnlyList<ExtendedRamFieldSpec> GetCanonicalFields(ExtendedRamEntityKind kind)
        {
            if (_canonicalLists.TryGetValue(kind, out var list)) return list;
            return Array.Empty<ExtendedRamFieldSpec>();
        }

        public static int ClampValue(ExtendedRamFieldSpec spec, int requested)
        {
            if (spec == null) return requested;
            if (requested < spec.MinValue) return spec.MinValue;
            if (requested > spec.MaxValue) return spec.MaxValue;
            return requested;
        }

        public static bool IsPitchDimensionKey(string key)
        {
            switch (key)
            {
                case "pitch_length":
                case "pitch_width":
                case "intl_length":
                case "intl_width":
                case "min_length":
                case "min_width":
                case "max_length":
                case "max_width":
                    return true;
                default:
                    return false;
            }
        }

        // Hard pre-write domain sanity guard: refuses RAM mutation if the existing live value
        // sits wildly outside the field's sane domain (prevents ever overwriting a shifted pointer/field).
        public static bool IsLivePreValueSaneForWrite(ExtendedRamFieldSpec spec, int livePre)
        {
            if (spec == null) return false;
            switch (spec.ValueType)
            {
                case ExtendedRamValueType.BoolBit:
                case ExtendedRamValueType.BoolByte:
                    return livePre == 0 || livePre == 1;
                case ExtendedRamValueType.SByte:
                case ExtendedRamValueType.Byte:
                    // Nation max_youth_age can hold 0 as default sentinel
                    if ((spec.Key == "max_youth_age" || spec.Key == "women_max_youth_age") && livePre == 0)
                        return true;
                    // Allow small game sentinel values like 0 or -1 for 1..20 ratings, never pointer garbage like -80 / 127
                    return livePre >= spec.MinValue - 2 && livePre <= spec.MaxValue + 2;
                case ExtendedRamValueType.Int16:
                case ExtendedRamValueType.UInt16:
                {
                    if (spec.EntityKind == ExtendedRamEntityKind.Stadium && IsPitchDimensionKey(spec.Key))
                    {
                        // FM27 uses -10 (-1.0m) or 0 as unset/dynamic pitch dimension sentinel
                        if (livePre == -10 || livePre == 0) return true;
                        return livePre >= spec.MinValue - 100 && livePre <= spec.MaxValue + 100;
                    }
                    int slack = spec.MaxValue <= 500 ? 20 : 250;
                    int lo = Math.Max(short.MinValue, spec.MinValue - slack);
                    int hi = spec.MaxValue + slack;
                    if (spec.Key == "dob_year") { lo = 1850; hi = 2200; }
                    return livePre >= lo && livePre <= hi;
                }
                case ExtendedRamValueType.Int32:
                {
                    if (spec.EntityKind == ExtendedRamEntityKind.Stadium)
                        return livePre >= -1 && livePre <= 500_000;
                    if (spec.Target == ExtendedRamFieldTarget.ClubAttendancePtr
                        || spec.Target == ExtendedRamFieldTarget.NationMenAttendancePtr
                        || spec.Target == ExtendedRamFieldTarget.NationWomenAttendancePtr
                        || spec.Key == "season_ticket_holders")
                        return livePre >= -1 && livePre <= 500_000;
                    return livePre >= -2_000_000_000 && livePre <= 2_000_000_000;
                }
                case ExtendedRamValueType.Float32:
                    return Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(spec, Float32CodecHelper.Int32BitsToFloat(livePre));
                default:
                    return true;
            }
        }
    }

    internal sealed partial class HybridRamEngine
    {
        private sealed class EntityUidCache
        {
            public Dictionary<long, int> Map;
            public IntPtr BeginPtr;
            public int Count;
        }

        private readonly object _extUidCacheLock = new object();
        private readonly Dictionary<ExtendedRamEntityKind, EntityUidCache> _extUidCaches =
            new Dictionary<ExtendedRamEntityKind, EntityUidCache>();

        private bool TryGetTableDescriptors(
            ExtendedRamEntityKind kind,
            out int tableOff,
            out int vecOff,
            out uint tableVtRva,
            out uint recordTdRva,
            out int maxBounds)
        {
            tableOff = -1;
            vecOff = 0;
            tableVtRva = 0;
            recordTdRva = 0;
            maxBounds = 500_000;
            if (_layout == null) return false;

            switch (kind)
            {
                case ExtendedRamEntityKind.Club:
                    tableOff = _layout.ClubTableOffset;
                    vecOff = _layout.ClubTableVecOffset;
                    tableVtRva = _layout.ClubDbTableVtableRva;
                    recordTdRva = _layout.ClubTypeDescRva;
                    maxBounds = 500_000;
                    return _layout.HasClubTable;
                case ExtendedRamEntityKind.Nation:
                    tableOff = _layout.NationTableOffset;
                    vecOff = _layout.NationTableVecOffset;
                    tableVtRva = _layout.NationDbTableVtableRva;
                    recordTdRva = _layout.NationTypeDescRva;
                    maxBounds = 10_000;
                    return _layout.HasNationTable;
                case ExtendedRamEntityKind.Stadium:
                    tableOff = _layout.StadiumTableOffset;
                    vecOff = _layout.StadiumTableVecOffset;
                    tableVtRva = _layout.StadiumDbTableVtableRva;
                    recordTdRva = _layout.StadiumTypeDescRva;
                    maxBounds = 500_000;
                    return _layout.HasStadiumTable;
                case ExtendedRamEntityKind.Competition:
                    tableOff = _layout.CompTableOffset;
                    vecOff = _layout.CompTableVecOffset;
                    tableVtRva = _layout.CompDbTableVtableRva;
                    recordTdRva = _layout.CompTypeDescRva;
                    maxBounds = 200_000;
                    return _layout.HasCompTable;
                default:
                    return false;
            }
        }

        public bool TryGetEntityVector(ExtendedRamEntityKind kind, out IntPtr beginPtr, out int count, out string error)
        {
            beginPtr = IntPtr.Zero;
            count = 0;
            error = "";

            if (kind == ExtendedRamEntityKind.PersonExt)
                return TryGetPersonVector(out beginPtr, out count, out error);

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                return false;
            }

            if (!TryGetTableDescriptors(kind, out int tableOff, out int vecOff, out uint tableVtRva, out _, out int maxBounds))
            {
                error = $"table_not_resolved({ExtendedRamFieldRegistry.KindToString(kind)})";
                return false;
            }

            long modBase = _moduleBase.ToInt64();
            IntPtr tableSlot = new IntPtr(modBase + _layout.DatabaseInstanceRva + tableOff);
            if (!_mem.IsReadable(tableSlot, 8))
            {
                error = "database_table_slot_unreadable";
                return false;
            }

            IntPtr tablePtr = _mem.ReadPtr(tableSlot);
            if (tablePtr == IntPtr.Zero || !_mem.IsReadable(tablePtr, vecOff + 8))
            {
                error = "entity_table_null_or_unreadable";
                return false;
            }

            IntPtr actualVt = _mem.ReadPtr(tablePtr);
            IntPtr expectedVt = new IntPtr(modBase + tableVtRva);
            if (actualVt != expectedVt)
            {
                error = $"entity_table_vtable_mismatch(0x{actualVt.ToInt64():X}!=0x{expectedVt.ToInt64():X})";
                return false;
            }

            IntPtr vecPtr = _mem.ReadPtr(new IntPtr(tablePtr.ToInt64() + vecOff));
            if (vecPtr == IntPtr.Zero || !_mem.IsReadable(vecPtr, 16))
            {
                error = "entity_vec_unreadable";
                return false;
            }

            IntPtr begin = _mem.ReadPtr(vecPtr);
            IntPtr end = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8));
            long bytes = end.ToInt64() - begin.ToInt64();
            if (begin == IntPtr.Zero || bytes <= 0 || (bytes & 7L) != 0)
            {
                error = "entity_vec_empty_or_invalid";
                return false;
            }

            long cnt = bytes / 8L;
            if (cnt < 1 || cnt > maxBounds)
            {
                error = $"entity_vec_count_out_of_bounds({cnt})";
                return false;
            }

            beginPtr = begin;
            count = (int)cnt;
            return true;
        }

        public int TryGetEntityCount(ExtendedRamEntityKind kind)
        {
            return TryGetEntityVector(kind, out _, out int count, out _) ? count : 0;
        }

        private bool TryVerifyObjectRtti(IntPtr objPtr, uint expectedTdRva)
        {
            if (expectedTdRva == 0) return true; // optional when TD was not resolved in synthetic tests
            if (objPtr == IntPtr.Zero || !_mem.IsReadable(objPtr, 8)) return false;
            IntPtr vtPtr = _mem.ReadPtr(objPtr);
            if (vtPtr == IntPtr.Zero) return false;
            IntPtr colSlot = new IntPtr(vtPtr.ToInt64() - 8L);
            if (!_mem.IsReadable(colSlot, 8)) return false;
            IntPtr colPtr = _mem.ReadPtr(colSlot);
            if (colPtr == IntPtr.Zero || !_mem.IsReadable(colPtr, 24)) return false;
            uint sig = _mem.ReadUInt32(colPtr);
            uint tdRva = _mem.ReadUInt32(new IntPtr(colPtr.ToInt64() + 12));
            return sig == 1U && tdRva == expectedTdRva;
        }

        public bool TryFindEntityDbIndexByUid(ExtendedRamEntityKind kind, long uid, out int dbIndex, out string error)
        {
            dbIndex = -1;
            error = "";
            if (uid <= 0)
            {
                error = "invalid_uid";
                return false;
            }

            if (kind == ExtendedRamEntityKind.PersonExt)
            {
                bool ok = TryFindPersonDbIdxByUid(uid, out dbIndex);
                if (!ok) error = "person_uid_not_found";
                return ok;
            }

            if (!TryGetEntityVector(kind, out IntPtr beginPtr, out int count, out error))
                return false;

            lock (_extUidCacheLock)
            {
                if (_extUidCaches.TryGetValue(kind, out var existing)
                    && existing.Map != null
                    && existing.BeginPtr == beginPtr
                    && existing.Count == count)
                {
                    if (existing.Map.TryGetValue(uid, out dbIndex))
                        return true;
                    error = "uid_not_in_table";
                    return false;
                }
            }

            var fastMem = new RamReadRegionCache(_mem);
            var map = new Dictionary<long, int>(count);
            long baseAddr = beginPtr.ToInt64();
            for (int i = 0; i < count; i++)
            {
                IntPtr slot = new IntPtr(baseAddr + (long)i * 8L);
                if (!fastMem.IsReadable(slot, 8)) continue;
                IntPtr recPtr = fastMem.ReadPtr(slot);
                if (recPtr == IntPtr.Zero || !fastMem.IsReadable(recPtr, 16)) continue;
                int recDbIdx = fastMem.ReadInt32(new IntPtr(recPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                if (recDbIdx != i) continue;
                long recUid = fastMem.ReadUInt32(new IntPtr(recPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                if (recUid > 0 && !map.ContainsKey(recUid))
                    map[recUid] = i;
            }

            lock (_extUidCacheLock)
            {
                _extUidCaches[kind] = new EntityUidCache
                {
                    Map = map,
                    BeginPtr = beginPtr,
                    Count = count
                };
            }

            if (map.TryGetValue(uid, out dbIndex))
                return true;

            error = "uid_not_in_table";
            return false;
        }

        public bool TryResolveEntityRecord(
            ExtendedRamEntityKind kind,
            int dbIndex,
            long expectedUid,
            out IntPtr recordPtr,
            out int resolvedDbIndex,
            out string error)
        {
            recordPtr = IntPtr.Zero;
            resolvedDbIndex = dbIndex;
            error = "";

            if (!TryGetEntityVector(kind, out IntPtr beginPtr, out int count, out error))
                return false;

            if (resolvedDbIndex < 0 || resolvedDbIndex >= count)
            {
                if (expectedUid <= 0 || !TryFindEntityDbIndexByUid(kind, expectedUid, out resolvedDbIndex, out error))
                {
                    if (string.IsNullOrEmpty(error)) error = "db_index_out_of_range";
                    return false;
                }
            }

            IntPtr slot = new IntPtr(beginPtr.ToInt64() + (long)resolvedDbIndex * 8L);
            if (!_mem.IsReadable(slot, 8))
            {
                error = "entity_slot_unreadable";
                return false;
            }

            IntPtr ptr = _mem.ReadPtr(slot);
            if (ptr == IntPtr.Zero || !_mem.IsReadable(ptr, 0x20))
            {
                error = "entity_ptr_null_or_unreadable";
                return false;
            }

            int liveDbIdx = _mem.ReadInt32(new IntPtr(ptr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
            long liveUid = _mem.ReadUInt32(new IntPtr(ptr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
            if (liveDbIdx != resolvedDbIndex || (expectedUid > 0 && liveUid != expectedUid))
            {
                // Retry once via UID scan in case the cached dbIndex shifted
                if (expectedUid > 0 && TryFindEntityDbIndexByUid(kind, expectedUid, out int retryIdx, out _))
                {
                    IntPtr retrySlot = new IntPtr(beginPtr.ToInt64() + (long)retryIdx * 8L);
                    if (_mem.IsReadable(retrySlot, 8))
                    {
                        IntPtr retryPtr = _mem.ReadPtr(retrySlot);
                        if (retryPtr != IntPtr.Zero && _mem.IsReadable(retryPtr, 0x20))
                        {
                            int rIdx = _mem.ReadInt32(new IntPtr(retryPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                            long rUid = _mem.ReadUInt32(new IntPtr(retryPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                            if (rIdx == retryIdx && rUid == expectedUid)
                            {
                                resolvedDbIndex = retryIdx;
                                ptr = retryPtr;
                                liveDbIdx = rIdx;
                                liveUid = rUid;
                            }
                        }
                    }
                }
            }

            if (liveDbIdx != resolvedDbIndex || (expectedUid > 0 && liveUid != expectedUid))
            {
                error = $"entity_identity_mismatch(dbIdx={liveDbIdx}!={resolvedDbIndex},uid={liveUid}!={expectedUid})";
                return false;
            }

            TryGetTableDescriptors(kind, out _, out _, out _, out uint expectedTdRva, out _);
            if (expectedTdRva != 0 && !TryVerifyObjectRtti(ptr, expectedTdRva))
            {
                error = $"entity_rtti_mismatch({ExtendedRamFieldRegistry.KindToString(kind)})";
                return false;
            }

            recordPtr = ptr;
            return true;
        }

        // Verified MSVC virtual-base pointer chain for ACTUAL_PERSON across all 4 Person subclasses:
        // - ActualPlayer / PlayerAndNonPlayer: vbptr is at fullObj + 0x08
        // - ActualNonPlayer / HumanNonPlayer:  vbptr is at fullObj + 0x00
        // actualPersonAddr = vbptrSlot + *(int32*)(*(IntPtr*)vbptrSlot + 8)
        public bool TryResolveActualPersonSubObj(ResolvedPersonRam person, out IntPtr actualPersonPtr, out string error)
        {
            actualPersonPtr = IntPtr.Zero;
            error = "";

            if (person.FullObjPtr == IntPtr.Zero)
            {
                error = "person_fullobj_null";
                return false;
            }

            int vbptrOffset;
            switch (person.RamClass)
            {
                case PersonRamClass.ActualPlayer:
                case PersonRamClass.PlayerAndNonPlayer:
                    vbptrOffset = 0x08;
                    break;
                case PersonRamClass.ActualNonPlayer:
                case PersonRamClass.HumanNonPlayer:
                    vbptrOffset = 0x00;
                    break;
                default:
                    error = "unsupported_person_class";
                    return false;
            }

            IntPtr vbptrSlot = new IntPtr(person.FullObjPtr.ToInt64() + vbptrOffset);
            if (!_mem.IsReadable(vbptrSlot, 8))
            {
                error = "vbptr_slot_unreadable";
                return false;
            }

            IntPtr vbtablePtr = _mem.ReadPtr(vbptrSlot);
            long vbtableAddr = vbtablePtr.ToInt64();
            long modStart = _moduleBase.ToInt64();
            long modEnd = modStart + (_layout != null ? (long)_layout.SizeOfImage : 0L);
            if (vbtablePtr == IntPtr.Zero || (modEnd > modStart && (vbtableAddr < modStart || vbtableAddr >= modEnd)))
            {
                error = "vbtable_outside_module";
                return false;
            }

            if (!_mem.IsReadable(vbtablePtr, 12))
            {
                error = "vbtable_unreadable";
                return false;
            }

            int actualPersonDelta = _mem.ReadInt32(new IntPtr(vbtableAddr + 8));
            if (actualPersonDelta < 0 || actualPersonDelta > 0x2000)
            {
                error = $"vbtable_delta_out_of_range(0x{actualPersonDelta:X})";
                return false;
            }

            IntPtr candidate = new IntPtr(vbptrSlot.ToInt64() + actualPersonDelta);
            if (!_mem.IsReadable(candidate, ExtendedRamFieldRegistry.ActualPersonU21GoalsOffset + 2))
            {
                error = "actual_person_subobj_unreadable";
                return false;
            }

            // Hard runtime sanity gate: verify GameDate (DOB) at +0x60/+0x62 & international caps at +0x10C
            ushort dayOfYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(candidate.ToInt64() + ExtendedRamFieldRegistry.ActualPersonDobDayOffset)));
            ushort dobYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(candidate.ToInt64() + ExtendedRamFieldRegistry.ActualPersonDobYearOffset)));
            ushort caps = unchecked((ushort)_mem.ReadInt16(new IntPtr(candidate.ToInt64() + ExtendedRamFieldRegistry.ActualPersonIntlCapsOffset)));
            if (dayOfYear > 366 || dobYear < 1900 || dobYear > 2150 || caps > 500)
            {
                error = $"actual_person_dob_sanity_failed(day={dayOfYear},year={dobYear},caps={caps})";
                return false;
            }

            actualPersonPtr = candidate;
            return true;
        }

        private bool TryComputeExtendedFieldAddress(
            IntPtr baseEntityPtr,
            IntPtr actualPersonPtr,
            ExtendedRamFieldSpec spec,
            out IntPtr fieldAddr,
            out string error)
        {
            fieldAddr = IntPtr.Zero;
            error = "";

            switch (spec.Target)
            {
                case ExtendedRamFieldTarget.EntityDirect:
                    fieldAddr = new IntPtr(baseEntityPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("entity_field_unreadable", out error);

                case ExtendedRamFieldTarget.ClubFinancePtr:
                {
                    IntPtr ptrSlot = new IntPtr(baseEntityPtr.ToInt64() + ExtendedRamFieldRegistry.ClubFinancePtrOffset);
                    if (!_mem.IsReadable(ptrSlot, 8)) return FailAddr("club_finance_slot_unreadable", out error);
                    IntPtr finPtr = _mem.ReadPtr(ptrSlot);
                    if (finPtr == IntPtr.Zero || !_mem.IsReadable(finPtr, 0x10))
                        return FailAddr("club_finance_ptr_null", out error);
                    if (_layout != null && _layout.ClubFinanceTypeDescRva != 0 && !TryVerifyObjectRtti(finPtr, _layout.ClubFinanceTypeDescRva))
                        return FailAddr("club_finance_rtti_mismatch", out error);
                    fieldAddr = new IntPtr(finPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("club_finance_field_unreadable", out error);
                }

                case ExtendedRamFieldTarget.ClubExtraPtr:
                {
                    IntPtr ptrSlot = new IntPtr(baseEntityPtr.ToInt64() + ExtendedRamFieldRegistry.ClubExtraPtrOffset);
                    if (!_mem.IsReadable(ptrSlot, 8)) return FailAddr("club_extra_slot_unreadable", out error);
                    IntPtr extraPtr = _mem.ReadPtr(ptrSlot);
                    if (extraPtr == IntPtr.Zero || !_mem.IsReadable(extraPtr, 0x130))
                        return FailAddr("club_extra_ptr_null_or_unreadable", out error);
                    // Structural cluster sanity check on non-virtual CLUB_EXTRA:
                    // Verify facility bytes (+0x120, +0x12B, +0x12C, +0x12D) are sane signed ratings (-1..25), never heap pointers!
                    sbyte tr = (sbyte)_mem.ReadByte(new IntPtr(extraPtr.ToInt64() + 0x120));
                    sbyte yf = (sbyte)_mem.ReadByte(new IntPtr(extraPtr.ToInt64() + 0x12B));
                    sbyte jc = (sbyte)_mem.ReadByte(new IntPtr(extraPtr.ToInt64() + 0x12C));
                    sbyte yr = (sbyte)_mem.ReadByte(new IntPtr(extraPtr.ToInt64() + 0x12D));
                    if (tr < -1 || tr > 25 || yf < -1 || yf > 25 || jc < -1 || jc > 25 || yr < -1 || yr > 25)
                        return FailAddr($"club_extra_cluster_sanity_failed(tr={tr},yf={yf},jc={jc},yr={yr})", out error);
                    fieldAddr = new IntPtr(extraPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("club_extra_field_unreadable", out error);
                }

                case ExtendedRamFieldTarget.NationContainerPtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, false, out IntPtr ntcPtr, out error))
                        return false;
                    fieldAddr = new IntPtr(ntcPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("nation_container_field_unreadable", out error);
                }

                case ExtendedRamFieldTarget.NationContainerMainTeamPtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, false, out IntPtr ntcPtr, out error))
                        return false;
                    return TryResolveMainTeamFieldAddress(ntcPtr, spec, out fieldAddr, out error);
                }

                case ExtendedRamFieldTarget.NationWomenContainerPtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, true, out IntPtr wNtcPtr, out error))
                        return false;
                    fieldAddr = new IntPtr(wNtcPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("nation_women_container_field_unreadable", out error);
                }

                case ExtendedRamFieldTarget.NationWomenContainerMainTeamPtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, true, out IntPtr wNtcPtr, out error))
                        return false;
                    return TryResolveMainTeamFieldAddress(wNtcPtr, spec, out fieldAddr, out error);
                }

                case ExtendedRamFieldTarget.NationMenAttendancePtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, false, out IntPtr ntcPtr, out error))
                        return false;
                    return TryResolveTeamContainerAttendanceAddress(ntcPtr, spec, out fieldAddr, out error);
                }

                case ExtendedRamFieldTarget.NationWomenAttendancePtr:
                {
                    if (!TryResolveNationContainerPtr(baseEntityPtr, true, out IntPtr wNtcPtr, out error))
                        return false;
                    return TryResolveTeamContainerAttendanceAddress(wNtcPtr, spec, out fieldAddr, out error);
                }

                case ExtendedRamFieldTarget.ClubAttendancePtr:
                    return TryResolveTeamContainerAttendanceAddress(baseEntityPtr, spec, out fieldAddr, out error);

                case ExtendedRamFieldTarget.MainTeamPtr:
                    return TryResolveMainTeamFieldAddress(baseEntityPtr, spec, out fieldAddr, out error);

                case ExtendedRamFieldTarget.ActualPersonSubObj:
                {
                    if (actualPersonPtr == IntPtr.Zero)
                        return FailAddr("actual_person_not_resolved", out error);
                    fieldAddr = new IntPtr(actualPersonPtr.ToInt64() + spec.Offset);
                    return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                        ? true
                        : FailAddr("actual_person_field_unreadable", out error);
                }

                default:
                    return FailAddr("unknown_target", out error);
            }
        }

        private bool TryResolveNationContainerPtr(IntPtr nationPtr, bool women, out IntPtr ntcPtr, out string error)
        {
            ntcPtr = IntPtr.Zero;
            error = "";
            int ptrOff = women
                ? ExtendedRamFieldRegistry.NationWomenTeamContainerPtrOffset
                : ExtendedRamFieldRegistry.NationTeamContainerPtrOffset;
            IntPtr ptrSlot = new IntPtr(nationPtr.ToInt64() + ptrOff);
            if (!_mem.IsReadable(ptrSlot, 8)) return FailAddr(women ? "nation_women_container_slot_unreadable" : "nation_container_slot_unreadable", out error);
            IntPtr ptr = _mem.ReadPtr(ptrSlot);
            if (ptr == IntPtr.Zero || !_mem.IsReadable(ptr, 0x8A0))
                return FailAddr(women ? "nation_women_container_ptr_null" : "nation_container_ptr_null_or_unreadable", out error);
            if (_layout != null && _layout.NationalTeamContainerTypeDescRva != 0
                && !TryVerifyObjectRtti(ptr, _layout.NationalTeamContainerTypeDescRva))
                return FailAddr(women ? "nation_women_container_rtti_mismatch" : "nation_container_rtti_mismatch", out error);
            ntcPtr = ptr;
            return true;
        }

        private bool TryResolveTeamContainerAttendanceAddress(IntPtr containerPtr, ExtendedRamFieldSpec spec, out IntPtr fieldAddr, out string error)
        {
            fieldAddr = IntPtr.Zero;
            error = "";
            IntPtr ptrSlot = new IntPtr(containerPtr.ToInt64() + ExtendedRamFieldRegistry.TeamContainerAttendancePtrOffset);
            if (!_mem.IsReadable(ptrSlot, 8)) return FailAddr("attendance_slot_unreadable", out error);
            IntPtr attPtr = _mem.ReadPtr(ptrSlot);
            if (attPtr == IntPtr.Zero || !_mem.IsReadable(attPtr, 0x74))
                return FailAddr("attendance_ptr_null_or_unreadable", out error);
            // Cluster sanity check on avg/min/max attendance (+0x68, +0x6C, +0x70)
            int avg = _mem.ReadInt32(new IntPtr(attPtr.ToInt64() + 0x68));
            int min = _mem.ReadInt32(new IntPtr(attPtr.ToInt64() + 0x6C));
            int max = _mem.ReadInt32(new IntPtr(attPtr.ToInt64() + 0x70));
            if (avg < -1 || avg > 500_000 || min < -1 || min > 500_000 || max < -1 || max > 500_000)
                return FailAddr($"attendance_cluster_sanity_failed(avg={avg},min={min},max={max})", out error);
            fieldAddr = new IntPtr(attPtr.ToInt64() + spec.Offset);
            return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                ? true
                : FailAddr("attendance_field_unreadable", out error);
        }

        private bool TryResolveMainTeamFieldAddress(IntPtr teamContainerPtr, ExtendedRamFieldSpec spec, out IntPtr fieldAddr, out string error)
        {
            fieldAddr = IntPtr.Zero;
            error = "";
            IntPtr vecSlot = new IntPtr(teamContainerPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset);
            if (!_mem.IsReadable(vecSlot, 16)) return FailAddr("teams_vec_unreadable", out error);
            IntPtr vecBegin = _mem.ReadPtr(vecSlot);
            IntPtr vecEnd = _mem.ReadPtr(new IntPtr(teamContainerPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset));
            long span = vecEnd.ToInt64() - vecBegin.ToInt64();
            if (vecBegin == IntPtr.Zero || span < 8 || (span & 7L) != 0 || span > 64 * 8)
                return FailAddr("teams_vec_empty_or_invalid", out error);
            if (!_mem.IsReadable(vecBegin, 8)) return FailAddr("main_team_slot_unreadable", out error);
            IntPtr teamPtr = _mem.ReadPtr(vecBegin);
            if (teamPtr == IntPtr.Zero) return FailAddr("main_team_null", out error);
            fieldAddr = new IntPtr(teamPtr.ToInt64() + spec.Offset);
            return _mem.IsReadable(fieldAddr, spec.ByteWidth)
                ? true
                : FailAddr("main_team_field_unreadable", out error);
        }

        private static bool FailAddr(string reason, out string error)
        {
            error = reason;
            return false;
        }

        private int ReadExtendedRawValue(IntPtr addr, ExtendedRamFieldSpec spec)
        {
            switch (spec.ValueType)
            {
                case ExtendedRamValueType.SByte:
                    return (sbyte)_mem.ReadByte(addr);
                case ExtendedRamValueType.Byte:
                    return _mem.ReadByte(addr);
                case ExtendedRamValueType.Int16:
                    return _mem.ReadInt16(addr);
                case ExtendedRamValueType.UInt16:
                    return unchecked((ushort)_mem.ReadInt16(addr));
                case ExtendedRamValueType.Int32:
                    return _mem.ReadInt32(addr);
                case ExtendedRamValueType.BoolByte:
                    return _mem.ReadByte(addr) != 0 ? 1 : 0;
                case ExtendedRamValueType.BoolBit:
                    return (_mem.ReadByte(addr) & spec.BitMask) != 0 ? 1 : 0;
                default:
                    return 0;
            }
        }

        private void WriteExtendedRawValue(IntPtr addr, ExtendedRamFieldSpec spec, int clampedValue)
        {
            switch (spec.ValueType)
            {
                case ExtendedRamValueType.SByte:
                    _mem.WriteByte(addr, unchecked((byte)(sbyte)clampedValue));
                    break;
                case ExtendedRamValueType.Byte:
                    _mem.WriteByte(addr, (byte)(clampedValue & 0xFF));
                    break;
                case ExtendedRamValueType.Int16:
                    _mem.WriteInt16(addr, (short)clampedValue);
                    break;
                case ExtendedRamValueType.UInt16:
                    _mem.WriteInt16(addr, unchecked((short)(ushort)clampedValue));
                    break;
                case ExtendedRamValueType.Int32:
                    _mem.WriteInt32(addr, clampedValue);
                    break;
                case ExtendedRamValueType.BoolByte:
                    _mem.WriteByte(addr, clampedValue != 0 ? (byte)1 : (byte)0);
                    break;
                case ExtendedRamValueType.BoolBit:
                {
                    byte cur = _mem.ReadByte(addr);
                    byte next = clampedValue != 0
                        ? (byte)(cur | spec.BitMask)
                        : (byte)(cur & ~spec.BitMask);
                    _mem.WriteByte(addr, next);
                    break;
                }
            }
        }

        public bool TryWriteExtendedEntitySessionField(FieldRecord rec, string requestedRawValue, out RamWriteOutcome outcome)
        {
            outcome = default;
            var session = rec?.OwnerSession;
            if (session == null || session.IsDisposed || session.Uid <= 0)
            {
                outcome.FallbackReason = "non_person_or_disposed_session";
                return false;
            }

            ExtendedRamEntityKind kind;
            switch (session.Category)
            {
                case EntityCategory.Club: kind = ExtendedRamEntityKind.Club; break;
                case EntityCategory.Nation: kind = ExtendedRamEntityKind.Nation; break;
                case EntityCategory.Competition: kind = ExtendedRamEntityKind.Competition; break;
                default:
                    outcome.FallbackReason = "unsupported_entity_category";
                    return false;
            }

            if (!IsReady)
            {
                if (!_initCompleted) WarmupInBackground();
                outcome.FallbackReason = _circuitOpen ? ("circuit_open:" + CircuitReason) : "ram_engine_not_ready";
                return false;
            }

            if (!ExtendedRamFieldRegistry.TryResolveField(kind, rec.Name, out var spec))
            {
                outcome.FallbackReason = "unmapped_extended_field";
                return false;
            }

            if (spec.ReadOnly)
            {
                outcome.FallbackReason = "field_is_read_only";
                return false;
            }

            if (spec.ValueType == ExtendedRamValueType.Float32)
            {
                outcome.FallbackReason = "float_uses_ige_session_fallback";
                return false;
            }

            // Money/budget fields in IGE can be displayed in user currency (£/€/$) rather than native GBP;
            // only accelerate them in EntityEditor when live RAM int matches IGE pre-value identically!
            if (!RamFieldCodec.TryParseStrictInt(requestedRawValue, out int targetVal)
                || !RamFieldCodec.TryParseStrictInt(rec.Value, out int expectedPreVal))
            {
                outcome.FallbackReason = "non_integer_extended_value";
                return false;
            }

            if (!TryResolveEntityRecord(kind, session.DbIndex, session.Uid, out IntPtr recPtr, out _, out string resErr))
            {
                outcome.FallbackReason = resErr;
                return false;
            }

            if (!TryComputeExtendedFieldAddress(recPtr, IntPtr.Zero, spec, out IntPtr fieldAddr, out string addrErr))
            {
                outcome.FallbackReason = addrErr;
                return false;
            }

            int livePre = ReadExtendedRawValue(fieldAddr, spec);
            if (spec.ValueType == ExtendedRamValueType.BoolByte && _mem.ReadByte(fieldAddr) > 1)
            {
                outcome.FallbackReason = $"live_bool_byte_invalid({spec.Key}=0x{_mem.ReadByte(fieldAddr):X2})";
                return false;
            }
            if (!ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(spec, livePre))
            {
                outcome.FallbackReason = $"live_pre_value_out_of_sanity_domain({spec.Key}={livePre})";
                return false;
            }
            if (livePre != expectedPreVal)
            {
                // Live value doesn't match IGE snapshot (e.g., currency conversion or scale difference) -> safe IGE fallback!
                outcome.FallbackReason = $"extended_pre_mismatch({spec.Key}:ram={livePre},ige={expectedPreVal})";
                return false;
            }

            int clamped = ExtendedRamFieldRegistry.ClampValue(spec, targetVal);
            if (clamped == livePre)
            {
                string same = livePre.ToString(CultureInfo.InvariantCulture);
                outcome.Written = true;
                outcome.WrittenValue = same;
                outcome.DisplayValue = same;
                outcome.SpecKey = spec.Key;
                return true;
            }

            if (!_mem.IsWritable(fieldAddr, spec.ByteWidth))
            {
                outcome.FallbackReason = "target_page_not_writable";
                return false;
            }

            WriteExtendedRawValue(fieldAddr, spec, clamped);
            int livePost = ReadExtendedRawValue(fieldAddr, spec);
            if (livePost != clamped)
            {
                outcome.FallbackReason = $"extended_post_readback_mismatch({spec.Key})";
                return false;
            }

            Interlocked.Increment(ref _writesCount);
            string postStr = livePost.ToString(CultureInfo.InvariantCulture);
            rec.Value = postStr;
            rec.DisplayValue = postStr;
            outcome.Written = true;
            outcome.WrittenValue = postStr;
            outcome.DisplayValue = postStr;
            outcome.SpecKey = spec.Key;
            return true;
        }

        public ExtendedRamBatchSummary ExecuteExtendedEntityBatch(
            ExtendedRamEntityKind kind,
            List<ExtendedRamBatchRequestItem> items,
            bool readOnlyMode)
        {
            var sw = Stopwatch.StartNew();
            var summary = new ExtendedRamBatchSummary
            {
                EntityKind = ExtendedRamFieldRegistry.KindToString(kind),
                Total = items?.Count ?? 0
            };

            if (!_initCompleted) InitializeSync();
            if (!IsReady)
            {
                summary.Ok = false;
                summary.Error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_not_ready");
                summary.ElapsedMs = sw.ElapsedMilliseconds;
                return summary;
            }

            if (items == null || items.Count == 0)
            {
                summary.Ok = true;
                summary.ElapsedMs = sw.ElapsedMilliseconds;
                return summary;
            }

            var resolvedRecords = new Dictionary<long, (IntPtr recPtr, IntPtr apPtr, int dbIdx, string err)>();

            for (int i = 0; i < items.Count; i++)
            {
                var req = items[i];
                string mode = string.IsNullOrWhiteSpace(req.Mode) ? "set" : req.Mode.Trim().ToLowerInvariant();
                var res = new ExtendedRamBatchItemResult
                {
                    Key = string.IsNullOrEmpty(req.Key) ? $"item_{i}" : req.Key,
                    Uid = req.Uid,
                    DbIndex = req.DbIndex,
                    Field = req.Field ?? "",
                    Mode = mode
                };

                if (!ExtendedRamFieldRegistry.TryResolveField(kind, req.Field, out var spec))
                {
                    res.FallbackNeeded = true;
                    res.Error = $"unsupported_field({req.Field})";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                res.Field = spec.Key;
                bool isWrite = mode != "read";
                if (isWrite && spec.ReadOnly)
                {
                    res.FallbackNeeded = true;
                    res.Error = "field_is_read_only";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }
                if (isWrite && (readOnlyMode || _ramWritesDisabled))
                {
                    res.FallbackNeeded = true;
                    res.Error = readOnlyMode ? "read_only_mode" : "ram_writes_disabled";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // Resolve entity pointer once per UID inside batch
                long cacheKey = req.Uid > 0 ? req.Uid : -(long)(req.DbIndex + 1000000);
                if (!resolvedRecords.TryGetValue(cacheKey, out var cached))
                {
                    if (kind == ExtendedRamEntityKind.PersonExt)
                    {
                        int dIdx = req.DbIndex;
                        if (dIdx < 0 && req.Uid > 0)
                            TryFindPersonDbIdxByUid(req.Uid, out dIdx);
                        if (TryResolvePerson(dIdx, req.Uid, out var person, out string pErr))
                        {
                            if (TryResolveActualPersonSubObj(person, out IntPtr apPtr, out string apErr))
                                cached = (person.PersonPtr, apPtr, dIdx, "");
                            else
                                cached = (IntPtr.Zero, IntPtr.Zero, dIdx, apErr);
                        }
                        else
                        {
                            cached = (IntPtr.Zero, IntPtr.Zero, dIdx, pErr);
                        }
                    }
                    else
                    {
                        if (TryResolveEntityRecord(kind, req.DbIndex, req.Uid, out IntPtr rPtr, out int rIdx, out string rErr))
                            cached = (rPtr, IntPtr.Zero, rIdx, "");
                        else
                            cached = (IntPtr.Zero, IntPtr.Zero, req.DbIndex, rErr);
                    }
                    resolvedRecords[cacheKey] = cached;
                }

                res.DbIndex = cached.dbIdx;
                if (cached.recPtr == IntPtr.Zero)
                {
                    res.FallbackNeeded = true;
                    res.Error = string.IsNullOrEmpty(cached.err) ? "entity_not_resolved" : cached.err;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                if (!TryComputeExtendedFieldAddress(cached.recPtr, cached.apPtr, spec, out IntPtr fieldAddr, out string addrErr))
                {
                    res.FallbackNeeded = true;
                    res.Error = addrErr;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                if (spec.ValueType == ExtendedRamValueType.Float32)
                {
                    float liveFloatPre = Float32CodecHelper.Int32BitsToFloat(_mem.ReadInt32(fieldAddr));
                    string preFloatStr = Float32CodecHelper.FormatFloat(liveFloatPre);
                    res.PreviousValue = preFloatStr;

                    if (!isWrite)
                    {
                        res.Ok = true;
                        res.Value = preFloatStr;
                        summary.ReadCount++;
                        summary.Results.Add(res);
                        continue;
                    }

                    if (!Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(spec, liveFloatPre))
                    {
                        res.FallbackNeeded = true;
                        res.Error = $"live_float_pre_out_of_sanity_domain({spec.Key}={preFloatStr})";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }

                    string rawFloatVal = (req.Value ?? "").Trim();
                    if (!Float32CodecHelper.TryParseStrictFloat(rawFloatVal, out float reqFloatVal))
                    {
                        res.FallbackNeeded = true;
                        res.Error = $"invalid_float({rawFloatVal})";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }

                    float targetFloatVal;
                    switch (mode)
                    {
                        case "add": targetFloatVal = liveFloatPre + reqFloatVal; break;
                        case "enforce_min": targetFloatVal = liveFloatPre < reqFloatVal ? reqFloatVal : liveFloatPre; break;
                        case "enforce_max": targetFloatVal = liveFloatPre > reqFloatVal ? reqFloatVal : liveFloatPre; break;
                        default: targetFloatVal = reqFloatVal; break;
                    }

                    float clampedFloat = Float32CodecHelper.ClampFloat(spec, targetFloatVal);
                    if (Math.Abs(clampedFloat - liveFloatPre) < 0.005f)
                    {
                        res.Ok = true;
                        res.Skipped = true;
                        res.Value = preFloatStr;
                        summary.Skipped++;
                        summary.Results.Add(res);
                        continue;
                    }

                    if (!_mem.IsWritable(fieldAddr, spec.ByteWidth))
                    {
                        res.FallbackNeeded = true;
                        res.Error = "target_page_not_writable";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }

                    _mem.WriteInt32(fieldAddr, Float32CodecHelper.FloatToInt32Bits(clampedFloat));
                    float liveFloatPost = Float32CodecHelper.Int32BitsToFloat(_mem.ReadInt32(fieldAddr));
                    if (Math.Abs(liveFloatPost - clampedFloat) > 0.05f)
                    {
                        res.FallbackNeeded = true;
                        res.Error = $"post_float_readback_mismatch(got={Float32CodecHelper.FormatFloat(liveFloatPost)},exp={Float32CodecHelper.FormatFloat(clampedFloat)})";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }

                    Interlocked.Increment(ref _writesCount);
                    res.Ok = true;
                    res.Written = true;
                    res.Value = Float32CodecHelper.FormatFloat(liveFloatPost);
                    summary.Applied++;
                    summary.Results.Add(res);
                    continue;
                }

                int livePre = ReadExtendedRawValue(fieldAddr, spec);
                string preStr = livePre.ToString(CultureInfo.InvariantCulture);
                res.PreviousValue = preStr;

                if (!isWrite)
                {
                    res.Ok = true;
                    res.Value = preStr;
                    summary.ReadCount++;
                    summary.Results.Add(res);
                    continue;
                }

                // Hard Pre-Write Domain Sanity Gate: NEVER overwrite unexpected bytes (e.g. pointer bytes across future FM patches)
                if (spec.ValueType == ExtendedRamValueType.BoolByte && _mem.ReadByte(fieldAddr) > 1)
                {
                    res.FallbackNeeded = true;
                    res.Error = $"live_bool_byte_invalid({spec.Key}=0x{_mem.ReadByte(fieldAddr):X2})";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }
                if (!ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(spec, livePre))
                {
                    res.FallbackNeeded = true;
                    res.Error = $"live_pre_value_out_of_sanity_domain({spec.Key}={livePre})";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // Parse requested numeric/bool value
                int reqVal;
                string rawVal = (req.Value ?? "").Trim();
                if (spec.ValueType == ExtendedRamValueType.BoolByte || spec.ValueType == ExtendedRamValueType.BoolBit)
                {
                    if (rawVal.Equals("true", StringComparison.OrdinalIgnoreCase) || rawVal == "1" || rawVal.Equals("yes", StringComparison.OrdinalIgnoreCase))
                        reqVal = 1;
                    else if (rawVal.Equals("false", StringComparison.OrdinalIgnoreCase) || rawVal == "0" || rawVal.Equals("no", StringComparison.OrdinalIgnoreCase))
                        reqVal = 0;
                    else
                    {
                        res.FallbackNeeded = true;
                        res.Error = $"invalid_bool({rawVal})";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }
                }
                else if (!RamFieldCodec.TryParseStrictInt(rawVal, out reqVal))
                {
                    res.FallbackNeeded = true;
                    res.Error = $"invalid_integer({rawVal})";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                int targetVal;
                switch (mode)
                {
                    case "add":
                    {
                        long sum = (long)livePre + reqVal;
                        targetVal = sum < int.MinValue ? int.MinValue : (sum > int.MaxValue ? int.MaxValue : (int)sum);
                        break;
                    }
                    case "enforce_min":
                        targetVal = livePre < reqVal ? reqVal : livePre;
                        break;
                    case "enforce_max":
                        targetVal = livePre > reqVal ? reqVal : livePre;
                        break;
                    default:
                        targetVal = reqVal;
                        break;
                }

                int clampedTarget = ExtendedRamFieldRegistry.ClampValue(spec, targetVal);
                if (clampedTarget == livePre)
                {
                    res.Ok = true;
                    res.Skipped = true;
                    res.Value = preStr;
                    summary.Skipped++;
                    summary.Results.Add(res);
                    continue;
                }

                if (!_mem.IsWritable(fieldAddr, spec.ByteWidth))
                {
                    res.FallbackNeeded = true;
                    res.Error = "target_page_not_writable";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                WriteExtendedRawValue(fieldAddr, spec, clampedTarget);
                int livePost = ReadExtendedRawValue(fieldAddr, spec);
                if (livePost != clampedTarget)
                {
                    res.FallbackNeeded = true;
                    res.Error = $"post_readback_mismatch(got={livePost},exp={clampedTarget})";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                Interlocked.Increment(ref _writesCount);
                if ((kind == ExtendedRamEntityKind.Stadium && spec.Key == "capacity")
                    || (kind == ExtendedRamEntityKind.Competition && spec.Key == "reputation"))
                {
                    lock (_extNameIndexLock) { _extNameIndices.Remove(kind); }
                }
                res.Ok = true;
                res.Written = true;
                res.Value = livePost.ToString(CultureInfo.InvariantCulture);
                summary.Applied++;
                summary.Results.Add(res);
            }

            sw.Stop();
            summary.ElapsedMs = sw.ElapsedMilliseconds;
            summary.Ok = summary.FallbackNeeded == 0 || summary.Applied > 0 || summary.ReadCount > 0 || summary.Skipped > 0;
            return summary;
        }

        public string BuildExtendedTablesStatusJson()
        {
            if (!_initCompleted) InitializeSync();

            int peopleCount = IsReady ? TryGetPeopleCount() : 0;
            int clubCount = IsReady ? TryGetEntityCount(ExtendedRamEntityKind.Club) : 0;
            int nationCount = IsReady ? TryGetEntityCount(ExtendedRamEntityKind.Nation) : 0;
            int stadiumCount = IsReady ? TryGetEntityCount(ExtendedRamEntityKind.Stadium) : 0;
            int compCount = IsReady ? TryGetEntityCount(ExtendedRamEntityKind.Competition) : 0;

            var sb = new StringBuilder(1024);
            sb.Append("{");
            sb.Append($"\"ok\":{(IsReady ? "true" : "false")},");
            sb.Append($"\"ready\":{(IsReady ? "true" : "false")},");
            sb.Append($"\"ramWritesDisabled\":{(_ramWritesDisabled ? "true" : "false")},");
            sb.Append($"\"circuitOpen\":{(IsCircuitOpen ? "true" : "false")},");
            sb.Append($"\"resolutionMs\":{MiniJson.Num(_layout?.ResolutionMs ?? 0)},");
            sb.Append($"\"writes\":{MiniJson.Num(WritesCount)},");
            sb.Append("\"tables\":{");
            sb.Append($"\"person\":{{\"ready\":{(peopleCount > 0 ? "true" : "false")},\"count\":{MiniJson.Num(peopleCount)},\"tableOffset\":{MiniJson.Num(_layout?.PersonTableOffset ?? -1)},\"vecOffset\":{MiniJson.Num(_layout?.PersonTableVecOffset ?? 0)}}},");
            sb.Append($"\"club\":{{\"ready\":{((_layout?.HasClubTable ?? false) && clubCount > 0 ? "true" : "false")},\"count\":{MiniJson.Num(clubCount)},\"tableOffset\":{MiniJson.Num(_layout?.ClubTableOffset ?? -1)},\"vecOffset\":{MiniJson.Num(_layout?.ClubTableVecOffset ?? 0)}}},");
            sb.Append($"\"nation\":{{\"ready\":{((_layout?.HasNationTable ?? false) && nationCount > 0 ? "true" : "false")},\"count\":{MiniJson.Num(nationCount)},\"tableOffset\":{MiniJson.Num(_layout?.NationTableOffset ?? -1)},\"vecOffset\":{MiniJson.Num(_layout?.NationTableVecOffset ?? 0)}}},");
            sb.Append($"\"stadium\":{{\"ready\":{((_layout?.HasStadiumTable ?? false) && stadiumCount > 0 ? "true" : "false")},\"count\":{MiniJson.Num(stadiumCount)},\"tableOffset\":{MiniJson.Num(_layout?.StadiumTableOffset ?? -1)},\"vecOffset\":{MiniJson.Num(_layout?.StadiumTableVecOffset ?? 0)}}},");
            sb.Append($"\"competition\":{{\"ready\":{((_layout?.HasCompTable ?? false) && compCount > 0 ? "true" : "false")},\"count\":{MiniJson.Num(compCount)},\"tableOffset\":{MiniJson.Num(_layout?.CompTableOffset ?? -1)},\"vecOffset\":{MiniJson.Num(_layout?.CompTableVecOffset ?? 0)}}}");
            sb.Append("},");
            sb.Append("\"supportedFields\":{");
            AppendFieldList(sb, "club", ExtendedRamEntityKind.Club, false);
            AppendFieldList(sb, "nation", ExtendedRamEntityKind.Nation, true);
            AppendFieldList(sb, "stadium", ExtendedRamEntityKind.Stadium, true);
            AppendFieldList(sb, "competition", ExtendedRamEntityKind.Competition, true);
            AppendFieldList(sb, "person_ext", ExtendedRamEntityKind.PersonExt, true);
            sb.Append("},");
            sb.Append($"\"error\":{MiniJson.Esc(_layout?.Error ?? "")}");
            sb.Append("}");
            return sb.ToString();
        }

        private static void AppendFieldList(StringBuilder sb, string jsonKey, ExtendedRamEntityKind kind, bool leadingComma)
        {
            if (leadingComma) sb.Append(",");
            sb.Append($"{MiniJson.Esc(jsonKey)}:[");
            var list = ExtendedRamFieldRegistry.GetCanonicalFields(kind);
            for (int i = 0; i < list.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(list[i].Key));
            }
            sb.Append("]");
        }

        public static string SerializeExtendedBatchJson(ExtendedRamBatchSummary summary)
        {
            if (summary == null)
                return "{\"ok\":false,\"engine\":\"ram\",\"error\":\"null_summary\",\"results\":[]}";

            var sb = new StringBuilder(256 + (summary.Results?.Count ?? 0) * 140);
            sb.Append("{");
            sb.Append($"\"ok\":{(summary.Ok ? "true" : "false")},");
            sb.Append("\"engine\":\"ram\",");
            sb.Append($"\"entityKind\":{MiniJson.Esc(summary.EntityKind ?? "")},");
            sb.Append($"\"readCount\":{MiniJson.Num(summary.ReadCount)},");
            sb.Append($"\"applied\":{MiniJson.Num(summary.Applied)},");
            sb.Append($"\"skipped\":{MiniJson.Num(summary.Skipped)},");
            sb.Append($"\"fallbackNeeded\":{MiniJson.Num(summary.FallbackNeeded)},");
            sb.Append($"\"total\":{MiniJson.Num(summary.Total)},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(summary.ElapsedMs)},");
            sb.Append($"\"error\":{MiniJson.Esc(summary.Error ?? "")},");
            sb.Append("\"results\":[");
            if (summary.Results != null)
            {
                for (int i = 0; i < summary.Results.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var r = summary.Results[i];
                    sb.Append("{");
                    sb.Append($"\"key\":{MiniJson.Esc(r.Key ?? "")},");
                    sb.Append($"\"uid\":{MiniJson.Num(r.Uid)},");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(r.DbIndex)},");
                    sb.Append($"\"field\":{MiniJson.Esc(r.Field ?? "")},");
                    sb.Append($"\"mode\":{MiniJson.Esc(r.Mode ?? "")},");
                    sb.Append($"\"ok\":{(r.Ok ? "true" : "false")},");
                    sb.Append($"\"written\":{(r.Written ? "true" : "false")},");
                    sb.Append($"\"skipped\":{(r.Skipped ? "true" : "false")},");
                    sb.Append($"\"fallbackNeeded\":{(r.FallbackNeeded ? "true" : "false")},");
                    sb.Append($"\"previousValue\":{MiniJson.Esc(r.PreviousValue ?? "")},");
                    sb.Append($"\"value\":{MiniJson.Esc(r.Value ?? "")},");
                    sb.Append($"\"error\":{MiniJson.Esc(r.Error ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        internal sealed class RamEntitySearchHit
        {
            public long Uid;
            public int DbIndex;
            public string Name = "";
            public string FoldedName = "";
            public int Metric; // Stadium: capacity; Competition: reputation
        }

        private sealed class RamEntityNameIndex
        {
            public IntPtr BeginPtr;
            public int Count;
            public List<RamEntitySearchHit> Entries;
        }

        private readonly object _extNameIndexLock = new object();
        private readonly Dictionary<ExtendedRamEntityKind, RamEntityNameIndex> _extNameIndices =
            new Dictionary<ExtendedRamEntityKind, RamEntityNameIndex>();

        public void InvalidateExtendedCaches()
        {
            lock (_extUidCacheLock) { _extUidCaches.Clear(); }
            lock (_extNameIndexLock) { _extNameIndices.Clear(); }
        }

        internal static bool TryReadSiCoreString(ILiveRamAccessor mem, IntPtr strFieldAddr, byte[] scratchBuf, out string text)
        {
            text = "";
            if (mem == null || strFieldAddr == IntPtr.Zero || scratchBuf == null || scratchBuf.Length < 4) return false;
            if (!mem.IsReadable(strFieldAddr, 8)) return false;
            IntPtr strPtr = mem.ReadPtr(strFieldAddr);
            if (strPtr == IntPtr.Zero) return false;

            long ptrVal = strPtr.ToInt64();
            if (ptrVal < 0x10000L) return false;
            IntPtr headerPtr = new IntPtr(ptrVal - 4L);
            if (!mem.IsReadable(headerPtr, 8)) return false;

            int refCount = mem.ReadInt32(headerPtr);
            if (refCount < 1 || refCount > 50_000_000) return false;

            int byteLen = mem.ReadInt32(strPtr);
            if (byteLen < 1 || byteLen > scratchBuf.Length) return false;

            IntPtr dataPtr = new IntPtr(ptrVal + 4L);
            if (!mem.IsReadable(dataPtr, byteLen + 1)) return false;
            if (mem.ReadByte(new IntPtr(ptrVal + 4L + byteLen)) != 0) return false;

            for (int i = 0; i < byteLen; i++)
                scratchBuf[i] = mem.ReadByte(new IntPtr(ptrVal + 4L + i));

            text = Encoding.UTF8.GetString(scratchBuf, 0, byteLen).Trim();
            return text.Length > 0;
        }

        private static string FoldSearchText(string input)
        {
            if (string.IsNullOrEmpty(input)) return "";
            var sb = new StringBuilder(input.Length);
            for (int i = 0; i < input.Length; i++)
            {
                char c = char.ToLowerInvariant(input[i]);
                switch (c)
                {
                    case 'á': case 'à': case 'ả': case 'ã': case 'ạ':
                    case 'ă': case 'ắ': case 'ằ': case 'ẳ': case 'ẵ': case 'ặ':
                    case 'â': case 'ấ': case 'ầ': case 'ẩ': case 'ẫ': case 'ậ':
                    case 'ä': case 'å': sb.Append('a'); break;
                    case 'đ': sb.Append('d'); break;
                    case 'é': case 'è': case 'ẻ': case 'ẽ': case 'ẹ':
                    case 'ê': case 'ế': case 'ề': case 'ể': case 'ễ': case 'ệ':
                    case 'ë': sb.Append('e'); break;
                    case 'í': case 'ì': case 'ỉ': case 'ĩ': case 'ị':
                    case 'î': case 'ï': sb.Append('i'); break;
                    case 'ó': case 'ò': case 'ỏ': case 'õ': case 'ọ':
                    case 'ô': case 'ố': case 'ồ': case 'ổ': case 'ỗ': case 'ộ':
                    case 'ơ': case 'ớ': case 'ờ': case 'ở': case 'ỡ': case 'ợ':
                    case 'ö': case 'ø': sb.Append('o'); break;
                    case 'ú': case 'ù': case 'ủ': case 'ũ': case 'ụ':
                    case 'ư': case 'ứ': case 'ừ': case 'ử': case 'ữ': case 'ự':
                    case 'û': case 'ü': sb.Append('u'); break;
                    case 'ý': case 'ỳ': case 'ỷ': case 'ỹ': case 'ỵ':
                    case 'ÿ': sb.Append('y'); break;
                    case 'ñ': sb.Append('n'); break;
                    case 'ç': case 'ć': case 'č': sb.Append('c'); break;
                    case 'ş': case 'š': sb.Append('s'); break;
                    case 'ž': sb.Append('z'); break;
                    case 'ł': sb.Append('l'); break;
                    default: sb.Append(c); break;
                }
            }
            return sb.ToString();
        }

        internal bool TrySearchEntitiesInRam(
            ExtendedRamEntityKind kind,
            string query,
            int limit,
            out List<RamEntitySearchHit> hits,
            out long elapsedMs,
            out string error)
        {
            var sw = Stopwatch.StartNew();
            hits = new List<RamEntitySearchHit>();
            error = "";
            elapsedMs = 0;

            if (kind != ExtendedRamEntityKind.Stadium && kind != ExtendedRamEntityKind.Competition)
            {
                error = $"ram_name_search_unsupported({ExtendedRamFieldRegistry.KindToString(kind)})";
                elapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if (!_initCompleted) InitializeSync();
            if (!TryGetEntityVector(kind, out IntPtr beginPtr, out int count, out error))
            {
                elapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            List<RamEntitySearchHit> entries = null;
            lock (_extNameIndexLock)
            {
                if (_extNameIndices.TryGetValue(kind, out var existing)
                    && existing.Entries != null
                    && existing.BeginPtr == beginPtr
                    && existing.Count == count)
                {
                    entries = existing.Entries;
                }
            }

            if (entries == null)
            {
                var fastMem = new RamReadRegionCache(_mem);
                entries = new List<RamEntitySearchHit>(Math.Min(count, 32768));
                byte[] strBuf = new byte[256];
                long baseAddr = beginPtr.ToInt64();
                int metricOff = kind == ExtendedRamEntityKind.Stadium ? 0x7C : 0x188;
                bool metricInt32 = kind == ExtendedRamEntityKind.Stadium;
                int minRecBytes = kind == ExtendedRamEntityKind.Stadium ? 0x80 : 0x18A;

                for (int i = 0; i < count; i++)
                {
                    IntPtr slot = new IntPtr(baseAddr + (long)i * 8L);
                    if (!fastMem.IsReadable(slot, 8)) continue;
                    IntPtr recPtr = fastMem.ReadPtr(slot);
                    if (recPtr == IntPtr.Zero || !fastMem.IsReadable(recPtr, minRecBytes)) continue;
                    int recDbIdx = fastMem.ReadInt32(new IntPtr(recPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                    if (recDbIdx != i) continue;
                    long recUid = fastMem.ReadUInt32(new IntPtr(recPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                    if (recUid <= 0) continue;

                    if (!TryReadSiCoreString(fastMem, new IntPtr(recPtr.ToInt64() + ExtendedRamFieldRegistry.EntityNameStringPtrOffset), strBuf, out string name))
                        continue;

                    int metric = metricInt32
                        ? fastMem.ReadInt32(new IntPtr(recPtr.ToInt64() + metricOff))
                        : fastMem.ReadInt16(new IntPtr(recPtr.ToInt64() + metricOff));
                    if (metric < 0) metric = 0;

                    entries.Add(new RamEntitySearchHit
                    {
                        Uid = recUid,
                        DbIndex = i,
                        Name = name,
                        FoldedName = FoldSearchText(name),
                        Metric = metric
                    });
                }

                // Sort descending by primary metric (Stadium capacity / Comp reputation) so top matches surface first!
                entries.Sort((a, b) =>
                {
                    int cmp = b.Metric.CompareTo(a.Metric);
                    return cmp != 0 ? cmp : a.DbIndex.CompareTo(b.DbIndex);
                });

                lock (_extNameIndexLock)
                {
                    _extNameIndices[kind] = new RamEntityNameIndex
                    {
                        BeginPtr = beginPtr,
                        Count = count,
                        Entries = entries
                    };
                }
            }

            limit = Math.Max(1, Math.Min(limit, 100));
            string qTrim = (query ?? "").Trim();
            if (string.IsNullOrEmpty(qTrim))
            {
                int take = Math.Min(limit, entries.Count);
                for (int i = 0; i < take; i++) hits.Add(entries[i]);
            }
            else
            {
                string qFold = FoldSearchText(qTrim);
                bool hasExactNum = long.TryParse(qTrim, NumberStyles.Integer, CultureInfo.InvariantCulture, out long numQuery);
                var exactOrPrefix = new List<RamEntitySearchHit>(limit);
                var contains = new List<RamEntitySearchHit>(limit);

                for (int i = 0; i < entries.Count; i++)
                {
                    var e = entries[i];
                    if (hasExactNum && (e.Uid == numQuery || e.DbIndex == numQuery))
                    {
                        exactOrPrefix.Add(e);
                        if (exactOrPrefix.Count >= limit) break;
                        continue;
                    }
                    int pos = e.FoldedName.IndexOf(qFold, StringComparison.Ordinal);
                    if (pos == 0)
                    {
                        if (exactOrPrefix.Count < limit) exactOrPrefix.Add(e);
                    }
                    else if (pos > 0)
                    {
                        if (contains.Count < limit) contains.Add(e);
                    }
                    if (exactOrPrefix.Count >= limit) break;
                }

                for (int i = 0; i < exactOrPrefix.Count && hits.Count < limit; i++) hits.Add(exactOrPrefix[i]);
                for (int i = 0; i < contains.Count && hits.Count < limit; i++) hits.Add(contains[i]);
            }

            sw.Stop();
            elapsedMs = sw.ElapsedMilliseconds;
            return true;
        }

        // ==================== Stadium 8-Stands Detail & Mutation ====================
        public RamStadiumDetailResult ReadStadiumDetail(long uid, int dbIndex = -1)
        {
            var res = new RamStadiumDetailResult { Uid = uid, DbIndex = dbIndex };
            if (!_initCompleted) InitializeSync();
            if (!IsReady)
            {
                res.Error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_not_ready");
                return res;
            }

            if (!TryResolveEntityRecord(ExtendedRamEntityKind.Stadium, dbIndex, uid, out IntPtr stadPtr, out int rDbIdx, out string resErr))
            {
                res.Error = resErr;
                return res;
            }

            if (!_mem.IsReadable(stadPtr, 0xC0))
            {
                res.Error = "stadium_record_unreadable";
                return res;
            }

            long baseAddr = stadPtr.ToInt64();
            res.DbIndex = rDbIdx;
            res.Uid = _mem.ReadUInt32(new IntPtr(baseAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));

            byte[] nameBuf = new byte[256];
            if (TryReadSiCoreString(_mem, new IntPtr(baseAddr + ExtendedRamFieldRegistry.EntityNameStringPtrOffset), nameBuf, out string stadName))
                res.Name = stadName;

            res.Capacity = _mem.ReadInt32(new IntPtr(baseAddr + 0x7C));
            res.SeatingCapacity = _mem.ReadInt32(new IntPtr(baseAddr + 0x80));
            res.UsedCapacity = _mem.ReadInt32(new IntPtr(baseAddr + 0x84));
            res.ExpansionCapacity = _mem.ReadInt32(new IntPtr(baseAddr + 0x8C));
            byte flagsB6 = _mem.ReadByte(new IntPtr(baseAddr + 0xB6));
            res.Covered = (flagsB6 & 0x01) != 0;
            res.UndersoilHeating = (flagsB6 & 0x02) != 0;
            res.RetractableRoof = (flagsB6 & 0x40) != 0;

            res.PitchLengthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0x98));
            res.PitchWidthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0x9A));
            res.IntlLengthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0x9C));
            res.IntlWidthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0x9E));
            res.MinLengthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0xA0));
            res.MinWidthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0xA2));
            res.MaxLengthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0xA4));
            res.MaxWidthDm = _mem.ReadInt16(new IntPtr(baseAddr + 0xA6));
            res.PitchCondition = _mem.ReadInt16(new IntPtr(baseAddr + 0xA8));
            res.Decay = (sbyte)_mem.ReadByte(new IntPtr(baseAddr + 0xAA));

            IntPtr sideListPtr = _mem.ReadPtr(new IntPtr(baseAddr + ExtendedRamFieldRegistry.StadiumSideListPtrOffset));
            bool populated = sideListPtr != IntPtr.Zero
                && _mem.IsReadable(sideListPtr, StadiumStandHelper.SideListSizeBytes)
                && (_mem.ReadByte(new IntPtr(sideListPtr.ToInt64() + StadiumStandHelper.SideListPopulatedFlagOffset)) & 0x01) != 0;

            if (populated)
            {
                bool allSane = true;
                var parsed = new List<RamStadiumStandInfo>(StadiumStandHelper.StandCount);
                for (int i = 0; i < StadiumStandHelper.StandCount; i++)
                {
                    long eAddr = sideListPtr.ToInt64() + (long)i * StadiumStandHelper.StandStrideBytes;
                    int cap = _mem.ReadInt32(new IntPtr(eAddr + 0x00));
                    ushort age = unchecked((ushort)_mem.ReadInt16(new IntPtr(eAddr + 0x04)));
                    sbyte cond = (sbyte)_mem.ReadByte(new IntPtr(eAddr + 0x06));
                    byte rawFlags = _mem.ReadByte(new IntPtr(eAddr + 0x07));

                    if (!StadiumStandHelper.IsStandPreValueSane(cap, cond))
                    {
                        allSane = false;
                        break;
                    }

                    parsed.Add(new RamStadiumStandInfo
                    {
                        Index = i,
                        Id = StadiumStandHelper.GetStandId(i),
                        Label = StadiumStandHelper.GetStandLabel(i),
                        Capacity = cap,
                        Age = age,
                        Condition = cond,
                        Exists = (rawFlags & StadiumStandHelper.FlagExists) != 0,
                        IsSeated = (rawFlags & StadiumStandHelper.FlagSeats) != 0,
                        InUse = (rawFlags & StadiumStandHelper.FlagNotInUse) == 0, // inverted!
                        HasTunnel = (rawFlags & StadiumStandHelper.FlagTunnel) != 0,
                        HasRoof = (rawFlags & StadiumStandHelper.FlagRoof) != 0,
                        RawFlags = rawFlags,
                        Editable = true
                    });
                }

                if (allSane)
                {
                    res.HasStandsData = true;
                    res.Stands = parsed;
                }
            }

            if (!res.HasStandsData)
            {
                // Stadium has not lazily allocated STADIUM_SIDE_LIST yet -> return read-only placeholder blocks
                for (int i = 0; i < StadiumStandHelper.StandCount; i++)
                {
                    res.Stands.Add(new RamStadiumStandInfo
                    {
                        Index = i,
                        Id = StadiumStandHelper.GetStandId(i),
                        Label = StadiumStandHelper.GetStandLabel(i),
                        Capacity = 0,
                        HasRoof = res.Covered,
                        IsSeated = res.SeatingCapacity >= res.Capacity && res.Capacity > 0,
                        HasTunnel = false,
                        Exists = false,
                        InUse = false,
                        Editable = false
                    });
                }
            }

            res.Ok = true;
            return res;
        }

        public bool WriteStadiumStands(
            long uid,
            int dbIndex,
            List<StadiumStandUpdate> updates,
            bool syncTotalCapacity,
            bool readOnlyMode,
            out int applied,
            out int skipped,
            out string error)
        {
            applied = 0;
            skipped = 0;
            error = "";

            if (readOnlyMode || _ramWritesDisabled)
            {
                error = readOnlyMode ? "read_only_mode" : "ram_writes_disabled";
                return false;
            }
            if (updates == null || updates.Count == 0)
            {
                error = "no_stand_updates";
                return false;
            }
            if (!_initCompleted) InitializeSync();
            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_not_ready");
                return false;
            }

            if (!TryResolveEntityRecord(ExtendedRamEntityKind.Stadium, dbIndex, uid, out IntPtr stadPtr, out _, out string resErr))
            {
                error = resErr;
                return false;
            }

            IntPtr sideListPtr = _mem.ReadPtr(new IntPtr(stadPtr.ToInt64() + ExtendedRamFieldRegistry.StadiumSideListPtrOffset));
            if (sideListPtr == IntPtr.Zero
                || !_mem.IsReadable(sideListPtr, StadiumStandHelper.SideListSizeBytes)
                || (_mem.ReadByte(new IntPtr(sideListPtr.ToInt64() + StadiumStandHelper.SideListPopulatedFlagOffset)) & 0x01) == 0)
            {
                error = "stadium_stands_not_allocated";
                return false;
            }

            if (!_mem.IsWritable(sideListPtr, StadiumStandHelper.SideListSizeBytes))
            {
                error = "stadium_stands_not_writable";
                return false;
            }

            for (int i = 0; i < updates.Count; i++)
            {
                var u = updates[i];
                if (u == null || u.Index < 0 || u.Index >= StadiumStandHelper.StandCount) continue;

                long eAddr = sideListPtr.ToInt64() + (long)u.Index * StadiumStandHelper.StandStrideBytes;
                int liveCap = _mem.ReadInt32(new IntPtr(eAddr + 0x00));
                sbyte liveCond = (sbyte)_mem.ReadByte(new IntPtr(eAddr + 0x06));
                byte liveFlags = _mem.ReadByte(new IntPtr(eAddr + 0x07));

                if (!StadiumStandHelper.IsStandPreValueSane(liveCap, liveCond))
                {
                    error = $"stand_{u.Index}_pre_sanity_failed(cap={liveCap},cond={liveCond})";
                    return false;
                }

                int nextCap = u.Capacity.HasValue
                    ? Math.Max(0, Math.Min(150_000, u.Capacity.Value))
                    : liveCap;
                byte nextFlags = StadiumStandHelper.ApplyStandFlagPatch(liveFlags, u.HasRoof, u.IsSeated, u.HasTunnel, u.Capacity);

                if (nextCap == liveCap && nextFlags == liveFlags)
                {
                    skipped++;
                    continue;
                }

                if (nextCap != liveCap)
                {
                    _mem.WriteInt32(new IntPtr(eAddr + 0x00), nextCap);
                    int postCap = _mem.ReadInt32(new IntPtr(eAddr + 0x00));
                    if (postCap != nextCap)
                    {
                        error = $"stand_{u.Index}_capacity_readback_mismatch";
                        return false;
                    }
                }

                if (nextFlags != liveFlags)
                {
                    _mem.WriteByte(new IntPtr(eAddr + 0x07), nextFlags);
                    byte postFlags = _mem.ReadByte(new IntPtr(eAddr + 0x07));
                    if (postFlags != nextFlags)
                    {
                        error = $"stand_{u.Index}_flags_readback_mismatch";
                        return false;
                    }
                }

                Interlocked.Increment(ref _writesCount);
                applied++;
            }

            if (syncTotalCapacity && applied > 0 && _mem.IsWritable(new IntPtr(stadPtr.ToInt64() + 0x7C), 8))
            {
                int totalCap = 0;
                int totalSeated = 0;
                for (int i = 0; i < StadiumStandHelper.StandCount; i++)
                {
                    long eAddr = sideListPtr.ToInt64() + (long)i * StadiumStandHelper.StandStrideBytes;
                    int cap = _mem.ReadInt32(new IntPtr(eAddr + 0x00));
                    byte fl = _mem.ReadByte(new IntPtr(eAddr + 0x07));
                    if (cap > 0 && (fl & StadiumStandHelper.FlagNotInUse) == 0)
                    {
                        totalCap += cap;
                        if ((fl & StadiumStandHelper.FlagSeats) != 0)
                            totalSeated += cap;
                    }
                }
                if (totalCap > 0 && totalCap <= 250_000)
                {
                    _mem.WriteInt32(new IntPtr(stadPtr.ToInt64() + 0x7C), totalCap);
                    _mem.WriteInt32(new IntPtr(stadPtr.ToInt64() + 0x80), Math.Min(totalCap, totalSeated));
                    lock (_extNameIndexLock) { _extNameIndices.Remove(ExtendedRamEntityKind.Stadium); }
                }
            }

            return true;
        }

        // ==================== Any-Club Teams & Squad RAM Reader + Actions ====================
        private IntPtr TryFindOppositeGenderClubPtr(IntPtr clubPtr)
        {
            if (clubPtr == IntPtr.Zero) return IntPtr.Zero;
            IntPtr vecSlot = new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.ClubAffiliatesVecBeginOffset);
            if (!_mem.IsReadable(vecSlot, 16)) return IntPtr.Zero;
            IntPtr begin = _mem.ReadPtr(vecSlot);
            IntPtr end = _mem.ReadPtr(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.ClubAffiliatesVecEndOffset));
            long span = end.ToInt64() - begin.ToInt64();
            if (begin == IntPtr.Zero || span < 8 || (span & 7L) != 0 || span > 64 * 8) return IntPtr.Zero;

            int count = (int)(span / 8L);
            for (int i = 0; i < count; i++)
            {
                IntPtr slot = new IntPtr(begin.ToInt64() + (long)i * 8L);
                if (!_mem.IsReadable(slot, 8)) continue;
                IntPtr linkPtr = _mem.ReadPtr(slot);
                if (linkPtr == IntPtr.Zero || !_mem.IsReadable(linkPtr, 0x34)) continue;
                byte linkType = _mem.ReadByte(new IntPtr(linkPtr.ToInt64() + 0x30));
                if (linkType != 0x19) continue; // 0x19 = opposite-gender affiliate link

                IntPtr clubA = _mem.ReadPtr(new IntPtr(linkPtr.ToInt64() + 0x08));
                IntPtr clubB = _mem.ReadPtr(new IntPtr(linkPtr.ToInt64() + 0x10));
                IntPtr other = clubA == clubPtr ? clubB : (clubB == clubPtr ? clubA : IntPtr.Zero);
                if (other != IntPtr.Zero
                    && other != clubPtr
                    && _mem.IsReadable(other, 0x30)
                    && (_layout == null || _layout.ClubTypeDescRva == 0 || TryVerifyObjectRtti(other, _layout.ClubTypeDescRva)))
                {
                    return other;
                }
            }
            return IntPtr.Zero;
        }

        private int? TryReadPlayerTacticalFamiliarityPct(IntPtr fullPlayerPtr)
        {
            if (fullPlayerPtr == IntPtr.Zero) return null;
            IntPtr famSlot = new IntPtr(fullPlayerPtr.ToInt64() + 0x100);
            if (!_mem.IsReadable(famSlot, 8)) return null;
            IntPtr famPtr = _mem.ReadPtr(famSlot);
            if (famPtr == IntPtr.Zero || !_mem.IsReadable(famPtr, 0xE0)) return null;

            IntPtr formBegin = _mem.ReadPtr(new IntPtr(famPtr.ToInt64() + 0xC0));
            IntPtr formEnd = _mem.ReadPtr(new IntPtr(famPtr.ToInt64() + 0xC8));
            long span = formEnd.ToInt64() - formBegin.ToInt64();
            if (formBegin == IntPtr.Zero || span < 4 || (span & 3L) != 0 || span > 32 * 4) return null;
            if (!_mem.IsReadable(formBegin, (int)span)) return null;

            int cnt = (int)(span / 4L);
            int maxRaw = -1;
            for (int i = 0; i < cnt; i++)
            {
                uint packed = _mem.ReadUInt32(new IntPtr(formBegin.ToInt64() + (long)i * 4L));
                int raw = (int)(packed & 0x3FFFu);
                if (raw > 10000) return null; // sanity reject
                if (raw > maxRaw) maxRaw = raw;
            }
            if (maxRaw < 0) return null;
            return Math.Max(0, Math.Min(100, (maxRaw + 50) / 100));
        }

        private bool TryVerifyPersonTablePointer(
            IntPtr candPtr,
            IntPtr personVecBegin,
            int personVecCount,
            out int dbIdx,
            out long uid)
        {
            dbIdx = -1;
            uid = 0;
            if (candPtr == IntPtr.Zero || personVecBegin == IntPtr.Zero || personVecCount <= 0)
                return false;
            if (!_mem.IsReadable(candPtr, 0x20))
                return false;

            int d = _mem.ReadInt32(new IntPtr(candPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
            long u = _mem.ReadUInt32(new IntPtr(candPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
            if (d < 0 || d >= personVecCount || u <= 0 || u > int.MaxValue)
                return false;

            IntPtr tableSlot = new IntPtr(personVecBegin.ToInt64() + (long)d * 8L);
            if (!_mem.IsReadable(tableSlot, 8))
                return false;
            if (_mem.ReadPtr(tableSlot) != candPtr)
                return false;

            dbIdx = d;
            uid = u;
            return true;
        }

        internal bool TryResolveTeamPlayerPointer(
            IntPtr rawPtr,
            IntPtr personVecBegin,
            int personVecCount,
            out IntPtr personPtr,
            out int dbIdx,
            out long uid)
        {
            personPtr = IntPtr.Zero;
            dbIdx = -1;
            uid = 0;
            if (rawPtr == IntPtr.Zero) return false;

            // Fast path: rawPtr is already a db::PERSON* entry in the PERSON table
            if (TryVerifyPersonTablePointer(rawPtr, personVecBegin, personVecCount, out dbIdx, out uid))
            {
                personPtr = rawPtr;
                return true;
            }

            // MSVC x64 virtual-base path: TEAM.m_players / captain / viceCaptain hold db::PLAYER*
            // (ACTUAL_PLAYER / ACTUAL_PLAYER_AND_NON_PLAYER) where db::PERSON is a virtual base
            // with pdisp=8, vdisp=4, mdisp=0 (verified via PE RTTI BaseClassArray).
            if (!_mem.IsReadable(rawPtr, 0x10)) return false;
            IntPtr vbtable = _mem.ReadPtr(new IntPtr(rawPtr.ToInt64() + 8L));
            if (vbtable == IntPtr.Zero || !_mem.IsReadable(vbtable, 12)) return false;

            int vDelta = _mem.ReadInt32(new IntPtr(vbtable.ToInt64() + 4L));
            if (ClubTeamRamHelper.TryComputeVirtualBaseTarget(rawPtr.ToInt64(), vDelta, out long candAddr))
            {
                IntPtr candPtr = new IntPtr(candAddr);
                if (TryVerifyPersonTablePointer(candPtr, personVecBegin, personVecCount, out dbIdx, out uid))
                {
                    personPtr = candPtr;
                    return true;
                }
            }

            return false;
        }

        private void CollectTeamsFromClubPtr(IntPtr clubPtr, bool isWomenClub, List<RamClubTeamRaw> target)
        {
            if (clubPtr == IntPtr.Zero || !_mem.IsReadable(clubPtr, 0x28)) return;
            IntPtr vecBegin = _mem.ReadPtr(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset));
            IntPtr vecEnd = _mem.ReadPtr(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset));
            long span = vecEnd.ToInt64() - vecBegin.ToInt64();
            if (vecBegin == IntPtr.Zero || span < 8 || (span & 7L) != 0 || span > 32 * 8) return;

            TryGetPersonVectorCore(false, out IntPtr personVecBegin, out int personVecCount, out _);

            int teamCount = Math.Min(16, (int)(span / 8L));
            byte[] posBuf = new byte[15];

            for (int t = 0; t < teamCount; t++)
            {
                IntPtr tSlot = new IntPtr(vecBegin.ToInt64() + (long)t * 8L);
                if (!_mem.IsReadable(tSlot, 8)) continue;
                IntPtr teamPtr = _mem.ReadPtr(tSlot);
                if (teamPtr == IntPtr.Zero || !_mem.IsReadable(teamPtr, 0xB0)) continue;

                long tAddr = teamPtr.ToInt64();
                int teamDbIdx = _mem.ReadInt32(new IntPtr(tAddr + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                long teamUid = _mem.ReadUInt32(new IntPtr(tAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                byte teamType = _mem.ReadByte(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamTypeOffset));
                short teamRep = _mem.ReadInt16(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamReputationOffset));
                IntPtr capPtr = _mem.ReadPtr(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamCaptainPtrOffset));
                IntPtr vcPtr = _mem.ReadPtr(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamViceCaptainPtrOffset));

                long capUid = TryResolveTeamPlayerPointer(capPtr, personVecBegin, personVecCount, out _, out _, out long resolvedCapUid)
                    ? resolvedCapUid
                    : 0;
                long vcUid = TryResolveTeamPlayerPointer(vcPtr, personVecBegin, personVecCount, out _, out _, out long resolvedVcUid)
                    ? resolvedVcUid
                    : 0;

                var teamInfo = new RamClubTeamRaw
                {
                    Id = $"{(isWomenClub ? "w" : "m")}_{t}_{teamDbIdx}",
                    Index = t,
                    TeamDbIndex = teamDbIdx,
                    TeamUid = teamUid,
                    TeamType = teamType,
                    IsWomenClub = isWomenClub,
                    Category = ClubTeamRamHelper.TeamTypeToCategory(teamType, isWomenClub),
                    FallbackName = ClubTeamRamHelper.TeamTypeToFallbackLabel(teamType, t, isWomenClub),
                    Reputation = teamRep >= 0 ? teamRep : 0
                };

                IntPtr pVecBegin = _mem.ReadPtr(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamPlayersVecBeginOffset));
                IntPtr pVecEnd = _mem.ReadPtr(new IntPtr(tAddr + ExtendedRamFieldRegistry.TeamPlayersVecEndOffset));
                long pSpan = pVecEnd.ToInt64() - pVecBegin.ToInt64();
                if (pVecBegin != IntPtr.Zero && pSpan >= 8 && (pSpan & 7L) == 0 && pSpan <= 200 * 8)
                {
                    int pCount = Math.Min(120, (int)(pSpan / 8L));
                    int famSum = 0;
                    int famCnt = 0;

                    for (int pi = 0; pi < pCount; pi++)
                    {
                        IntPtr pSlot = new IntPtr(pVecBegin.ToInt64() + (long)pi * 8L);
                        if (!_mem.IsReadable(pSlot, 8)) continue;
                        IntPtr rawPlayerPtr = _mem.ReadPtr(pSlot);
                        if (!TryResolveTeamPlayerPointer(rawPlayerPtr, personVecBegin, personVecCount, out IntPtr personPtr, out int pDbIdx, out long pUid))
                            continue;

                        byte pFlags = _mem.ReadByte(new IntPtr(personPtr.ToInt64() + ExtendedRamFieldRegistry.PersonFlagsOffset));
                        bool isNewgen = ClubTeamRamHelper.IsPersonNewgenFlags(pFlags);

                        var pr = new RamClubTeamPlayerRaw
                        {
                            DbIndex = pDbIdx,
                            Uid = pUid,
                            RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, pDbIdx),
                            IsNewgen = isNewgen,
                            IsCaptain = capUid > 0 && pUid == capUid,
                            IsViceCaptain = vcUid > 0 && pUid == vcUid
                        };

                        if (TryResolvePerson(pDbIdx, pUid, out var resolved, out _)
                            && (resolved.RamClass == PersonRamClass.ActualPlayer || resolved.RamClass == PersonRamClass.PlayerAndNonPlayer))
                        {
                            long fullAddr = resolved.FullObjPtr.ToInt64();
                            pr.Sharpness = _mem.ReadInt16(new IntPtr(fullAddr + 0x258));
                            pr.Fatigue = _mem.ReadInt16(new IntPtr(fullAddr + 0x25A));
                            pr.Condition = _mem.ReadInt16(new IntPtr(fullAddr + 0x25C));
                            pr.Ca = _mem.ReadInt16(new IntPtr(fullAddr + 0x264));
                            pr.Pa = _mem.ReadInt16(new IntPtr(fullAddr + 0x266));
                            pr.Morale = _mem.ReadByte(new IntPtr(fullAddr + 0x26C));

                            long attrBase = fullAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset;
                            for (int posIdx = 0; posIdx < 15; posIdx++)
                                posBuf[posIdx] = _mem.ReadByte(new IntPtr(attrBase + posIdx));
                            pr.IsGoalkeeper = posBuf[0] >= 15;
                            pr.Position = ClubTeamRamHelper.FormatNaturalPositions(posBuf);

                            int? fam = TryReadPlayerTacticalFamiliarityPct(resolved.FullObjPtr);
                            if (fam.HasValue)
                            {
                                pr.FamiliarityPct = fam.Value;
                                famSum += fam.Value;
                                famCnt++;
                            }
                        }

                        teamInfo.Players.Add(pr);
                    }

                    if (famCnt > 0)
                        teamInfo.FamiliarityPct = (famSum + famCnt / 2) / famCnt;
                }

                target.Add(teamInfo);
            }
        }

        public RamClubTeamsRawResult ReadClubTeamsRaw(long clubUid, int dbIndex = -1)
        {
            var result = new RamClubTeamsRawResult { ClubUid = clubUid, ClubDbIndex = dbIndex };
            if (!_initCompleted) InitializeSync();
            if (!IsReady)
            {
                result.Error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "ram_not_ready");
                return result;
            }

            if (!TryResolveEntityRecord(ExtendedRamEntityKind.Club, dbIndex, clubUid, out IntPtr clubPtr, out int rDbIdx, out string resErr))
            {
                result.Error = resErr;
                return result;
            }

            result.ClubDbIndex = rDbIdx;
            result.ClubUid = _mem.ReadUInt32(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
            byte clubGender = _mem.IsReadable(new IntPtr(clubPtr.ToInt64() + 0xB9), 1)
                ? _mem.ReadByte(new IntPtr(clubPtr.ToInt64() + 0xB9))
                : (byte)0;
            bool primaryIsWomen = clubGender == 1;

            CollectTeamsFromClubPtr(clubPtr, primaryIsWomen, result.Teams);

            // Also include linked Women's (or Men's) side via 0x19 affiliate link if present
            IntPtr oppClubPtr = TryFindOppositeGenderClubPtr(clubPtr);
            if (oppClubPtr != IntPtr.Zero)
            {
                result.WomenClubDbIndex = _mem.ReadInt32(new IntPtr(oppClubPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                result.WomenClubUid = _mem.ReadUInt32(new IntPtr(oppClubPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                CollectTeamsFromClubPtr(oppClubPtr, !primaryIsWomen, result.Teams);
            }

            result.Ok = true;
            return result;
        }

        public bool ExecuteClubTeamRamBatch(
            long clubUid,
            int clubDbIndex,
            int teamIndex,
            bool isWomenClub,
            string action,
            bool readOnlyMode,
            out int affectedPlayers,
            out int teamDbIndex,
            out string error)
        {
            affectedPlayers = 0;
            teamDbIndex = -1;
            error = "";

            if (readOnlyMode || _ramWritesDisabled)
            {
                error = readOnlyMode ? "read_only_mode" : "ram_writes_disabled";
                return false;
            }

            var teamsRes = ReadClubTeamsRaw(clubUid, clubDbIndex);
            if (!teamsRes.Ok)
            {
                error = teamsRes.Error;
                return false;
            }

            RamClubTeamRaw targetTeam = null;
            for (int i = 0; i < teamsRes.Teams.Count; i++)
            {
                var t = teamsRes.Teams[i];
                if (t.Index == teamIndex && t.IsWomenClub == isWomenClub)
                {
                    targetTeam = t;
                    break;
                }
            }
            if (targetTeam == null && teamIndex >= 0 && teamIndex < teamsRes.Teams.Count)
                targetTeam = teamsRes.Teams[teamIndex];
            if (targetTeam == null)
            {
                error = "target_team_not_found";
                return false;
            }

            teamDbIndex = targetTeam.TeamDbIndex;
            if (action != "inspire_all" && action != "heal_all" && action != "destroy_all")
                return true; // native action only; caller will dispatch ActionID on teamDbIndex

            for (int i = 0; i < targetTeam.Players.Count; i++)
            {
                var p = targetTeam.Players[i];
                if (!TryResolvePerson(p.DbIndex, p.Uid, out var resolved, out _)) continue;
                if (resolved.RamClass != PersonRamClass.ActualPlayer && resolved.RamClass != PersonRamClass.PlayerAndNonPlayer) continue;

                long fullAddr = resolved.FullObjPtr.ToInt64();
                IntPtr sharpAddr = new IntPtr(fullAddr + 0x258);
                IntPtr fatAddr = new IntPtr(fullAddr + 0x25A);
                IntPtr condAddr = new IntPtr(fullAddr + 0x25C);
                IntPtr morAddr = new IntPtr(fullAddr + 0x26C);

                if (!_mem.IsWritable(sharpAddr, 8) || !_mem.IsWritable(morAddr, 1)) continue;

                // Pre-write sanity check on fitness/morale cluster
                short curSharp = _mem.ReadInt16(sharpAddr);
                short curFat = _mem.ReadInt16(fatAddr);
                short curCond = _mem.ReadInt16(condAddr);
                byte curMor = _mem.ReadByte(morAddr);
                if (curSharp < 0 || curSharp > 10500 || curCond < 0 || curCond > 10500 || curFat < -1000 || curFat > 1500 || curMor > 25)
                    continue;

                if (action == "inspire_all")
                {
                    _mem.WriteByte(morAddr, 20);
                }
                else if (action == "heal_all")
                {
                    _mem.WriteInt16(sharpAddr, 10000);
                    _mem.WriteInt16(fatAddr, -300);
                    _mem.WriteInt16(condAddr, 10000);
                }
                else if (action == "destroy_all")
                {
                    _mem.WriteInt16(sharpAddr, 3000);
                    _mem.WriteInt16(fatAddr, 900);
                    _mem.WriteInt16(condAddr, 2500);
                    _mem.WriteByte(morAddr, 1);
                }

                Interlocked.Increment(ref _writesCount);
                affectedPlayers++;
            }

            return true;
        }
    }

    internal sealed partial class BridgeController
    {
        private void HandleRamEntitySearch(string kindStr, string query, int limit, Action<string> onDone)
        {
            if (onDone == null) return;
            if (!ExtendedRamFieldRegistry.TryParseEntityKind(kindStr, out var kind)
                || (kind != ExtendedRamEntityKind.Stadium && kind != ExtendedRamEntityKind.Competition))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc($"RAM search supports stadium|competition (got '{kindStr}')")},\"count\":0,\"results\":[]}}");
                return;
            }

            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"ram_engine_unavailable\",\"count\":0,\"results\":[]}");
                return;
            }

            if (!_ramEngine.TrySearchEntitiesInRam(kind, query, limit, out var hits, out long elapsedMs, out string err))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"entityKind\":{MiniJson.Esc(ExtendedRamFieldRegistry.KindToString(kind))},\"error\":{MiniJson.Esc(err)},\"elapsedMs\":{MiniJson.Num(elapsedMs)},\"count\":0,\"results\":[]}}");
                return;
            }

            int tableType = kind == ExtendedRamEntityKind.Stadium
                ? (int)DatabaseTableType.Stadium
                : (int)DatabaseTableType.Comp;
            var sb = new StringBuilder(256 + hits.Count * 140);
            sb.Append("{");
            sb.Append("\"ok\":true,\"engine\":\"ram\",");
            sb.Append($"\"entityKind\":{MiniJson.Esc(ExtendedRamFieldRegistry.KindToString(kind))},");
            sb.Append($"\"tableType\":{MiniJson.Num(tableType)},");
            sb.Append($"\"query\":{MiniJson.Esc(query ?? "")},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            sb.Append($"\"count\":{MiniJson.Num(hits.Count)},");
            sb.Append("\"results\":[");
            for (int i = 0; i < hits.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var h = hits[i];
                string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, h.Uid, h.DbIndex);
                try
                {
                    var dbRef = CreateDbRecordRef(tableType, h.DbIndex);
                    if (dbRef != null) CacheEntity(refKey, dbRef);
                }
                catch { }
                sb.Append("{");
                sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                sb.Append($"\"uid\":{MiniJson.Num(h.Uid)},");
                sb.Append($"\"dbIndex\":{MiniJson.Num(h.DbIndex)},");
                sb.Append($"\"tableType\":{MiniJson.Num(tableType)},");
                sb.Append($"\"name\":{MiniJson.Esc(h.Name)},");
                sb.Append($"\"metric\":{MiniJson.Num(h.Metric)},");
                sb.Append("\"isFemale\":false");
                sb.Append("}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
        }

        private bool TryServeDbSearchFromRam(int tableType, string q, int limit, Action<string> onDone)
        {
            ExtendedRamEntityKind kind;
            if (tableType == (int)DatabaseTableType.Stadium)
                kind = ExtendedRamEntityKind.Stadium;
            else if (tableType == (int)DatabaseTableType.Comp)
                kind = ExtendedRamEntityKind.Competition;
            else
                return false;

            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady) return false;
            if (!_ramEngine.TrySearchEntitiesInRam(kind, q, limit, out var hits, out long elapsedMs, out _))
                return false;

            var sb = new StringBuilder(256 + hits.Count * 140);
            sb.Append($"{{\"ok\":true,\"engine\":\"ram\",\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q ?? "")},\"elapsedMs\":{MiniJson.Num(elapsedMs)},\"count\":{MiniJson.Num(hits.Count)},\"results\":[");
            for (int i = 0; i < hits.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var h = hits[i];
                string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, h.Uid, h.DbIndex);
                try
                {
                    var dbRef = CreateDbRecordRef(tableType, h.DbIndex);
                    if (dbRef != null) CacheEntity(refKey, dbRef);
                }
                catch { }
                sb.Append($"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(h.Uid)},\"name\":{MiniJson.Esc(h.Name)},\"tableType\":{MiniJson.Num(tableType)},\"dbIndex\":{MiniJson.Num(h.DbIndex)},\"isFemale\":false}}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
            return true;
        }
        private void HandleRamTablesStatus(Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            try
            {
                if (_ramEngine == null)
                {
                    onDone("{\"ok\":false,\"ready\":false,\"error\":\"ram_engine_unavailable\",\"tables\":{}}");
                    return;
                }
                onDone(_ramEngine.BuildExtendedTablesStatusJson());
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"ready\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tables\":{{}}}}");
            }
        }

        private void HandleRamEntityBatch(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            var obj = MiniJson.ParseFlatObject(body);
            string kindStr = GetDictVal(obj, "entityKind", "entity");
            if (!ExtendedRamFieldRegistry.TryParseEntityKind(kindStr, out var kind))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc($"Invalid entityKind '{kindStr}' (expected club|nation|stadium|competition|person_ext)")},\"results\":[]}}");
                return;
            }

            var items = ParseExtendedRamBatchItems(obj, kind);
            if (items.Count == 0)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"No items provided\",\"results\":[]}");
                return;
            }

            bool hasWrite = HasMutatingExtendedItems(items);
            if (hasWrite)
            {
                if (_readOnlyMode)
                {
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                {
                    onDone(saveGuidErr);
                    return;
                }
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (hasWrite)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedErr))
                    {
                        releaseWrite();
                        onDone(queuedErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteExtendedEntityBatch(kind, items, _readOnlyMode);
                    json = HybridRamEngine.SerializeExtendedBatchJson(summary);
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        private void HandleRamPersonExtended(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            var obj = MiniJson.ParseFlatObject(body);
            var items = ParseExtendedRamBatchItems(obj, ExtendedRamEntityKind.PersonExt);
            if (items.Count == 0)
            {
                onDone("{\"ok\":false,\"engine\":\"ram\",\"error\":\"Provide items/edits or uid/uids with field\",\"results\":[]}");
                return;
            }

            bool hasWrite = HasMutatingExtendedItems(items);
            if (hasWrite)
            {
                if (_readOnlyMode)
                {
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                {
                    onDone(saveGuidErr);
                    return;
                }
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (hasWrite)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedErr))
                    {
                        releaseWrite();
                        onDone(queuedErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.PersonExt, items, _readOnlyMode);
                    json = HybridRamEngine.SerializeExtendedBatchJson(summary);
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        private static bool HasMutatingExtendedItems(List<ExtendedRamBatchRequestItem> items)
        {
            if (items == null) return false;
            for (int i = 0; i < items.Count; i++)
            {
                string m = string.IsNullOrWhiteSpace(items[i].Mode) ? "set" : items[i].Mode.Trim().ToLowerInvariant();
                if (m != "read") return true;
            }
            return false;
        }

        private static string GetDictVal(Dictionary<string, string> dict, params string[] keys)
        {
            if (dict == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                if (dict.TryGetValue(keys[i], out string v) && v != null)
                    return v;
            }
            return "";
        }

        private static List<long> ParseLongArrayRaw(string raw)
        {
            var result = new List<long>();
            if (string.IsNullOrWhiteSpace(raw)) return result;
            string trimmed = raw.Trim();
            if (trimmed.StartsWith("[") && trimmed.EndsWith("]"))
                trimmed = trimmed.Substring(1, trimmed.Length - 2);
            string[] parts = trimmed.Split(new[] { ',', ';', ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < parts.Length; i++)
            {
                string p = parts[i].Trim().Trim('"');
                if (long.TryParse(p, NumberStyles.Integer, CultureInfo.InvariantCulture, out long v) && v > 0)
                    result.Add(v);
            }
            return result;
        }

        internal static List<ExtendedRamBatchRequestItem> ParseExtendedRamBatchItems(
            Dictionary<string, string> obj,
            ExtendedRamEntityKind kind)
        {
            var list = new List<ExtendedRamBatchRequestItem>();
            if (obj == null) return list;

            // 1. Explicit array in "items" or "edits"
            string arrRaw = GetDictVal(obj, "items", "edits");
            if (!string.IsNullOrWhiteSpace(arrRaw) && arrRaw.TrimStart().StartsWith("["))
            {
                var parsedList = MiniJson.ParseEditsArray(arrRaw);
                for (int i = 0; i < parsedList.Count; i++)
                {
                    var d = parsedList[i];
                    if (d == null) continue;
                    string field = GetDictVal(d, "field", "name", "fieldName");
                    if (string.IsNullOrWhiteSpace(field)) continue;
                    long.TryParse(GetDictVal(d, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long uid);
                    int dbIdx = -1;
                    if (int.TryParse(GetDictVal(d, "dbIndex", "dbIdx").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int pIdx))
                        dbIdx = pIdx;
                    string mode = GetDictVal(d, "mode").Trim().ToLowerInvariant();
                    list.Add(new ExtendedRamBatchRequestItem
                    {
                        Key = string.IsNullOrEmpty(GetDictVal(d, "key")) ? $"item_{i}" : GetDictVal(d, "key"),
                        Uid = uid,
                        DbIndex = dbIdx,
                        Field = field,
                        Value = GetDictVal(d, "value"),
                        Mode = string.IsNullOrEmpty(mode) ? "set" : mode
                    });
                }
                if (list.Count > 0) return list;
            }

            // 2. Shorthand: { uid / uids, field (optional for read), value, mode }
            var uidList = new List<long>();
            if (long.TryParse(GetDictVal(obj, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long singleUid) && singleUid > 0)
                uidList.Add(singleUid);
            string uidsRaw = GetDictVal(obj, "uids");
            if (!string.IsNullOrWhiteSpace(uidsRaw))
            {
                var parsedUids = ParseLongArrayRaw(uidsRaw);
                for (int i = 0; i < parsedUids.Count; i++)
                {
                    if (!uidList.Contains(parsedUids[i])) uidList.Add(parsedUids[i]);
                }
            }

            if (uidList.Count == 0) return list;

            string topMode = GetDictVal(obj, "mode").Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(topMode)) topMode = "set";
            string topField = GetDictVal(obj, "field", "name");
            string topVal = GetDictVal(obj, "value");

            if (string.IsNullOrEmpty(topField) && topMode == "read")
            {
                var allFields = ExtendedRamFieldRegistry.GetCanonicalFields(kind);
                for (int u = 0; u < uidList.Count; u++)
                {
                    for (int f = 0; f < allFields.Count; f++)
                    {
                        list.Add(new ExtendedRamBatchRequestItem
                        {
                            Key = $"{uidList[u]}:{allFields[f].Key}",
                            Uid = uidList[u],
                            Field = allFields[f].Key,
                            Mode = "read"
                        });
                    }
                }
            }
            else if (!string.IsNullOrEmpty(topField))
            {
                for (int u = 0; u < uidList.Count; u++)
                {
                    list.Add(new ExtendedRamBatchRequestItem
                    {
                        Key = $"{uidList[u]}:{topField}",
                        Uid = uidList[u],
                        Field = topField,
                        Value = topVal,
                        Mode = topMode
                    });
                }
            }

            return list;
        }

        // ==================== GET /api/ram/stadium/detail & POST /api/ram/stadium/stands ====================
        private void HandleRamStadiumDetail(long uid, int dbIndex, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"error\":\"ram_engine_unavailable\"}");
                return;
            }

            var detail = _ramEngine.ReadStadiumDetail(uid, dbIndex);
            if (!detail.Ok)
            {
                onDone($"{{\"ok\":false,\"uid\":{MiniJson.Num(uid)},\"error\":{MiniJson.Esc(detail.Error)}}}");
                return;
            }

            var sb = new StringBuilder(1024);
            sb.Append("{");
            sb.Append("\"ok\":true,\"engine\":\"ram\",");
            sb.Append($"\"uid\":{MiniJson.Num(detail.Uid)},");
            sb.Append($"\"dbIndex\":{MiniJson.Num(detail.DbIndex)},");
            sb.Append($"\"name\":{MiniJson.Esc(detail.Name)},");
            sb.Append($"\"hasStandsData\":{(detail.HasStandsData ? "true" : "false")},");
            sb.Append("\"metrics\":{");
            sb.Append($"\"capacity\":{MiniJson.Num(detail.Capacity)},");
            sb.Append($"\"seatingCapacity\":{MiniJson.Num(detail.SeatingCapacity)},");
            sb.Append($"\"usedCapacity\":{MiniJson.Num(detail.UsedCapacity)},");
            sb.Append($"\"expansionCapacity\":{MiniJson.Num(detail.ExpansionCapacity)},");
            sb.Append($"\"covered\":{(detail.Covered ? "true" : "false")},");
            sb.Append($"\"undersoilHeating\":{(detail.UndersoilHeating ? "true" : "false")},");
            sb.Append($"\"retractableRoof\":{(detail.RetractableRoof ? "true" : "false")},");
            sb.Append($"\"pitchLengthDm\":{MiniJson.Num(detail.PitchLengthDm)},");
            sb.Append($"\"pitchWidthDm\":{MiniJson.Num(detail.PitchWidthDm)},");
            sb.Append($"\"intlLengthDm\":{MiniJson.Num(detail.IntlLengthDm)},");
            sb.Append($"\"intlWidthDm\":{MiniJson.Num(detail.IntlWidthDm)},");
            sb.Append($"\"minLengthDm\":{MiniJson.Num(detail.MinLengthDm)},");
            sb.Append($"\"minWidthDm\":{MiniJson.Num(detail.MinWidthDm)},");
            sb.Append($"\"maxLengthDm\":{MiniJson.Num(detail.MaxLengthDm)},");
            sb.Append($"\"maxWidthDm\":{MiniJson.Num(detail.MaxWidthDm)},");
            sb.Append($"\"pitchCondition\":{MiniJson.Num(detail.PitchCondition)},");
            sb.Append($"\"decay\":{MiniJson.Num(detail.Decay)}");
            sb.Append("},\"stands\":[");
            for (int i = 0; i < detail.Stands.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var s = detail.Stands[i];
                sb.Append("{");
                sb.Append($"\"index\":{MiniJson.Num(s.Index)},");
                sb.Append($"\"id\":{MiniJson.Esc(s.Id)},");
                sb.Append($"\"label\":{MiniJson.Esc(s.Label)},");
                sb.Append($"\"capacity\":{MiniJson.Num(s.Capacity)},");
                sb.Append($"\"age\":{MiniJson.Num(s.Age)},");
                sb.Append($"\"condition\":{MiniJson.Num(s.Condition)},");
                sb.Append($"\"exists\":{(s.Exists ? "true" : "false")},");
                sb.Append($"\"isSeated\":{(s.IsSeated ? "true" : "false")},");
                sb.Append($"\"inUse\":{(s.InUse ? "true" : "false")},");
                sb.Append($"\"hasTunnel\":{(s.HasTunnel ? "true" : "false")},");
                sb.Append($"\"hasRoof\":{(s.HasRoof ? "true" : "false")},");
                sb.Append($"\"rawFlags\":{MiniJson.Num(s.RawFlags)},");
                sb.Append($"\"editable\":{(s.Editable ? "true" : "false")}");
                sb.Append("}");
            }
            sb.Append("]}");
            onDone(sb.ToString());
        }

        private static bool? ParseOptionalBoolField(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string s = raw.Trim().ToLowerInvariant();
            if (s == "true" || s == "1" || s == "yes") return true;
            if (s == "false" || s == "0" || s == "no") return false;
            return null;
        }

        private void HandleRamStadiumStands(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (_readOnlyMode) { onDone(ReadOnlyModeErrorJson); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveErr)) { onDone(saveErr); return; }

            var obj = MiniJson.ParseFlatObject(body);
            long.TryParse(GetDictVal(obj, "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long uid);
            int dbIdx = int.TryParse(GetDictVal(obj, "dbIndex", "dbIdx").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedIdx) ? parsedIdx : -1;
            bool syncCap = ParseOptionalBoolField(GetDictVal(obj, "syncTotalCapacity")) ?? true;

            string standsRaw = GetDictVal(obj, "stands", "items");
            var updates = new List<StadiumStandUpdate>();
            if (!string.IsNullOrWhiteSpace(standsRaw) && standsRaw.TrimStart().StartsWith("["))
            {
                var arr = MiniJson.ParseEditsArray(standsRaw);
                for (int i = 0; i < arr.Count; i++)
                {
                    var d = arr[i];
                    if (d == null) continue;
                    string idOrIdx = GetDictVal(d, "id", "index", "standId");
                    if (!StadiumStandHelper.TryResolveStandIndex(idOrIdx, out int sIdx)) continue;
                    int? cap = int.TryParse(GetDictVal(d, "capacity").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int cVal) ? cVal : (int?)null;
                    updates.Add(new StadiumStandUpdate
                    {
                        Index = sIdx,
                        Capacity = cap,
                        HasRoof = ParseOptionalBoolField(GetDictVal(d, "hasRoof")),
                        IsSeated = ParseOptionalBoolField(GetDictVal(d, "isSeated")),
                        HasTunnel = ParseOptionalBoolField(GetDictVal(d, "hasTunnel"))
                    });
                }
            }

            if (updates.Count == 0)
            {
                onDone("{\"ok\":false,\"error\":\"No valid stand updates provided\"}");
                return;
            }

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                string json;
                try
                {
                    if (_readOnlyMode)
                    {
                        json = ReadOnlyModeErrorJson;
                    }
                    else if (!TryCheckWriteSaveGuid(body, out string qErr))
                    {
                        json = qErr;
                    }
                    else if (_ramEngine.WriteStadiumStands(uid, dbIdx, updates, syncCap, _readOnlyMode, out int applied, out int skipped, out string err))
                    {
                        json = $"{{\"ok\":true,\"engine\":\"ram\",\"uid\":{MiniJson.Num(uid)},\"applied\":{MiniJson.Num(applied)},\"skipped\":{MiniJson.Num(skipped)}}}";
                    }
                    else
                    {
                        json = $"{{\"ok\":false,\"engine\":\"ram\",\"uid\":{MiniJson.Num(uid)},\"error\":{MiniJson.Esc(err)}}}";
                    }
                }
                catch (Exception ex)
                {
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)}}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        // ==================== GET /api/ram/club/teams & POST /api/ram/club/team/action ====================
        private void HandleRamClubTeams(long uid, int dbIndex, string clubRefKey, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null)
            {
                onDone("{\"ok\":false,\"error\":\"ram_engine_unavailable\",\"teams\":[]}");
                return;
            }

            if (uid <= 0 && dbIndex < 0 && !string.IsNullOrWhiteSpace(clubRefKey))
            {
                if (RefKeyHelper.TryParseDbRefKey(clubRefKey.Trim(), out _, out int parsedDb, out long parsedUid))
                {
                    if (parsedUid > 0) uid = parsedUid;
                    if (parsedDb >= 0) dbIndex = parsedDb;
                }
                else if (clubRefKey.Trim().StartsWith("club_", StringComparison.OrdinalIgnoreCase)
                    && long.TryParse(clubRefKey.Trim().Substring(5), NumberStyles.Integer, CultureInfo.InvariantCulture, out long cUid))
                {
                    uid = cUid;
                }
            }

            if (uid <= 0 && dbIndex < 0 && _cachedClubUid > 0)
                uid = _cachedClubUid;

            var sw = Stopwatch.StartNew();
            var raw = _ramEngine.ReadClubTeamsRaw(uid, dbIndex);
            if (!raw.Ok)
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(raw.Error)},\"teams\":[]}}");
                return;
            }

            // Collect unique player dbIndices (up to 180) + team dbIndices for lightweight [NO CTX] name hydration
            var teamNameMap = new Dictionary<int, string>();
            var teamCohesionMap = new Dictionary<int, int>();
            var playerMetaMap = new Dictionary<int, (string name, int age, bool isFemale, string pos, string val, long wage)>();
            var uniquePlayerDbIds = new List<int>();
            var seenPlayerDb = new HashSet<int>();
            var uniqueTeamDbIds = new List<int>();
            var seenTeamDb = new HashSet<int>();

            for (int ti = 0; ti < raw.Teams.Count; ti++)
            {
                var team = raw.Teams[ti];
                if (team.TeamDbIndex >= 0 && seenTeamDb.Add(team.TeamDbIndex))
                    uniqueTeamDbIds.Add(team.TeamDbIndex);
                for (int pi = 0; pi < team.Players.Count; pi++)
                {
                    int pDb = team.Players[pi].DbIndex;
                    if (pDb >= 0 && uniquePlayerDbIds.Count < 180 && seenPlayerDb.Add(pDb))
                        uniquePlayerDbIds.Add(pDb);
                }
            }

            Action emitFinalJson = () =>
            {
                sw.Stop();
                var sb = new StringBuilder(4096);
                sb.Append("{");
                sb.Append("\"ok\":true,\"engine\":\"ram\",");
                sb.Append($"\"clubUid\":{MiniJson.Num(raw.ClubUid)},");
                sb.Append($"\"clubDbIndex\":{MiniJson.Num(raw.ClubDbIndex)},");
                sb.Append($"\"womenClubUid\":{MiniJson.Num(raw.WomenClubUid)},");
                sb.Append($"\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},");
                sb.Append("\"teams\":[");
                for (int ti = 0; ti < raw.Teams.Count; ti++)
                {
                    if (ti > 0) sb.Append(",");
                    var t = raw.Teams[ti];
                    string tName = teamNameMap.TryGetValue(t.TeamDbIndex, out string resolvedName) && !string.IsNullOrEmpty(resolvedName)
                        ? (t.IsWomenClub && resolvedName.IndexOf("Women", StringComparison.OrdinalIgnoreCase) < 0 && resolvedName.IndexOf("Nữ", StringComparison.OrdinalIgnoreCase) < 0
                            ? $"{resolvedName} (Nữ)"
                            : resolvedName)
                        : t.FallbackName;

                    string tCat = ClubTeamRamHelper.RefineCategoryFromTeamName(t.Category, tName, t.IsWomenClub);
                    sb.Append("{");
                    sb.Append($"\"id\":{MiniJson.Esc(t.Id)},");
                    sb.Append($"\"index\":{MiniJson.Num(t.Index)},");
                    sb.Append($"\"teamDbIndex\":{MiniJson.Num(t.TeamDbIndex)},");
                    sb.Append($"\"uid\":{MiniJson.Num(t.TeamUid)},");
                    sb.Append($"\"teamType\":{MiniJson.Num(t.TeamType)},");
                    sb.Append($"\"name\":{MiniJson.Esc(tName)},");
                    sb.Append($"\"category\":{MiniJson.Esc(tCat)},");
                    sb.Append($"\"isFemale\":{(t.IsWomenClub ? "true" : "false")},");
                    sb.Append($"\"reputation\":{MiniJson.Num(t.Reputation)},");
                    if (t.FamiliarityPct.HasValue)
                        sb.Append($"\"familiarity\":{MiniJson.Num(t.FamiliarityPct.Value)},");
                    else
                        sb.Append("\"familiarity\":null,");
                    if (teamCohesionMap.TryGetValue(t.TeamDbIndex, out int cohPct))
                        sb.Append($"\"cohesion\":{MiniJson.Num(cohPct)},");
                    else
                        sb.Append("\"cohesion\":null,");
                    sb.Append("\"players\":[");
                    for (int pi = 0; pi < t.Players.Count; pi++)
                    {
                        if (pi > 0) sb.Append(",");
                        var p = t.Players[pi];
                        string pName = $"#{p.Uid}";
                        int pAge = p.Age;
                        bool pFemale = t.IsWomenClub;
                        string pPos = p.Position;
                        string pVal = "";
                        long pWage = 0;
                        if (playerMetaMap.TryGetValue(p.DbIndex, out var pm))
                        {
                            if (!string.IsNullOrEmpty(pm.name)) pName = pm.name;
                            if (pm.age > 0) pAge = pm.age;
                            pFemale = pm.isFemale;
                            if (!string.IsNullOrEmpty(pm.pos)) pPos = pm.pos;
                            pVal = pm.val ?? "";
                            pWage = pm.wage;
                        }
                        sb.Append("{");
                        sb.Append($"\"refKey\":{MiniJson.Esc(p.RefKey)},");
                        sb.Append($"\"uid\":{MiniJson.Num(p.Uid)},");
                        sb.Append($"\"name\":{MiniJson.Esc(pName)},");
                        sb.Append($"\"ca\":{MiniJson.Num(p.Ca)},");
                        sb.Append($"\"pa\":{MiniJson.Num(p.Pa)},");
                        sb.Append($"\"age\":{MiniJson.Num(pAge)},");
                        sb.Append($"\"position\":{MiniJson.Esc(pPos)},");
                        sb.Append($"\"morale\":{MiniJson.Num(p.Morale)},");
                        sb.Append($"\"sharpness\":{MiniJson.Num(p.Sharpness)},");
                        sb.Append($"\"condition\":{MiniJson.Num(p.Condition)},");
                        sb.Append($"\"fatigue\":{MiniJson.Num(p.Fatigue)},");
                        sb.Append($"\"value\":{MiniJson.Esc(pVal)},");
                        sb.Append($"\"wage\":{MiniJson.Num(pWage)},");
                        sb.Append($"\"isGoalkeeper\":{(p.IsGoalkeeper ? "true" : "false")},");
                        sb.Append($"\"isFemale\":{(pFemale ? "true" : "false")},");
                        sb.Append($"\"isNewgen\":{(p.IsNewgen ? "true" : "false")},");
                        sb.Append($"\"isCaptain\":{(p.IsCaptain ? "true" : "false")},");
                        sb.Append($"\"isViceCaptain\":{(p.IsViceCaptain ? "true" : "false")}");
                        sb.Append("}");
                    }
                    sb.Append("]}");
                }
                sb.Append("]}");
                onDone(sb.ToString());
            };

            if (!EnsureSubsystems(out _) || (uniquePlayerDbIds.Count == 0 && uniqueTeamDbIds.Count == 0))
            {
                emitFinalJson();
                return;
            }

            // Hydrate Team labels + Player names/age/value via bounded [NO CTX] / context-safe batching
            int pendingStages = (uniqueTeamDbIds.Count > 0 ? 1 : 0) + (uniquePlayerDbIds.Count > 0 ? 1 : 0);
            Action stageDone = () =>
            {
                if (Interlocked.Decrement(ref pendingStages) == 0)
                    emitFinalJson();
            };

            if (uniqueTeamDbIds.Count > 0)
            {
                var tProps = new List<string> { "TeamTypeStringDefault", "TeamCohesion", "MatchCohesionFeedback" };
                var tLock = new object();
                BoundedAsyncWindow.Run(
                    uniqueTeamDbIds.Count,
                    8,
                    (idx, finishSlot) =>
                    {
                        int tDb = uniqueTeamDbIds[idx];
                        InteropReference tRef = null;
                        try { tRef = CreateDbRecordRef((int)DatabaseTableType.Team, tDb); } catch { }
                        if (tRef == null) { finishSlot(); return; }
                        BindObjProps(tRef, tProps, 280, false, (vals, _) =>
                        {
                            try
                            {
                                string lbl = TvToStr(vals.GetValueOrDefault("TeamTypeStringDefault"));
                                int? cohPct = null;
                                long? rawCoh = TvToLongOrDyn(vals.GetValueOrDefault("TeamCohesion"));
                                if (rawCoh.HasValue && rawCoh.Value >= 0)
                                {
                                    if (rawCoh.Value <= 100) cohPct = (int)rawCoh.Value;
                                    else if (rawCoh.Value <= 10000) cohPct = (int)((rawCoh.Value + 50) / 100);
                                }
                                if (!cohPct.HasValue)
                                {
                                    string cohStr = TvToStrOrDyn(vals.GetValueOrDefault("MatchCohesionFeedback"));
                                    cohPct = ParseCohesionFeedbackPercent(cohStr);
                                }
                                lock (tLock)
                                {
                                    if (!string.IsNullOrEmpty(lbl)) teamNameMap[tDb] = lbl;
                                    if (cohPct.HasValue) teamCohesionMap[tDb] = cohPct.Value;
                                }
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    stageDone);
            }

            if (uniquePlayerDbIds.Count > 0)
            {
                var pProps = new List<string> { "Name", "NameSortOrder", "Age", "IsPersonFemale", "PositionCombinedString", "TransferValueRange", "ContextContractWeeklyWage" };
                var pLock = new object();
                BoundedAsyncWindow.Run(
                    uniquePlayerDbIds.Count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        int pDb = uniquePlayerDbIds[idx];
                        InteropReference pRef = null;
                        try { pRef = CreateDbRef(EntityCategory.Person, pDb); } catch { }
                        if (pRef == null) { finishSlot(); return; }
                        BindObjPropsWithContext(pRef, pProps, 320, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, _) =>
                        {
                            try
                            {
                                string nm = TvToStr(vals.GetValueOrDefault("Name"));
                                if (string.IsNullOrEmpty(nm)) nm = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                int age = (int)(TvToLong(vals.GetValueOrDefault("Age")) ?? 0);
                                bool fem = TvToBool(vals.GetValueOrDefault("IsPersonFemale"));
                                string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                string val = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                                long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                lock (pLock)
                                {
                                    playerMetaMap[pDb] = (nm, age, fem, pos, val, wage);
                                }
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    stageDone);
            }
        }

        private static int? ParseCohesionFeedbackPercent(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return null;
            string s = text.Trim().ToLowerInvariant();
            if (s.Contains("excellent") || s.Contains("tuyệt vời") || s.Contains("very good") || s.Contains("rất tốt")) return 92;
            if (s.Contains("good") || s.Contains("tốt")) return 76;
            if (s.Contains("average") || s.Contains("trung bình") || s.Contains("developing")) return 55;
            if (s.Contains("poor") || s.Contains("kém") || s.Contains("abysmal")) return 28;
            return null;
        }

        private void HandleRamClubTeamAction(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (_readOnlyMode) { onDone(ReadOnlyModeErrorJson); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveErr)) { onDone(saveErr); return; }

            var obj = MiniJson.ParseFlatObject(body);
            if (!ClubTeamRamHelper.TryValidateClubTeamAction(GetDictVal(obj, "action", "op"), out string action))
            {
                onDone("{\"ok\":false,\"error\":\"Invalid club team action (expected inspire_all|heal_all|unban_all|destroy_all|max_tactics|max_cohesion)\"}");
                return;
            }

            long.TryParse(GetDictVal(obj, "clubUid", "uid").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long clubUid);
            int clubDbIdx = int.TryParse(GetDictVal(obj, "clubDbIndex", "dbIndex").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int cdi) ? cdi : -1;
            int teamIndex = int.TryParse(GetDictVal(obj, "teamIndex", "index").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int ti) ? ti : 0;
            int explicitTeamDbIdx = int.TryParse(GetDictVal(obj, "teamDbIndex").Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int tdi) ? tdi : -1;
            bool isWomenClub = ParseOptionalBoolField(GetDictVal(obj, "isWomenClub", "isFemale")) ?? false;

            if (clubUid <= 0 && clubDbIdx < 0 && _cachedClubUid > 0)
                clubUid = _cachedClubUid;

            EnsureRamEngineReady();
            EnqueueSerializedWrite(releaseWrite =>
            {
                if (_readOnlyMode)
                {
                    releaseWrite();
                    onDone(ReadOnlyModeErrorJson);
                    return;
                }
                if (!TryCheckWriteSaveGuid(body, out string qErr))
                {
                    releaseWrite();
                    onDone(qErr);
                    return;
                }

                int affected = 0;
                int resolvedTeamDbIdx = explicitTeamDbIdx;
                if (action == "inspire_all" || action == "heal_all" || action == "destroy_all")
                {
                    if (!_ramEngine.ExecuteClubTeamRamBatch(clubUid, clubDbIdx, teamIndex, isWomenClub, action, _readOnlyMode, out affected, out int foundTeamDb, out string ramErr))
                    {
                        releaseWrite();
                        onDone($"{{\"ok\":false,\"action\":{MiniJson.Esc(action)},\"error\":{MiniJson.Esc(ramErr)}}}");
                        return;
                    }
                    if (foundTeamDb >= 0) resolvedTeamDbIdx = foundTeamDb;
                    if (action == "inspire_all" || action == "destroy_all")
                    {
                        releaseWrite();
                        onDone($"{{\"ok\":true,\"engine\":\"ram\",\"action\":{MiniJson.Esc(action)},\"affected\":{MiniJson.Num(affected)},\"teamDbIndex\":{MiniJson.Num(resolvedTeamDbIdx)}}}");
                        return;
                    }
                }
                else if (resolvedTeamDbIdx < 0)
                {
                    // Resolve teamDbIndex via RAM so native action hits the exact selected team!
                    _ramEngine.ExecuteClubTeamRamBatch(clubUid, clubDbIdx, teamIndex, isWomenClub, action, _readOnlyMode, out _, out int foundTeamDb, out _);
                    if (foundTeamDb >= 0) resolvedTeamDbIdx = foundTeamDb;
                }

                // Native ActionID step (heal_all injury clear, unban_all, max_tactics, max_cohesion)
                ActionID nativeAct = action == "heal_all" ? ActionID.TeamRemoveAllInjuries
                    : action == "unban_all" ? ActionID.TeamRemoveAllBans
                    : action == "max_tactics" ? ActionID.TeamMaximiseTacticalUnderstanding
                    : ActionID.TeamImproveTeamCohesion;

                string teamRefKey = "";
                if (resolvedTeamDbIdx >= 0)
                {
                    try
                    {
                        var tRef = CreateDbRecordRef((int)DatabaseTableType.Team, resolvedTeamDbIdx);
                        if (tRef != null)
                        {
                            teamRefKey = $"team_db_{MiniJson.Num(resolvedTeamDbIdx)}";
                            CacheEntity(teamRefKey, tRef);
                        }
                    }
                    catch { }
                }

                releaseWrite();
                DispatchCanonicalAction(nativeAct, "team", teamRefKey, nativeResp =>
                {
                    if (action == "heal_all")
                    {
                        bool nativeOk = !string.IsNullOrEmpty(nativeResp) && nativeResp.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0;
                        onDone($"{{\"ok\":true,\"engine\":\"hybrid\",\"action\":\"heal_all\",\"affected\":{MiniJson.Num(affected)},\"injuriesCleared\":{(nativeOk ? "true" : "false")},\"teamDbIndex\":{MiniJson.Num(resolvedTeamDbIdx)}}}");
                    }
                    else
                    {
                        onDone(nativeResp);
                    }
                });
            });
        }
    }
}
