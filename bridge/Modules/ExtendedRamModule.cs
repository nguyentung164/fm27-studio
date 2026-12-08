using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Threading;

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
        ActualPersonSubObj = 3
    }

    internal enum ExtendedRamValueType
    {
        SByte = 0,
        Byte = 1,
        Int16 = 2,
        UInt16 = 3,
        Int32 = 4,
        BoolByte = 5,
        BoolBit = 6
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

        public ExtendedRamFieldSpec(
            ExtendedRamEntityKind entityKind,
            string key,
            ExtendedRamFieldTarget target,
            int offset,
            ExtendedRamValueType valueType,
            int minValue,
            int maxValue,
            byte bitMask = 0)
        {
            EntityKind = entityKind;
            Key = key;
            Target = target;
            Offset = offset;
            ValueType = valueType;
            MinValue = minValue;
            MaxValue = maxValue;
            BitMask = bitMask;
        }

        public int ByteWidth
        {
            get
            {
                switch (ValueType)
                {
                    case ExtendedRamValueType.Int32: return 4;
                    case ExtendedRamValueType.Int16:
                    case ExtendedRamValueType.UInt16: return 2;
                    default: return 1;
                }
            }
        }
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
        //         +0x150 CLUB_FINANCE*
        // - NATION: +0x18..+0x20 std::vector<TEAM*> (mainTeamPtr + 0xA8 = int16 Reputation)
        public const int RecordDbIndexOffset = 0x08;
        public const int RecordUniqueIdOffset = 0x0C;
        public const int EntityTeamsVecBeginOffset = 0x18;
        public const int EntityTeamsVecEndOffset = 0x20;
        public const int TeamReputationOffset = 0xA8;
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

            // ---- 1. CLUB + CLUB_FINANCE + MAIN TEAM (12 disassembly-verified fields) ----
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
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "training_facilities", ExtendedRamFieldTarget.EntityDirect, 0x120, ExtendedRamValueType.SByte, 1, 20),
                "training", "trainingfacilities", "cơ sở tập luyện", "training facilities");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "club_morale", ExtendedRamFieldTarget.EntityDirect, 0x121, ExtendedRamValueType.SByte, 1, 20),
                "morale", "clubmorale", "tinh thần câu lạc bộ", "club morale");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "youth_facilities", ExtendedRamFieldTarget.EntityDirect, 0x12B, ExtendedRamValueType.SByte, 1, 20),
                "youthfacilities", "cơ sở đào tạo trẻ", "youth facilities");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "junior_coaching", ExtendedRamFieldTarget.EntityDirect, 0x12C, ExtendedRamValueType.SByte, 1, 20),
                "youth_coaching", "juniorcoaching", "huấn luyện trẻ", "junior coaching");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "youth_recruitment", ExtendedRamFieldTarget.EntityDirect, 0x12D, ExtendedRamValueType.SByte, 1, 20),
                "youthrecruitment", "tuyển trạch trẻ", "tuyển mộ trẻ", "youth recruitment");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "world_reputation", ExtendedRamFieldTarget.EntityDirect, 0x166, ExtendedRamValueType.Int16, 0, 10000),
                "worldreputation", "danh tiếng thế giới", "world reputation");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Club, "reputation", ExtendedRamFieldTarget.MainTeamPtr, TeamReputationOffset, ExtendedRamValueType.Int16, 0, 10000),
                "club_reputation", "danh tiếng", "danh tiếng câu lạc bộ", "club reputation");

            // ---- 2. NATION (6 disassembly-verified fields) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "youth_rating", ExtendedRamFieldTarget.EntityDirect, 0x86C, ExtendedRamValueType.Int16, 1, 200),
                "youthrating", "chỉ số đào tạo trẻ", "youth rating");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "reputation", ExtendedRamFieldTarget.MainTeamPtr, TeamReputationOffset, ExtendedRamValueType.Int16, 0, 10000),
                "nation_reputation", "danh tiếng", "danh tiếng quốc gia", "nation reputation");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "game_importance", ExtendedRamFieldTarget.EntityDirect, 0x87D, ExtendedRamValueType.Byte, 0, 4),
                "gameimportance", "tầm quan trọng bóng đá", "game importance");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fifa_full_member", ExtendedRamFieldTarget.EntityDirect, 0x87F, ExtendedRamValueType.BoolByte, 0, 1),
                "fifafullmember", "thành viên fifa", "fifa full member");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "fa_financial_power", ExtendedRamFieldTarget.EntityDirect, 0x883, ExtendedRamValueType.Byte, 0, 20),
                "fafinancialpower", "tiềm lực tài chính liên đoàn", "fa financial power");
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Nation, "state_of_development", ExtendedRamFieldTarget.EntityDirect, 0x88A, ExtendedRamValueType.Byte, 0, 3),
                "stateofdevelopment", "mức độ phát triển", "state of development");

            // ---- 3. STADIUM (6 disassembly-verified fields) ----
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

            // ---- 4. COMPETITION (5 disassembly-verified fields) ----
            Add(new ExtendedRamFieldSpec(ExtendedRamEntityKind.Competition, "reputation", ExtendedRamFieldTarget.EntityDirect, 0x188, ExtendedRamValueType.Int16, 0, 10000),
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
            if (ptr == IntPtr.Zero || !_mem.IsReadable(ptr, 0x100))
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
                        if (retryPtr != IntPtr.Zero && _mem.IsReadable(retryPtr, 0x100))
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

                case ExtendedRamFieldTarget.MainTeamPtr:
                {
                    IntPtr vecSlot = new IntPtr(baseEntityPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset);
                    if (!_mem.IsReadable(vecSlot, 16)) return FailAddr("teams_vec_unreadable", out error);
                    IntPtr vecBegin = _mem.ReadPtr(vecSlot);
                    IntPtr vecEnd = _mem.ReadPtr(new IntPtr(baseEntityPtr.ToInt64() + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset));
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
    }

    internal sealed partial class BridgeController
    {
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
    }
}
