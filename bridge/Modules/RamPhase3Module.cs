using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using FM.GamePlugin;
using FM.UI;

namespace FM27StudioBridge
{
    internal static class RamPhase3Offsets
    {
        // All offsets below are strictly READ-ONLY and verified directly from game_plugin.dll disassembly (FM27):
        //
        // 1. db::DATABASE_TABLE<db::INJURY> (PE+RTTI self-resolved via GamePluginPeResolver):
        //    - db::DATABASE + InjuryTableOffset (+0x40 PE-resolved, confirmed in g_DATABASE::GetTable(6))
        //    - +InjuryTableIndexVecOffset (+0x60 PE-resolved): inline std::vector<INJURY*> begin/end
        //    - +InjuryTableVecOffset (+0x80 PE-resolved): pointer to std::vector<INJURY*>
        //
        // 2. db::INJURY (verified in INJURY::GetProperty @ 0x1830D5830):
        //    - +0x08: int32 DbIndex
        //    - +0x0C: uint32 UniqueId
        //    - +0x18: sicore::STRING* Name (4CC 'Inam')
        //    - +0x20: sicore::STRING* ShortName (4CC 'Isnm')
        //    - +0x38: int16 MinDays (4CC 'Imnd')
        //    - +0x3A: int16 ExtraDays (4CC 'Iexd'; maxDays = minDays + extraDays)
        //    - +0x64: sbyte Category (4CC 'icla'; 0xFE = deleted sentinel 'DELE')
        //    - +0x65: sbyte Seriousness (4CC 'iscl')
        //    - +0x6B: byte Contagious (4CC 'Icon')
        //    - +0x6C: sbyte Severity (4CC 'inSr')
        //    - +0x71: byte IsRecurring (4CC 'Irec')
        public const int InjuryRecordDbIndexOffset = 0x08;
        public const int InjuryRecordUidOffset = 0x0C;
        public const int InjuryRecordNamePtrOffset = 0x18;
        public const int InjuryRecordShortNamePtrOffset = 0x20;
        public const int InjuryRecordMinDaysOffset = 0x38;
        public const int InjuryRecordExtraDaysOffset = 0x3A;
        public const int InjuryRecordCategoryOffset = 0x64;
        public const int InjuryRecordSeriousnessOffset = 0x65;
        public const int InjuryRecordContagiousOffset = 0x6B;
        public const int InjuryRecordSeverityOffset = 0x6C;
        public const int InjuryRecordIsRecurringOffset = 0x71;
        public const int InjuryRecordMinReadableBytes = 0x74;
        public const byte InjuryDeletedCategorySentinel = 0xFE;
        public const int MaxInjuryTableCount = 4096;

        // 3. db::ACTUAL_PERSON contract & relationship pointers (verified from ACTUAL_PERSON vtable & GetRelationships):
        //    - +0x50: std::vector<RELATIONSHIP>* (16-byte stride; verified in ACTUAL_PERSON::GetRelationships @ 0x183192B70)
        //    - +0x80: db::CONTRACT* MainContract (verified in ACTUAL_PERSON::GetMainContract slot +0x3C0 @ 0x18199D620)
        //    - +0x88: db::CONTRACT* SecondaryContract (verified in ACTUAL_PERSON slot +0x3C8 @ 0x18199D600)
        public const int ActualPersonRelationshipsVecPtrOffset = 0x50;
        public const int ActualPersonMainContractPtrOffset = 0x80;
        public const int ActualPersonSecondaryContractPtrOffset = 0x88;

        // 4. db::RELATIONSHIP element (16 bytes; verified @ 0x1819CB500 & 0x183192D19):
        //    - +0x00: void* TargetPtr (CLUB* / NATION* / PERSON*)
        //    - +0x0A: byte TargetKind
        //    - +0x0B: byte RelationshipType
        public const int RelationshipElementStride = 16;
        public const int RelationshipTargetPtrOffset = 0x00;
        public const int RelationshipTargetKindOffset = 0x0A;
        public const int RelationshipTypeOffset = 0x0B;
        public const int MaxRelationshipsRead = 64;

        // 5. db::CONTRACT / db::FULL_CONTRACT (verified from CONTRACT::GetProperty & inline virtual getters @ 0x18031E7D0..0x18031EB08):
        //    - +0x10: db::CLUB* / TEAM_CONTAINER* ClubPtr
        //    - +0x20: int32 WeeklyWage (verified via `imul r9d, eax, 52` @ 0x181B00C99)
        //    - +0x2B: byte Flags (bit 0x08 = rolling/month-to-month flag, verified @ 0x18241B153)
        //    - +0x44: uint16 StartDayOfYear (& 0x1FF), +0x46: uint16 StartYear (verified @ 0x181B006EE)
        //    - +0x48: uint16 ExpiryDayOfYear (& 0x1FF), +0x4A: uint16 ExpiryYear (verified @ 0x18031EAF3 / 0x18241B159)
        //    - +0x58: sbyte TransferType (4CC 'CtrT' @ 0x181B02887)
        //    - +0x5D: sbyte SquadNumber (4CC 'Csqn' @ 0x181B02BD8; -1 = unset)
        //    - FULL_CONTRACT only:
        //      +0x68..+0x70: std::vector<BONUS_8B> (8-byte stride; verified @ 0x1824119C2)
        //      +0x80..+0x88: std::vector<CLAUSE_32B> (32-byte stride; verified @ 0x18031E9A0)
        //      +0xC2: byte Job (4CC 'Sjob' @ 0x18240FE3B)
        //      +0xC4: sbyte SquadStatus (4CC 'PMsq' @ 0x18240FCF2)
        public const int ContractClubPtrOffset = 0x10;
        public const int TeamIsNationalFlagOffset = 0x2F;
        public const int TeamClubPtrOffset = 0x30;
        public const int ClubGenderByteOffset = 0xB9;
        public const int ContractWeeklyWageOffset = 0x20;
        public const int ContractFlagsByteOffset = 0x2B;
        public const byte ContractRollingFlagMask = 0x08;
        public const int ContractStartDayOffset = 0x44;
        public const int ContractStartYearOffset = 0x46;
        public const int ContractExpiryDayOffset = 0x48;
        public const int ContractExpiryYearOffset = 0x4A;
        public const int ContractTransferTypeOffset = 0x58;
        public const int ContractSquadNumberOffset = 0x5D;
        public const int ContractMinReadableBytes = 0x60;

        public const int FullContractBonusesBeginOffset = 0x68;
        public const int FullContractBonusesEndOffset = 0x70;
        public const int FullContractClausesBeginOffset = 0x80;
        public const int FullContractClausesEndOffset = 0x88;
        public const int FullContractJobOffset = 0xC2;
        public const int FullContractSquadStatusOffset = 0xC4;
        public const int FullContractMinReadableBytes = 0xC8;

        // 6. CLUB direct / sub-struct offsets (all already verified in ExtendedRamFieldRegistry):
        public const int ClubBalanceOffset = 0x0C;
        public const int ClubAvgTicketPriceOffset = 0x10;
        public const int ClubAvgSeasonTicketPriceOffset = 0x14;
        public const int ClubTransferEmbargoTypeOffset = 0x30;
        public const int ClubInAdministrationByteOffset = 0x33;
        public const byte ClubInAdministrationBitMask = 0x02;
        public const int ClubSugarDaddyOffset = 0x34;
        public const int ClubTransferBudgetOffset = 0x7C4;
        public const int ClubWageBudgetOffset = 0x808;
        public const int ClubCorporateFacilitiesOffset = 0x8AD;
        public const int ClubFinanceMinReadableBytes = 0x8B0;

        public const int ClubSeasonTicketHoldersOffset = 0xC0;
        public const int ClubSocialMediaFollowersOffset = 0xF8;
        public const int ClubTrainingFacilitiesOffset = 0x120;
        public const int ClubMoraleOffset = 0x121;
        public const int ClubYouthImportanceOffset = 0x126;
        public const int ClubYouthFacilitiesOffset = 0x12B;
        public const int ClubJuniorCoachingOffset = 0x12C;
        public const int ClubYouthRecruitmentOffset = 0x12D;

        public const int ClubAvgAttendanceOffset = 0x68;
        public const int ClubMinAttendanceOffset = 0x6C;
        public const int ClubMaxAttendanceOffset = 0x70;

        public const int ClubWorldReputationOffset = 0x166;
    }

    internal sealed class RamInjuryRecord
    {
        public int DbIndex;
        public long Uid;
        public string Name = "";
        public string ShortName = "";
        public int MinDays;
        public int ExtraDays;
        public int MaxDays;
        public int Category;
        public int Seriousness;
        public int Severity;
        public bool Contagious;
        public bool IsRecurring;
        public string RefKey = "";
    }

    internal sealed class RamClubFinancesSnapshot
    {
        public bool Ok;
        public long ClubUid;
        public int ClubDbIndex = -1;
        public long ElapsedMs;
        public int? Balance;
        public int? TransferBudget;
        public int? WageBudget;
        public int? SugarDaddy;
        public int? TransferEmbargoType;
        public bool? InAdministration;
        public float? AvgTicketPrice;
        public float? AvgSeasonTicketPrice;
        public int? CorporateFacilities;
        public int? TrainingFacilities;
        public int? YouthFacilities;
        public int? JuniorCoaching;
        public int? YouthRecruitment;
        public int? YouthImportance;
        public int? ClubMorale;
        public int? SeasonTicketHolders;
        public int? SocialMediaFollowers;
        public int? AvgAttendance;
        public int? MinAttendance;
        public int? MaxAttendance;
        public int? WorldReputation;
        public int? Reputation;
        public string Error = "";
    }

    internal sealed class RamPersonContractSnapshot
    {
        public string ContractKind = "contract";
        public long ClubUid;
        public int ClubDbIndex = -1;
        public string ClubRefKey = "";
        public int WeeklyWage;
        public long AnnualWage;
        public bool IsRolling;
        public string StartDateIso = "";
        public string ExpiryDateIso = "";
        public int TransferType;
        public int? SquadNumber;
        public int? Job;
        public int? SquadStatus;
        public int? BonusCount;
        public int? ClauseCount;
        public int? MinReleaseFee;
        public List<RamContractClauseEntry> Clauses = new List<RamContractClauseEntry>();
        public List<RamContractClauseEntry> Bonuses = new List<RamContractClauseEntry>();
        public List<RamContractClauseEntry> ReleaseClauses = new List<RamContractClauseEntry>();
    }

    internal sealed class RamPersonRelationshipEntry
    {
        public int TargetKind;
        public int RelationshipType;
        public string EntityKind = "unknown";
        public int TargetDbIndex = -1;
        public long TargetUid;
        public string TargetRefKey = "";
    }

    internal sealed class RamPersonIntelSnapshot
    {
        public bool Ok;
        public long Uid;
        public int DbIndex = -1;
        public string RefKey = "";
        public string RamClass = "Unknown";
        public bool IsNewgen;
        public long ElapsedMs;
        public string PrimaryLanguageName = "";
        public List<RamPersonSpokenLanguage> Languages = new List<RamPersonSpokenLanguage>();

        // Verified ACTUAL_PERSON + PERSON + ACTUAL_PLAYER/NON_PLAYER extended fields
        public bool HasActualPerson;
        public int DobYear;
        public int DobDayOfYear;
        public string DobIso = "";
        public int IntlCaps;
        public int IntlGoals;
        public int U21Caps;
        public int U21Goals;

        public bool HasPersonality;
        public int Adaptability;
        public int Ambition;
        public int Loyalty;
        public int Pressure;
        public int Professionalism;
        public int Sportsmanship;
        public int Temperament;
        public int Controversy;

        public bool HasPlayerMetrics;
        public int PlayerCa;
        public int PlayerPa;
        public int PlayerHomeRep;
        public int PlayerCurrentRep;
        public int PlayerWorldRep;
        public int PlayerHeight;
        public int PlayerSharpness;
        public int PlayerFatigue;
        public int PlayerCondition;
        public int PlayerMorale;
        public int PlayerConsistency;
        public int PlayerImportantMatches;
        public int PlayerInjuryProneness;
        public int PlayerVersatility;
        public int PlayerDirtiness;

        public bool HasStaffMetrics;
        public int StaffCa;
        public int StaffPa;
        public int StaffHomeRep;
        public int StaffCurrentRep;
        public int StaffWorldRep;

        public RamPersonContractSnapshot Contract;
        public RamPersonContractSnapshot SecondaryContract;
        public List<RamPersonRelationshipEntry> Relationships = new List<RamPersonRelationshipEntry>();
        public string Error = "";
    }

    internal static class RamPhase3Helper
    {
        public static string FormatGameDateIso(int year, int rawDayOfYear)
        {
            if (year < 1900 || year > 2200) return "";
            int dayOfYear = rawDayOfYear & 0x1FF;
            if (dayOfYear < 0 || dayOfYear > 366) return "";
            int maxDay = DateTime.IsLeapYear(year) ? 365 : 364;
            if (dayOfYear > maxDay) dayOfYear = maxDay;
            try
            {
                DateTime dt = new DateTime(year, 1, 1).AddDays(dayOfYear);
                return dt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            }
            catch
            {
                return "";
            }
        }

        public static string SerializeInjuriesJson(List<RamInjuryRecord> injuries, long elapsedMs, string source = "ram")
        {
            int count = injuries?.Count ?? 0;
            var sb = new StringBuilder(128 + count * 160);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"source\":{MiniJson.Esc(source ?? "ram")},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            sb.Append($"\"count\":{MiniJson.Num(count)},");
            sb.Append("\"injuries\":[");
            if (injuries != null)
            {
                for (int i = 0; i < injuries.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var r = injuries[i];
                    sb.Append("{");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(r.DbIndex)},");
                    sb.Append($"\"uid\":{MiniJson.Num(r.Uid)},");
                    sb.Append($"\"name\":{MiniJson.Esc(r.Name ?? "")},");
                    sb.Append($"\"shortName\":{MiniJson.Esc(r.ShortName ?? "")},");
                    sb.Append($"\"minDays\":{MiniJson.Num(r.MinDays)},");
                    sb.Append($"\"extraDays\":{MiniJson.Num(r.ExtraDays)},");
                    sb.Append($"\"maxDays\":{MiniJson.Num(r.MaxDays)},");
                    sb.Append($"\"category\":{MiniJson.Num(r.Category)},");
                    sb.Append($"\"seriousness\":{MiniJson.Num(r.Seriousness)},");
                    sb.Append($"\"severity\":{MiniJson.Num(r.Severity)},");
                    sb.Append($"\"contagious\":{(r.Contagious ? "true" : "false")},");
                    sb.Append($"\"isRecurring\":{(r.IsRecurring ? "true" : "false")},");
                    sb.Append($"\"refKey\":{MiniJson.Esc(r.RefKey ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        public static string SerializeClubFinancesJson(RamClubFinancesSnapshot snap)
        {
            if (snap == null || !snap.Ok)
            {
                string err = snap?.Error ?? "club_finances_unavailable";
                return $"{{\"ok\":false,\"source\":\"ram\",\"clubUid\":{MiniJson.Num(snap?.ClubUid ?? 0)},\"clubDbIndex\":{MiniJson.Num(snap?.ClubDbIndex ?? -1)},\"elapsedMs\":{MiniJson.Num(snap?.ElapsedMs ?? 0)},\"error\":{MiniJson.Esc(err)}}}";
            }

            var sb = new StringBuilder(640);
            sb.Append("{");
            sb.Append("\"ok\":true,\"source\":\"ram\",");
            sb.Append($"\"clubUid\":{MiniJson.Num(snap.ClubUid)},");
            sb.Append($"\"clubDbIndex\":{MiniJson.Num(snap.ClubDbIndex)},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(snap.ElapsedMs)},");
            AppendNullableInt(sb, "balance", snap.Balance, true);
            AppendNullableInt(sb, "transferBudget", snap.TransferBudget, true);
            AppendNullableInt(sb, "wageBudget", snap.WageBudget, true);
            AppendNullableInt(sb, "sugarDaddy", snap.SugarDaddy, true);
            AppendNullableInt(sb, "transferEmbargoType", snap.TransferEmbargoType, true);
            AppendNullableBool(sb, "inAdministration", snap.InAdministration, true);
            AppendNullableFloat(sb, "avgTicketPrice", snap.AvgTicketPrice, true);
            AppendNullableFloat(sb, "avgSeasonTicketPrice", snap.AvgSeasonTicketPrice, true);
            AppendNullableInt(sb, "corporateFacilities", snap.CorporateFacilities, true);
            AppendNullableInt(sb, "trainingFacilities", snap.TrainingFacilities, true);
            AppendNullableInt(sb, "youthFacilities", snap.YouthFacilities, true);
            AppendNullableInt(sb, "juniorCoaching", snap.JuniorCoaching, true);
            AppendNullableInt(sb, "youthRecruitment", snap.YouthRecruitment, true);
            AppendNullableInt(sb, "youthImportance", snap.YouthImportance, true);
            AppendNullableInt(sb, "clubMorale", snap.ClubMorale, true);
            AppendNullableInt(sb, "seasonTicketHolders", snap.SeasonTicketHolders, true);
            AppendNullableInt(sb, "socialMediaFollowers", snap.SocialMediaFollowers, true);
            AppendNullableInt(sb, "avgAttendance", snap.AvgAttendance, true);
            AppendNullableInt(sb, "minAttendance", snap.MinAttendance, true);
            AppendNullableInt(sb, "maxAttendance", snap.MaxAttendance, true);
            AppendNullableInt(sb, "worldReputation", snap.WorldReputation, true);
            AppendNullableInt(sb, "reputation", snap.Reputation, false);
            sb.Append("}");
            return sb.ToString();
        }

        public static string SerializePersonIntelJson(RamPersonIntelSnapshot snap)
        {
            if (snap == null || !snap.Ok)
            {
                string err = snap?.Error ?? "person_intel_unavailable";
                return $"{{\"ok\":false,\"source\":\"ram\",\"uid\":{MiniJson.Num(snap?.Uid ?? 0)},\"dbIndex\":{MiniJson.Num(snap?.DbIndex ?? -1)},\"refKey\":{MiniJson.Esc(snap?.RefKey ?? "")},\"elapsedMs\":{MiniJson.Num(snap?.ElapsedMs ?? 0)},\"error\":{MiniJson.Esc(err)}}}";
            }

            var sb = new StringBuilder(1536);
            sb.Append("{");
            sb.Append("\"ok\":true,\"source\":\"ram\",");
            sb.Append($"\"uid\":{MiniJson.Num(snap.Uid)},");
            sb.Append($"\"dbIndex\":{MiniJson.Num(snap.DbIndex)},");
            sb.Append($"\"refKey\":{MiniJson.Esc(snap.RefKey ?? "")},");
            sb.Append($"\"ramClass\":{MiniJson.Esc(snap.RamClass ?? "Unknown")},");
            sb.Append($"\"isNewgen\":{(snap.IsNewgen ? "true" : "false")},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(snap.ElapsedMs)},");
            sb.Append($"\"primaryLanguageName\":{MiniJson.Esc(snap.PrimaryLanguageName ?? "")},");
            sb.Append("\"languages\":[");
            if (snap.Languages != null)
            {
                for (int i = 0; i < snap.Languages.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var lang = snap.Languages[i];
                    sb.Append("{");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(lang.DbIndex)},");
                    sb.Append($"\"uid\":{MiniJson.Num(lang.Uid)},");
                    sb.Append($"\"name\":{MiniJson.Esc(lang.Name ?? "")},");
                    sb.Append($"\"refKey\":{MiniJson.Esc(lang.RefKey ?? "")},");
                    sb.Append($"\"proficiency\":{MiniJson.Num(lang.Proficiency)},");
                    sb.Append($"\"cannotSpeak\":{(lang.CannotSpeak ? "true" : "false")},");
                    sb.Append($"\"isPrimary\":{(lang.IsPrimary ? "true" : "false")}");
                    sb.Append("}");
                }
            }
            sb.Append("],");

            // Extended sub-object
            sb.Append("\"extended\":{");
            sb.Append($"\"hasActualPerson\":{(snap.HasActualPerson ? "true" : "false")},");
            sb.Append($"\"dobYear\":{MiniJson.Num(snap.DobYear)},");
            sb.Append($"\"dobDayOfYear\":{MiniJson.Num(snap.DobDayOfYear)},");
            sb.Append($"\"dobIso\":{MiniJson.Esc(snap.DobIso ?? "")},");
            sb.Append($"\"intlCaps\":{MiniJson.Num(snap.IntlCaps)},");
            sb.Append($"\"intlGoals\":{MiniJson.Num(snap.IntlGoals)},");
            sb.Append($"\"u21Caps\":{MiniJson.Num(snap.U21Caps)},");
            sb.Append($"\"u21Goals\":{MiniJson.Num(snap.U21Goals)},");

            if (snap.HasPersonality)
            {
                sb.Append("\"personality\":{");
                sb.Append($"\"adaptability\":{MiniJson.Num(snap.Adaptability)},");
                sb.Append($"\"ambition\":{MiniJson.Num(snap.Ambition)},");
                sb.Append($"\"loyalty\":{MiniJson.Num(snap.Loyalty)},");
                sb.Append($"\"pressure\":{MiniJson.Num(snap.Pressure)},");
                sb.Append($"\"professionalism\":{MiniJson.Num(snap.Professionalism)},");
                sb.Append($"\"sportsmanship\":{MiniJson.Num(snap.Sportsmanship)},");
                sb.Append($"\"temperament\":{MiniJson.Num(snap.Temperament)},");
                sb.Append($"\"controversy\":{MiniJson.Num(snap.Controversy)}");
                sb.Append("},");
            }
            else
            {
                sb.Append("\"personality\":null,");
            }

            if (snap.HasPlayerMetrics)
            {
                sb.Append("\"player\":{");
                sb.Append($"\"ca\":{MiniJson.Num(snap.PlayerCa)},");
                sb.Append($"\"pa\":{MiniJson.Num(snap.PlayerPa)},");
                sb.Append($"\"homeReputation\":{MiniJson.Num(snap.PlayerHomeRep)},");
                sb.Append($"\"currentReputation\":{MiniJson.Num(snap.PlayerCurrentRep)},");
                sb.Append($"\"worldReputation\":{MiniJson.Num(snap.PlayerWorldRep)},");
                sb.Append($"\"height\":{MiniJson.Num(snap.PlayerHeight)},");
                sb.Append($"\"sharpness\":{MiniJson.Num(snap.PlayerSharpness)},");
                sb.Append($"\"fatigue\":{MiniJson.Num(snap.PlayerFatigue)},");
                sb.Append($"\"condition\":{MiniJson.Num(snap.PlayerCondition)},");
                sb.Append($"\"morale\":{MiniJson.Num(snap.PlayerMorale)},");
                sb.Append($"\"consistency\":{MiniJson.Num(snap.PlayerConsistency)},");
                sb.Append($"\"importantMatches\":{MiniJson.Num(snap.PlayerImportantMatches)},");
                sb.Append($"\"injuryProneness\":{MiniJson.Num(snap.PlayerInjuryProneness)},");
                sb.Append($"\"versatility\":{MiniJson.Num(snap.PlayerVersatility)},");
                sb.Append($"\"dirtiness\":{MiniJson.Num(snap.PlayerDirtiness)}");
                sb.Append("},");
            }
            else
            {
                sb.Append("\"player\":null,");
            }

            if (snap.HasStaffMetrics)
            {
                sb.Append("\"staff\":{");
                sb.Append($"\"ca\":{MiniJson.Num(snap.StaffCa)},");
                sb.Append($"\"pa\":{MiniJson.Num(snap.StaffPa)},");
                sb.Append($"\"homeReputation\":{MiniJson.Num(snap.StaffHomeRep)},");
                sb.Append($"\"currentReputation\":{MiniJson.Num(snap.StaffCurrentRep)},");
                sb.Append($"\"worldReputation\":{MiniJson.Num(snap.StaffWorldRep)}");
                sb.Append("}");
            }
            else
            {
                sb.Append("\"staff\":null");
            }
            sb.Append("},");

            sb.Append("\"contract\":");
            AppendContractJson(sb, snap.Contract);
            sb.Append(",\"secondaryContract\":");
            AppendContractJson(sb, snap.SecondaryContract);
            sb.Append(",\"relationships\":{\"count\":");
            int relCount = snap.Relationships?.Count ?? 0;
            sb.Append(MiniJson.Num(relCount));
            sb.Append(",\"entries\":[");
            if (snap.Relationships != null)
            {
                for (int i = 0; i < snap.Relationships.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var rel = snap.Relationships[i];
                    sb.Append("{");
                    sb.Append($"\"targetKind\":{MiniJson.Num(rel.TargetKind)},");
                    sb.Append($"\"relationshipType\":{MiniJson.Num(rel.RelationshipType)},");
                    sb.Append($"\"entityKind\":{MiniJson.Esc(rel.EntityKind ?? "unknown")},");
                    sb.Append($"\"targetDbIndex\":{MiniJson.Num(rel.TargetDbIndex)},");
                    sb.Append($"\"targetUid\":{MiniJson.Num(rel.TargetUid)},");
                    sb.Append($"\"targetRefKey\":{MiniJson.Esc(rel.TargetRefKey ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]}}");
            return sb.ToString();
        }

        private static void AppendContractJson(StringBuilder sb, RamPersonContractSnapshot c)
        {
            if (c == null)
            {
                sb.Append("null");
                return;
            }
            sb.Append("{");
            sb.Append($"\"contractKind\":{MiniJson.Esc(c.ContractKind ?? "contract")},");
            sb.Append($"\"clubUid\":{MiniJson.Num(c.ClubUid)},");
            sb.Append($"\"clubDbIndex\":{MiniJson.Num(c.ClubDbIndex)},");
            sb.Append($"\"clubRefKey\":{MiniJson.Esc(c.ClubRefKey ?? "")},");
            sb.Append($"\"weeklyWage\":{MiniJson.Num(c.WeeklyWage)},");
            sb.Append($"\"annualWage\":{MiniJson.Num(c.AnnualWage)},");
            sb.Append($"\"isRolling\":{(c.IsRolling ? "true" : "false")},");
            sb.Append($"\"startDateIso\":{MiniJson.Esc(c.StartDateIso ?? "")},");
            sb.Append($"\"expiryDateIso\":{MiniJson.Esc(c.ExpiryDateIso ?? "")},");
            sb.Append($"\"transferType\":{MiniJson.Num(c.TransferType)},");
            AppendNullableInt(sb, "squadNumber", c.SquadNumber, true);
            AppendNullableInt(sb, "job", c.Job, true);
            AppendNullableInt(sb, "squadStatus", c.SquadStatus, true);
            AppendNullableInt(sb, "bonusCount", c.BonusCount, true);
            AppendNullableInt(sb, "clauseCount", c.ClauseCount, true);
            AppendNullableInt(sb, "minReleaseFee", c.MinReleaseFee, true);
            sb.Append("\"clauses\":");
            RamPhase4ClauseHelper.AppendClauseListJson(sb, c.Clauses);
            sb.Append(",\"bonuses\":");
            RamPhase4ClauseHelper.AppendClauseListJson(sb, c.Bonuses);
            sb.Append(",\"releaseClauses\":");
            RamPhase4ClauseHelper.AppendClauseListJson(sb, c.ReleaseClauses);
            sb.Append("}");
        }

        private static void AppendNullableInt(StringBuilder sb, string key, int? val, bool trailingComma)
        {
            sb.Append($"\"{key}\":");
            if (val.HasValue) sb.Append(MiniJson.Num(val.Value));
            else sb.Append("null");
            if (trailingComma) sb.Append(",");
        }

        private static void AppendNullableBool(StringBuilder sb, string key, bool? val, bool trailingComma)
        {
            sb.Append($"\"{key}\":");
            if (val.HasValue) sb.Append(val.Value ? "true" : "false");
            else sb.Append("null");
            if (trailingComma) sb.Append(",");
        }

        private static void AppendNullableFloat(StringBuilder sb, string key, float? val, bool trailingComma)
        {
            sb.Append($"\"{key}\":");
            if (val.HasValue && !float.IsNaN(val.Value) && !float.IsInfinity(val.Value))
                sb.Append(val.Value.ToString("0.##", CultureInfo.InvariantCulture));
            else
                sb.Append("null");
            if (trailingComma) sb.Append(",");
        }
    }

    // Strictly READ-ONLY RAM Phase 3 readers:
    // - db::DATABASE_TABLE<db::INJURY> (PE+RTTI self-resolved)
    // - Unified Club Finances snapshot (CLUB_FINANCE + CLUB_EXTRA + ATTENDANCE + MAIN_TEAM + CLUB)
    // - Unified Person Intelligence snapshot (ACTUAL_PERSON + CONTRACT + RELATIONSHIPS + LANGUAGES + EXTENDED)
    // ZERO RAM mutations anywhere in this module!
    internal sealed partial class HybridRamEngine
    {
        private readonly object _injuryCacheLock = new object();
        private IntPtr _injuryCacheIdxBegin;
        private int _injuryCacheIdxCount;
        private IntPtr _injuryCacheUidBegin;
        private int _injuryCacheUidCount;
        private List<RamInjuryRecord> _injuryCacheList;

        internal void InvalidateInjuryCache()
        {
            lock (_injuryCacheLock)
            {
                _injuryCacheIdxBegin = IntPtr.Zero;
                _injuryCacheIdxCount = 0;
                _injuryCacheUidBegin = IntPtr.Zero;
                _injuryCacheUidCount = 0;
                _injuryCacheList = null;
            }
        }

        public bool TryGetInjuryTableVectors(
            out IntPtr indexBeginPtr,
            out int indexCount,
            out IntPtr uidVecBeginPtr,
            out int uidVecCount,
            out string error)
        {
            indexBeginPtr = IntPtr.Zero;
            indexCount = 0;
            uidVecBeginPtr = IntPtr.Zero;
            uidVecCount = 0;
            error = "";

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                return false;
            }

            if (_layout == null || !_layout.HasInjuryTable)
            {
                error = "injury_table_not_resolved";
                return false;
            }

            long modBase = _moduleBase.ToInt64();
            IntPtr tableSlot = new IntPtr(modBase + _layout.DatabaseInstanceRva + _layout.InjuryTableOffset);
            if (!_mem.IsReadable(tableSlot, 8))
            {
                error = "injury_table_slot_unreadable";
                return false;
            }

            IntPtr tablePtr = _mem.ReadPtr(tableSlot);
            int minTableRead = Math.Max(
                _layout.InjuryTableIndexVecOffset > 0 ? _layout.InjuryTableIndexVecOffset + 16 : 0,
                _layout.InjuryTableVecOffset > 0 ? _layout.InjuryTableVecOffset + 8 : 0);
            if (tablePtr == IntPtr.Zero || minTableRead <= 0 || !_mem.IsReadable(tablePtr, minTableRead))
            {
                error = "injury_table_null_or_unreadable";
                return false;
            }

            IntPtr actualVt = _mem.ReadPtr(tablePtr);
            IntPtr expectedVt = new IntPtr(modBase + _layout.InjuryDbTableVtableRva);
            if (actualVt != expectedVt)
            {
                error = $"injury_table_vtable_mismatch(0x{actualVt.ToInt64():X}!=0x{expectedVt.ToInt64():X})";
                return false;
            }

            if (_layout.InjuryTableIndexVecOffset > 0)
            {
                long idxSlot = tablePtr.ToInt64() + _layout.InjuryTableIndexVecOffset;
                IntPtr idxBegin = _mem.ReadPtr(new IntPtr(idxSlot));
                IntPtr idxEnd = _mem.ReadPtr(new IntPtr(idxSlot + 8L));
                long bytes = idxEnd.ToInt64() - idxBegin.ToInt64();
                if (idxBegin != IntPtr.Zero && bytes > 0 && (bytes & 7L) == 0)
                {
                    long cnt = bytes / 8L;
                    if (cnt >= 1 && cnt <= RamPhase3Offsets.MaxInjuryTableCount)
                    {
                        indexBeginPtr = idxBegin;
                        indexCount = (int)cnt;
                    }
                }
            }

            if (_layout.InjuryTableVecOffset > 0)
            {
                IntPtr vecPtr = _mem.ReadPtr(new IntPtr(tablePtr.ToInt64() + _layout.InjuryTableVecOffset));
                if (vecPtr != IntPtr.Zero && _mem.IsReadable(vecPtr, 16))
                {
                    IntPtr uBegin = _mem.ReadPtr(vecPtr);
                    IntPtr uEnd = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8L));
                    long bytes = uEnd.ToInt64() - uBegin.ToInt64();
                    if (uBegin != IntPtr.Zero && bytes > 0 && (bytes & 7L) == 0)
                    {
                        long cnt = bytes / 8L;
                        if (cnt >= 1 && cnt <= RamPhase3Offsets.MaxInjuryTableCount)
                        {
                            uidVecBeginPtr = uBegin;
                            uidVecCount = (int)cnt;
                        }
                    }
                }
            }

            if (indexCount == 0 && uidVecCount == 0)
            {
                error = "injury_vectors_empty_or_invalid";
                return false;
            }

            return true;
        }

        public int TryGetInjuryCount()
        {
            if (!TryGetInjuryTableVectors(out _, out int idxCnt, out _, out int uidCnt, out _))
                return 0;
            return idxCnt > 0 ? idxCnt : uidCnt;
        }

        private bool TryReadSingleInjuryRecord(
            ILiveRamAccessor mem,
            IntPtr injPtr,
            byte[] scratchBuf,
            int expectedDbIndex,
            out RamInjuryRecord rec)
        {
            rec = null;
            if (injPtr == IntPtr.Zero || !mem.IsReadable(injPtr, RamPhase3Offsets.InjuryRecordMinReadableBytes))
                return false;

            if (_layout != null && _layout.InjuryTypeDescRva != 0 && !TryVerifyObjectRtti(injPtr, _layout.InjuryTypeDescRva))
                return false;

            long baseAddr = injPtr.ToInt64();
            byte rawCat = mem.ReadByte(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordCategoryOffset));
            if (rawCat == RamPhase3Offsets.InjuryDeletedCategorySentinel)
                return false;

            int dbIdx = mem.ReadInt32(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordDbIndexOffset));
            if (dbIdx < 0 || dbIdx >= RamPhase3Offsets.MaxInjuryTableCount)
                return false;
            if (expectedDbIndex >= 0 && dbIdx != expectedDbIndex)
                return false;

            long uid = mem.ReadUInt32(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordUidOffset));
            if (!TryReadSiCoreString(mem, new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordNamePtrOffset), scratchBuf, out string name))
                return false;

            string shortName = "";
            TryReadSiCoreString(mem, new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordShortNamePtrOffset), scratchBuf, out shortName);

            int minDays = mem.ReadInt16(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordMinDaysOffset));
            int extraDays = mem.ReadInt16(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordExtraDaysOffset));
            int maxDays = minDays + (extraDays > 0 ? extraDays : 0);

            sbyte category = unchecked((sbyte)rawCat);
            sbyte seriousness = unchecked((sbyte)mem.ReadByte(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordSeriousnessOffset)));
            bool contagious = mem.ReadByte(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordContagiousOffset)) != 0;
            sbyte severity = unchecked((sbyte)mem.ReadByte(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordSeverityOffset)));
            bool isRecurring = mem.ReadByte(new IntPtr(baseAddr + RamPhase3Offsets.InjuryRecordIsRecurringOffset)) != 0;

            rec = new RamInjuryRecord
            {
                DbIndex = dbIdx,
                Uid = uid,
                Name = name,
                ShortName = shortName ?? "",
                MinDays = minDays,
                ExtraDays = extraDays,
                MaxDays = maxDays,
                Category = category,
                Seriousness = seriousness,
                Severity = severity,
                Contagious = contagious,
                IsRecurring = isRecurring,
                RefKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Injury, uid, dbIdx)
            };
            return true;
        }

        public bool TryReadAllInjuriesRam(out List<RamInjuryRecord> injuries, out string error)
        {
            injuries = null;
            error = "";

            if (!TryGetInjuryTableVectors(out IntPtr idxBegin, out int idxCnt, out IntPtr uidBegin, out int uidCnt, out error))
                return false;

            lock (_injuryCacheLock)
            {
                if (_injuryCacheList != null
                    && _injuryCacheIdxBegin == idxBegin && _injuryCacheIdxCount == idxCnt
                    && _injuryCacheUidBegin == uidBegin && _injuryCacheUidCount == uidCnt)
                {
                    injuries = new List<RamInjuryRecord>(_injuryCacheList);
                    return true;
                }
            }

            bool useIndexVec = idxCnt > 0;
            IntPtr scanBegin = useIndexVec ? idxBegin : uidBegin;
            int scanCount = useIndexVec ? idxCnt : uidCnt;

            var fastMem = new RamReadRegionCache(_mem);
            var built = new List<RamInjuryRecord>(scanCount);
            var seenIdx = new HashSet<int>();
            byte[] strBuf = new byte[256];
            long baseAddr = scanBegin.ToInt64();

            for (int i = 0; i < scanCount; i++)
            {
                IntPtr slot = new IntPtr(baseAddr + (long)i * 8L);
                if (!fastMem.IsReadable(slot, 8)) continue;
                IntPtr injPtr = fastMem.ReadPtr(slot);
                if (injPtr == IntPtr.Zero) continue;

                int expectedIdx = useIndexVec ? i : -1;
                if (!TryReadSingleInjuryRecord(fastMem, injPtr, strBuf, expectedIdx, out var rec))
                    continue;

                if (seenIdx.Add(rec.DbIndex))
                    built.Add(rec);
            }

            built.Sort((a, b) => a.DbIndex.CompareTo(b.DbIndex));

            lock (_injuryCacheLock)
            {
                _injuryCacheIdxBegin = idxBegin;
                _injuryCacheIdxCount = idxCnt;
                _injuryCacheUidBegin = uidBegin;
                _injuryCacheUidCount = uidCnt;
                _injuryCacheList = built;
            }

            injuries = new List<RamInjuryRecord>(built);
            return true;
        }

        public bool TryReadClubFinancesSnapshotRam(
            long uid,
            int dbIndex,
            out RamClubFinancesSnapshot snapshot,
            out string error)
        {
            var sw = Stopwatch.StartNew();
            snapshot = new RamClubFinancesSnapshot
            {
                ClubUid = uid,
                ClubDbIndex = dbIndex
            };
            error = "";

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                snapshot.Error = error;
                snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if (!TryResolveEntityRecord(ExtendedRamEntityKind.Club, dbIndex, uid, out IntPtr clubPtr, out int resolvedDbIdx, out error))
            {
                snapshot.Error = error;
                snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            long clubAddr = clubPtr.ToInt64();
            long liveUid = _mem.ReadUInt32(new IntPtr(clubAddr + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
            snapshot.ClubUid = liveUid > 0 ? liveUid : uid;
            snapshot.ClubDbIndex = resolvedDbIdx;

            int validSections = 0;

            // 1. Direct CLUB field: world_reputation (+0x166)
            IntPtr worldRepAddr = new IntPtr(clubAddr + RamPhase3Offsets.ClubWorldReputationOffset);
            if (_mem.IsReadable(worldRepAddr, 2))
            {
                snapshot.WorldReputation = _mem.ReadInt16(worldRepAddr);
                validSections++;
            }

            // 2. CLUB_FINANCE* (+0x150, RTTI verified against ClubFinanceTypeDescRva)
            IntPtr finSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.ClubFinancePtrOffset);
            if (_mem.IsReadable(finSlot, 8))
            {
                IntPtr finPtr = _mem.ReadPtr(finSlot);
                bool finRttiOk = finPtr != IntPtr.Zero
                    && _mem.IsReadable(finPtr, RamPhase3Offsets.ClubFinanceMinReadableBytes)
                    && (_layout == null || _layout.ClubFinanceTypeDescRva == 0 || TryVerifyObjectRtti(finPtr, _layout.ClubFinanceTypeDescRva));
                if (finRttiOk)
                {
                    long finAddr = finPtr.ToInt64();
                    snapshot.Balance = _mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubBalanceOffset));
                    snapshot.TransferBudget = _mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubTransferBudgetOffset));
                    snapshot.WageBudget = _mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubWageBudgetOffset));
                    snapshot.SugarDaddy = (sbyte)_mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubSugarDaddyOffset));
                    snapshot.TransferEmbargoType = (sbyte)_mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubTransferEmbargoTypeOffset));
                    snapshot.InAdministration = (_mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubInAdministrationByteOffset)) & RamPhase3Offsets.ClubInAdministrationBitMask) != 0;

                    float ticket = Float32CodecHelper.Int32BitsToFloat(_mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubAvgTicketPriceOffset)));
                    if (!float.IsNaN(ticket) && !float.IsInfinity(ticket))
                        snapshot.AvgTicketPrice = ticket;

                    float seasonTicket = Float32CodecHelper.Int32BitsToFloat(_mem.ReadInt32(new IntPtr(finAddr + RamPhase3Offsets.ClubAvgSeasonTicketPriceOffset)));
                    if (!float.IsNaN(seasonTicket) && !float.IsInfinity(seasonTicket))
                        snapshot.AvgSeasonTicketPrice = seasonTicket;

                    snapshot.CorporateFacilities = (sbyte)_mem.ReadByte(new IntPtr(finAddr + RamPhase3Offsets.ClubCorporateFacilitiesOffset));
                    validSections++;
                }
            }

            // 3. CLUB_EXTRA* (+0x100, structural cluster sanity check on facility ratings)
            IntPtr extraSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.ClubExtraPtrOffset);
            if (_mem.IsReadable(extraSlot, 8))
            {
                IntPtr extraPtr = _mem.ReadPtr(extraSlot);
                if (extraPtr != IntPtr.Zero && _mem.IsReadable(extraPtr, 0x130))
                {
                    long extraAddr = extraPtr.ToInt64();
                    sbyte tr = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubTrainingFacilitiesOffset));
                    sbyte yf = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubYouthFacilitiesOffset));
                    sbyte jc = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubJuniorCoachingOffset));
                    sbyte yr = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubYouthRecruitmentOffset));
                    if (tr >= -1 && tr <= 25 && yf >= -1 && yf <= 25 && jc >= -1 && jc <= 25 && yr >= -1 && yr <= 25)
                    {
                        snapshot.TrainingFacilities = tr;
                        snapshot.ClubMorale = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubMoraleOffset));
                        snapshot.YouthImportance = (sbyte)_mem.ReadByte(new IntPtr(extraAddr + RamPhase3Offsets.ClubYouthImportanceOffset));
                        snapshot.YouthFacilities = yf;
                        snapshot.JuniorCoaching = jc;
                        snapshot.YouthRecruitment = yr;
                        snapshot.SeasonTicketHolders = _mem.ReadInt32(new IntPtr(extraAddr + RamPhase3Offsets.ClubSeasonTicketHoldersOffset));
                        snapshot.SocialMediaFollowers = _mem.ReadInt32(new IntPtr(extraAddr + RamPhase3Offsets.ClubSocialMediaFollowersOffset));
                        validSections++;
                    }
                }
            }

            // 4. ClubAttendancePtr (+0xB0, structural cluster sanity check on avg/min/max)
            IntPtr attSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.TeamContainerAttendancePtrOffset);
            if (_mem.IsReadable(attSlot, 8))
            {
                IntPtr attPtr = _mem.ReadPtr(attSlot);
                if (attPtr != IntPtr.Zero && _mem.IsReadable(attPtr, 0x74))
                {
                    long attAddr = attPtr.ToInt64();
                    int avg = _mem.ReadInt32(new IntPtr(attAddr + RamPhase3Offsets.ClubAvgAttendanceOffset));
                    int min = _mem.ReadInt32(new IntPtr(attAddr + RamPhase3Offsets.ClubMinAttendanceOffset));
                    int max = _mem.ReadInt32(new IntPtr(attAddr + RamPhase3Offsets.ClubMaxAttendanceOffset));
                    if (avg >= -1 && avg <= 500_000 && min >= -1 && min <= 500_000 && max >= -1 && max <= 500_000)
                    {
                        snapshot.AvgAttendance = avg;
                        snapshot.MinAttendance = min;
                        snapshot.MaxAttendance = max;
                        validSections++;
                    }
                }
            }

            // 5. MainTeamPtr (+0x18..+0x20 -> teams[0] + 0xA8 reputation)
            IntPtr teamsVecSlot = new IntPtr(clubAddr + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset);
            if (_mem.IsReadable(teamsVecSlot, 16))
            {
                IntPtr vecBegin = _mem.ReadPtr(teamsVecSlot);
                IntPtr vecEnd = _mem.ReadPtr(new IntPtr(clubAddr + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset));
                long span = vecEnd.ToInt64() - vecBegin.ToInt64();
                if (vecBegin != IntPtr.Zero && span >= 8 && (span & 7L) == 0 && span <= 64 * 8 && _mem.IsReadable(vecBegin, 8))
                {
                    IntPtr mainTeamPtr = _mem.ReadPtr(vecBegin);
                    if (mainTeamPtr != IntPtr.Zero)
                    {
                        IntPtr repAddr = new IntPtr(mainTeamPtr.ToInt64() + ExtendedRamFieldRegistry.TeamReputationOffset);
                        if (_mem.IsReadable(repAddr, 2))
                        {
                            snapshot.Reputation = _mem.ReadInt16(repAddr);
                            validSections++;
                        }
                    }
                }
            }

            sw.Stop();
            snapshot.ElapsedMs = sw.ElapsedMilliseconds;
            if (validSections == 0)
            {
                error = "club_finances_no_readable_sections";
                snapshot.Error = error;
                return false;
            }

            snapshot.Ok = true;
            return true;
        }

        private bool TryReadContractObjectRam(IntPtr contractPtr, out RamPersonContractSnapshot contract)
        {
            contract = null;
            if (contractPtr == IntPtr.Zero || !_mem.IsReadable(contractPtr, RamPhase3Offsets.ContractMinReadableBytes))
                return false;

            string contractKind = "contract";
            bool isFullContract = false;
            bool hasAnyContractTd = _layout != null
                && (_layout.FullContractTypeDescRva != 0
                    || _layout.LoanContractTypeDescRva != 0
                    || _layout.BasicContractTypeDescRva != 0
                    || _layout.ContractTypeDescRva != 0);

            if (hasAnyContractTd)
            {
                if (_layout.FullContractTypeDescRva != 0 && TryVerifyObjectRtti(contractPtr, _layout.FullContractTypeDescRva))
                {
                    contractKind = "full";
                    isFullContract = true;
                }
                else if (_layout.LoanContractTypeDescRva != 0 && TryVerifyObjectRtti(contractPtr, _layout.LoanContractTypeDescRva))
                {
                    contractKind = "loan";
                }
                else if (_layout.BasicContractTypeDescRva != 0 && TryVerifyObjectRtti(contractPtr, _layout.BasicContractTypeDescRva))
                {
                    contractKind = "basic";
                }
                else if (_layout.ContractTypeDescRva != 0 && TryVerifyObjectRtti(contractPtr, _layout.ContractTypeDescRva))
                {
                    contractKind = "contract";
                }
                else
                {
                    return false;
                }
            }

            long cAddr = contractPtr.ToInt64();
            int weeklyWage = _mem.ReadInt32(new IntPtr(cAddr + RamPhase3Offsets.ContractWeeklyWageOffset));
            if (weeklyWage < 0 || weeklyWage > 50_000_000)
                return false;

            bool isRolling = (_mem.ReadByte(new IntPtr(cAddr + RamPhase3Offsets.ContractFlagsByteOffset)) & RamPhase3Offsets.ContractRollingFlagMask) != 0;

            int startDay = unchecked((ushort)_mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractStartDayOffset))) & 0x1FF;
            int startYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractStartYearOffset)));
            int expiryDay = unchecked((ushort)_mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractExpiryDayOffset))) & 0x1FF;
            int expiryYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(cAddr + RamPhase3Offsets.ContractExpiryYearOffset)));

            sbyte transferType = unchecked((sbyte)_mem.ReadByte(new IntPtr(cAddr + RamPhase3Offsets.ContractTransferTypeOffset)));
            sbyte rawSquadNum = unchecked((sbyte)_mem.ReadByte(new IntPtr(cAddr + RamPhase3Offsets.ContractSquadNumberOffset)));
            int? squadNumber = (rawSquadNum >= 1 && rawSquadNum <= 99) ? (int?)rawSquadNum : null;

            long clubUid = 0;
            int clubDbIdx = -1;
            string clubRefKey = "";
            IntPtr rawTeamOrClubPtr = _mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.ContractClubPtrOffset));
            IntPtr clubPtr = IntPtr.Zero;
            if (rawTeamOrClubPtr != IntPtr.Zero && _mem.IsReadable(rawTeamOrClubPtr, 0x10))
            {
                bool directClubOk = _layout == null || _layout.ClubTypeDescRva == 0 || TryVerifyObjectRtti(rawTeamOrClubPtr, _layout.ClubTypeDescRva);
                if (directClubOk)
                {
                    clubPtr = rawTeamOrClubPtr;
                }
                else if (_mem.IsReadable(rawTeamOrClubPtr, RamPhase3Offsets.TeamClubPtrOffset + 8))
                {
                    // FM27 FULL_CONTRACT +0x10 points to db::TEAM*; [TEAM +0x2F]==0 -> [TEAM +0x30] = db::CLUB*
                    byte isNational = _mem.ReadByte(new IntPtr(rawTeamOrClubPtr.ToInt64() + RamPhase3Offsets.TeamIsNationalFlagOffset));
                    if (isNational == 0)
                    {
                        IntPtr candidateClub = _mem.ReadPtr(new IntPtr(rawTeamOrClubPtr.ToInt64() + RamPhase3Offsets.TeamClubPtrOffset));
                        if (candidateClub != IntPtr.Zero
                            && _mem.IsReadable(candidateClub, 0x10)
                            && (_layout == null || _layout.ClubTypeDescRva == 0 || TryVerifyObjectRtti(candidateClub, _layout.ClubTypeDescRva)))
                        {
                            clubPtr = candidateClub;
                        }
                    }
                }
            }
            if (clubPtr != IntPtr.Zero)
            {
                int cDb = _mem.ReadInt32(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                long cUid = _mem.ReadUInt32(new IntPtr(clubPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                if (cDb >= 0 && cDb <= RefKeyHelper.MaxDbIndex && cUid > 0)
                {
                    clubDbIdx = cDb;
                    clubUid = cUid;
                    clubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, cUid, cDb);
                }
            }

            int? job = null;
            int? squadStatus = null;
            int? bonusCount = null;
            int? clauseCount = null;
            int? minReleaseFee = null;
            List<RamContractClauseEntry> decodedClauses = null;
            List<RamContractClauseEntry> decodedBonuses = null;
            List<RamContractClauseEntry> decodedReleaseClauses = null;
            if (isFullContract && _mem.IsReadable(contractPtr, RamPhase3Offsets.FullContractMinReadableBytes))
            {
                job = _mem.ReadByte(new IntPtr(cAddr + RamPhase3Offsets.FullContractJobOffset));
                sbyte rawStatus = unchecked((sbyte)_mem.ReadByte(new IntPtr(cAddr + RamPhase3Offsets.FullContractSquadStatusOffset)));
                if (rawStatus >= 0) squadStatus = rawStatus;

                IntPtr bonBegin = _mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.FullContractBonusesBeginOffset));
                IntPtr bonEnd = _mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.FullContractBonusesEndOffset));
                long bonSpan = bonEnd.ToInt64() - bonBegin.ToInt64();
                if (bonBegin == IntPtr.Zero && bonEnd == IntPtr.Zero)
                    bonusCount = 0;
                else if (bonBegin != IntPtr.Zero && bonSpan >= 0 && (bonSpan & 7L) == 0 && bonSpan <= 64 * 8)
                    bonusCount = (int)(bonSpan / 8L);

                if (RamPhase4ClauseHelper.TryReadContractEntries(
                    _mem,
                    contractPtr,
                    RamPhase4ClauseOffsets.MaxEntriesPerContract,
                    out var cList,
                    out var bList,
                    out var rList,
                    out int? minFee))
                {
                    decodedClauses = cList;
                    decodedBonuses = bList;
                    decodedReleaseClauses = rList;
                    minReleaseFee = minFee;
                }

                IntPtr clBegin = _mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.FullContractClausesBeginOffset));
                IntPtr clEnd = _mem.ReadPtr(new IntPtr(cAddr + RamPhase3Offsets.FullContractClausesEndOffset));
                long clSpan = clEnd.ToInt64() - clBegin.ToInt64();
                if (clBegin == IntPtr.Zero && clEnd == IntPtr.Zero)
                    clauseCount = 0;
                else if (clBegin != IntPtr.Zero && clSpan >= 0 && (clSpan & 31L) == 0 && clSpan <= 64 * 32)
                    clauseCount = (int)(clSpan / 32L);
            }

            contract = new RamPersonContractSnapshot
            {
                ContractKind = contractKind,
                ClubUid = clubUid,
                ClubDbIndex = clubDbIdx,
                ClubRefKey = clubRefKey,
                WeeklyWage = weeklyWage,
                AnnualWage = (long)weeklyWage * 52L,
                IsRolling = isRolling,
                StartDateIso = RamPhase3Helper.FormatGameDateIso(startYear, startDay),
                ExpiryDateIso = RamPhase3Helper.FormatGameDateIso(expiryYear, expiryDay),
                TransferType = transferType,
                SquadNumber = squadNumber,
                Job = job,
                SquadStatus = squadStatus,
                BonusCount = bonusCount,
                ClauseCount = clauseCount,
                MinReleaseFee = minReleaseFee,
                Clauses = decodedClauses ?? new List<RamContractClauseEntry>(),
                Bonuses = decodedBonuses ?? new List<RamContractClauseEntry>(),
                ReleaseClauses = decodedReleaseClauses ?? new List<RamContractClauseEntry>()
            };
            return true;
        }

        private void TryReadActualPersonRelationshipsRam(IntPtr apPtr, List<RamPersonRelationshipEntry> dest)
        {
            if (apPtr == IntPtr.Zero || dest == null) return;
            IntPtr vecPtrSlot = new IntPtr(apPtr.ToInt64() + RamPhase3Offsets.ActualPersonRelationshipsVecPtrOffset);
            if (!_mem.IsReadable(vecPtrSlot, 8)) return;
            IntPtr vecPtr = _mem.ReadPtr(vecPtrSlot);
            if (vecPtr == IntPtr.Zero || !_mem.IsReadable(vecPtr, 16)) return;

            IntPtr begin = _mem.ReadPtr(vecPtr);
            IntPtr end = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8L));
            long span = end.ToInt64() - begin.ToInt64();
            if (begin == IntPtr.Zero || span <= 0 || (span % RamPhase3Offsets.RelationshipElementStride) != 0)
                return;

            long totalCount = span / RamPhase3Offsets.RelationshipElementStride;
            if (totalCount < 1 || totalCount > 256) return;

            int cap = (int)Math.Min(totalCount, RamPhase3Offsets.MaxRelationshipsRead);
            long baseAddr = begin.ToInt64();
            for (int i = 0; i < cap; i++)
            {
                IntPtr elemPtr = new IntPtr(baseAddr + (long)i * RamPhase3Offsets.RelationshipElementStride);
                if (!_mem.IsReadable(elemPtr, RamPhase3Offsets.RelationshipElementStride)) break;

                IntPtr targetPtr = _mem.ReadPtr(new IntPtr(elemPtr.ToInt64() + RamPhase3Offsets.RelationshipTargetPtrOffset));
                byte targetKind = _mem.ReadByte(new IntPtr(elemPtr.ToInt64() + RamPhase3Offsets.RelationshipTargetKindOffset));
                byte relType = _mem.ReadByte(new IntPtr(elemPtr.ToInt64() + RamPhase3Offsets.RelationshipTypeOffset));

                string entityKind = "unknown";
                int targetDbIdx = -1;
                long targetUid = 0;
                string targetRefKey = "";

                if (targetPtr != IntPtr.Zero && _mem.IsReadable(targetPtr, 0x10))
                {
                    if (_layout != null && _layout.ClubTypeDescRva != 0 && TryVerifyObjectRtti(targetPtr, _layout.ClubTypeDescRva))
                    {
                        entityKind = "club";
                        int db = _mem.ReadInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                        long u = _mem.ReadUInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                        if (db >= 0 && db <= RefKeyHelper.MaxDbIndex && u > 0)
                        {
                            targetDbIdx = db;
                            targetUid = u;
                            targetRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, u, db);
                        }
                    }
                    else if (_layout != null && _layout.NationTypeDescRva != 0 && TryVerifyObjectRtti(targetPtr, _layout.NationTypeDescRva))
                    {
                        entityKind = "nation";
                        int db = _mem.ReadInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                        long u = _mem.ReadUInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                        if (db >= 0 && db <= RefKeyHelper.MaxDbIndex && u > 0)
                        {
                            targetDbIdx = db;
                            targetUid = u;
                            targetRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Nation, u, db);
                        }
                    }
                    else if (TryIdentifyPersonTargetRtti(targetPtr))
                    {
                        entityKind = "person";
                        int db = _mem.ReadInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordDbIndexOffset));
                        long u = _mem.ReadUInt32(new IntPtr(targetPtr.ToInt64() + ExtendedRamFieldRegistry.RecordUniqueIdOffset));
                        if (db >= 0 && db <= RefKeyHelper.MaxDbIndex && u > 0)
                        {
                            targetDbIdx = db;
                            targetUid = u;
                            targetRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, u, db);
                        }
                    }
                }

                dest.Add(new RamPersonRelationshipEntry
                {
                    TargetKind = targetKind,
                    RelationshipType = relType,
                    EntityKind = entityKind,
                    TargetDbIndex = targetDbIdx,
                    TargetUid = targetUid,
                    TargetRefKey = targetRefKey
                });
            }
        }

        private bool TryIdentifyPersonTargetRtti(IntPtr objPtr)
        {
            if (_layout == null) return false;
            return (_layout.ActualPlayerTypeDescRva != 0 && TryVerifyObjectRtti(objPtr, _layout.ActualPlayerTypeDescRva))
                || (_layout.PlayerAndNonPlayerTypeDescRva != 0 && TryVerifyObjectRtti(objPtr, _layout.PlayerAndNonPlayerTypeDescRva))
                || (_layout.ActualNonPlayerTypeDescRva != 0 && TryVerifyObjectRtti(objPtr, _layout.ActualNonPlayerTypeDescRva))
                || (_layout.HumanNonPlayerTypeDescRva != 0 && TryVerifyObjectRtti(objPtr, _layout.HumanNonPlayerTypeDescRva));
        }

        public bool TryReadPersonIntelRam(
            int dbIndex,
            long uid,
            string refKey,
            out RamPersonIntelSnapshot snapshot,
            out string error)
        {
            var sw = Stopwatch.StartNew();
            snapshot = new RamPersonIntelSnapshot
            {
                Uid = uid,
                DbIndex = dbIndex,
                RefKey = refKey ?? ""
            };
            error = "";

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                snapshot.Error = error;
                snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if ((uid <= 0 || dbIndex < 0) && !string.IsNullOrWhiteSpace(refKey))
            {
                if (TryParseRefKeyPerson(refKey, out long rkUid, out int rkDbIdx))
                {
                    if (uid <= 0) uid = rkUid;
                    if (dbIndex < 0 && rkDbIdx >= 0) dbIndex = rkDbIdx;
                }
                else if (RefKeyHelper.TryParseDbRefKey(refKey, out var cat, out int cDbIdx, out long cUid)
                    && cat == EntityCategory.Person)
                {
                    if (uid <= 0) uid = cUid;
                    if (dbIndex < 0 && cDbIdx >= 0) dbIndex = cDbIdx;
                }
            }

            if (dbIndex < 0 && uid > 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIndex))
                {
                    error = "person_uid_not_found_in_ram";
                    snapshot.Uid = uid;
                    snapshot.Error = error;
                    snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                    return false;
                }
            }
            else if (uid <= 0 && dbIndex >= 0)
            {
                if (TryGetPersonVectorCore(false, out IntPtr pBegin, out int pCount, out string vecErr) && dbIndex < pCount)
                {
                    IntPtr slot = new IntPtr(pBegin.ToInt64() + (long)dbIndex * 8L);
                    if (_mem.IsReadable(slot, 8))
                    {
                        IntPtr pPtr = _mem.ReadPtr(slot);
                        if (pPtr != IntPtr.Zero && _mem.IsReadable(pPtr, 0x10))
                        {
                            int liveIdx = _mem.ReadInt32(new IntPtr(pPtr.ToInt64() + 0x08));
                            long liveUid = _mem.ReadUInt32(new IntPtr(pPtr.ToInt64() + 0x0C));
                            if (liveIdx == dbIndex && liveUid > 0)
                                uid = liveUid;
                        }
                    }
                }
                else if (!string.IsNullOrEmpty(vecErr))
                {
                    error = vecErr;
                    snapshot.Error = error;
                    snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                    return false;
                }
            }

            if (dbIndex < 0 || uid <= 0)
            {
                error = "missing_person_identifier";
                snapshot.Error = error;
                snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if (!TryResolvePerson(dbIndex, uid, out var person, out error))
            {
                snapshot.Uid = uid;
                snapshot.DbIndex = dbIndex;
                snapshot.Error = error;
                snapshot.ElapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            snapshot.Uid = uid;
            snapshot.DbIndex = dbIndex;
            snapshot.RefKey = string.IsNullOrWhiteSpace(refKey) ? RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIndex) : refKey.Trim();
            snapshot.RamClass = person.RamClass.ToString();

            // 1. PERSON flags (newgen) & 8 Personality bytes (+0x70..+0x77)
            if (person.PersonPtr != IntPtr.Zero)
            {
                long pAddr = person.PersonPtr.ToInt64();
                if (_mem.IsReadable(new IntPtr(pAddr + ExtendedRamFieldRegistry.PersonFlagsOffset), 1))
                {
                    byte flags = _mem.ReadByte(new IntPtr(pAddr + ExtendedRamFieldRegistry.PersonFlagsOffset));
                    snapshot.IsNewgen = ClubTeamRamHelper.IsPersonNewgenFlags(flags);
                }
                if (_mem.IsReadable(new IntPtr(pAddr + 0x70), 8))
                {
                    snapshot.HasPersonality = true;
                    snapshot.Adaptability = _mem.ReadByte(new IntPtr(pAddr + 0x70));
                    snapshot.Ambition = _mem.ReadByte(new IntPtr(pAddr + 0x71));
                    snapshot.Loyalty = _mem.ReadByte(new IntPtr(pAddr + 0x72));
                    snapshot.Pressure = _mem.ReadByte(new IntPtr(pAddr + 0x73));
                    snapshot.Professionalism = _mem.ReadByte(new IntPtr(pAddr + 0x74));
                    snapshot.Sportsmanship = _mem.ReadByte(new IntPtr(pAddr + 0x75));
                    snapshot.Temperament = _mem.ReadByte(new IntPtr(pAddr + 0x76));
                    snapshot.Controversy = _mem.ReadByte(new IntPtr(pAddr + 0x77));
                }
            }

            // 2. ACTUAL_PLAYER / ACTUAL_NON_PLAYER scalar metrics
            bool hasPlayerStruct = person.RamClass == PersonRamClass.ActualPlayer || person.RamClass == PersonRamClass.PlayerAndNonPlayer;
            bool hasNonPlayerStruct = person.RamClass == PersonRamClass.ActualNonPlayer || person.RamClass == PersonRamClass.HumanNonPlayer;

            if (hasPlayerStruct && person.FullObjPtr != IntPtr.Zero && _mem.IsReadable(person.FullObjPtr, 0x280))
            {
                long ap = person.FullObjPtr.ToInt64();
                snapshot.HasPlayerMetrics = true;
                snapshot.PlayerHeight = _mem.ReadInt16(new IntPtr(ap + 0x22E));
                snapshot.PlayerSharpness = _mem.ReadInt16(new IntPtr(ap + 0x258));
                snapshot.PlayerFatigue = _mem.ReadInt16(new IntPtr(ap + 0x25A));
                snapshot.PlayerCondition = _mem.ReadInt16(new IntPtr(ap + 0x25C));
                snapshot.PlayerHomeRep = _mem.ReadInt16(new IntPtr(ap + 0x25E));
                snapshot.PlayerCurrentRep = _mem.ReadInt16(new IntPtr(ap + 0x260));
                snapshot.PlayerWorldRep = _mem.ReadInt16(new IntPtr(ap + 0x262));
                snapshot.PlayerCa = _mem.ReadInt16(new IntPtr(ap + 0x264));
                snapshot.PlayerPa = _mem.ReadInt16(new IntPtr(ap + 0x266));
                snapshot.PlayerMorale = _mem.ReadByte(new IntPtr(ap + 0x26C));

                int attrBase = RamFieldRegistry.ActualPlayerAttrBaseOffset;
                snapshot.PlayerDirtiness = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, _mem.ReadByte(new IntPtr(ap + attrBase + 56)), person.PlayerScaled);
                snapshot.PlayerConsistency = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, _mem.ReadByte(new IntPtr(ap + attrBase + 59)), person.PlayerScaled);
                snapshot.PlayerImportantMatches = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, _mem.ReadByte(new IntPtr(ap + attrBase + 62)), person.PlayerScaled);
                snapshot.PlayerInjuryProneness = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, _mem.ReadByte(new IntPtr(ap + attrBase + 63)), person.PlayerScaled);
                snapshot.PlayerVersatility = RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, _mem.ReadByte(new IntPtr(ap + attrBase + 64)), person.PlayerScaled);
            }

            if (hasNonPlayerStruct && person.FullObjPtr != IntPtr.Zero && _mem.IsReadable(person.FullObjPtr, 0xF0))
            {
                long np = person.FullObjPtr.ToInt64();
                snapshot.HasStaffMetrics = true;
                snapshot.StaffHomeRep = _mem.ReadInt16(new IntPtr(np + 0xD4));
                snapshot.StaffCurrentRep = _mem.ReadInt16(new IntPtr(np + 0xD6));
                snapshot.StaffWorldRep = _mem.ReadInt16(new IntPtr(np + 0xD8));
                snapshot.StaffCa = _mem.ReadInt16(new IntPtr(np + 0xDA));
                snapshot.StaffPa = _mem.ReadInt16(new IntPtr(np + 0xDC));
            }

            // 3. Languages (reuses verified LanguageRamModule read-only reader)
            if (TryReadPersonLanguagesRam(dbIndex, uid, snapshot.RefKey, out var langItem, out _) && langItem != null)
            {
                snapshot.PrimaryLanguageName = langItem.PrimaryLanguageName ?? "";
                if (langItem.Languages != null && langItem.Languages.Count > 0)
                    snapshot.Languages.AddRange(langItem.Languages);
            }

            // 4. ACTUAL_PERSON subobject: DOB, Intl Caps/Goals, Main/Secondary Contracts, Relationships
            if (TryResolveActualPersonSubObj(person, out IntPtr apPtr, out _))
            {
                long apAddr = apPtr.ToInt64();
                snapshot.HasActualPerson = true;
                snapshot.DobDayOfYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonDobDayOffset))) & 0x1FF;
                snapshot.DobYear = unchecked((ushort)_mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonDobYearOffset)));
                snapshot.DobIso = RamPhase3Helper.FormatGameDateIso(snapshot.DobYear, snapshot.DobDayOfYear);
                snapshot.IntlCaps = unchecked((ushort)_mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonIntlCapsOffset)));
                snapshot.IntlGoals = unchecked((ushort)_mem.ReadInt16(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonIntlGoalsOffset)));
                snapshot.U21Caps = _mem.ReadByte(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonU21CapsOffset));
                snapshot.U21Goals = _mem.ReadByte(new IntPtr(apAddr + ExtendedRamFieldRegistry.ActualPersonU21GoalsOffset));

                IntPtr mainContractSlot = new IntPtr(apAddr + RamPhase3Offsets.ActualPersonMainContractPtrOffset);
                if (_mem.IsReadable(mainContractSlot, 8))
                {
                    IntPtr mainContractPtr = _mem.ReadPtr(mainContractSlot);
                    if (TryReadContractObjectRam(mainContractPtr, out var mainContract))
                        snapshot.Contract = mainContract;
                }

                IntPtr secContractSlot = new IntPtr(apAddr + RamPhase3Offsets.ActualPersonSecondaryContractPtrOffset);
                if (_mem.IsReadable(secContractSlot, 8))
                {
                    IntPtr secContractPtr = _mem.ReadPtr(secContractSlot);
                    if (secContractPtr != IntPtr.Zero && TryReadContractObjectRam(secContractPtr, out var secContract))
                        snapshot.SecondaryContract = secContract;
                }

                TryReadActualPersonRelationshipsRam(apPtr, snapshot.Relationships);
            }

            sw.Stop();
            snapshot.ElapsedMs = sw.ElapsedMilliseconds;
            snapshot.Ok = true;
            return true;
        }
    }

    // Read-only HTTP handlers for Phase 3 RAM endpoints
    internal sealed partial class BridgeController
    {
        // ==================== GET /api/ram/injuries ====================
        private void HandleRamInjuries(Action<string> onDone)
        {
            if (onDone == null) return;
            var sw = Stopwatch.StartNew();
            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady)
            {
                string err = _ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready");
                onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"count\":0,\"injuries\":[],\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            if (_ramEngine.TryReadAllInjuriesRam(out var injuries, out string ramErr))
            {
                sw.Stop();
                onDone(RamPhase3Helper.SerializeInjuriesJson(injuries, sw.ElapsedMilliseconds, "ram"));
                return;
            }

            sw.Stop();
            onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)},\"count\":0,\"injuries\":[],\"error\":{MiniJson.Esc(ramErr ?? "injury_table_unavailable")}}}");
        }

        // ==================== GET /api/ram/club/finances ====================
        private void HandleRamClubFinances(long uid, int dbIndex, string clubRefKey, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady)
            {
                string err = _ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready");
                onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"clubUid\":{MiniJson.Num(uid)},\"clubDbIndex\":{MiniJson.Num(dbIndex)},\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            if (uid <= 0 && dbIndex < 0 && !string.IsNullOrWhiteSpace(clubRefKey))
            {
                string rk = clubRefKey.Trim();
                if (RefKeyHelper.TryParseDbRefKey(rk, out _, out int parsedDb, out long parsedUid))
                {
                    if (parsedUid > 0) uid = parsedUid;
                    if (parsedDb >= 0) dbIndex = parsedDb;
                }
                else if (rk.StartsWith("club_", StringComparison.OrdinalIgnoreCase)
                    && long.TryParse(rk.Substring(5), NumberStyles.Integer, CultureInfo.InvariantCulture, out long cUid))
                {
                    uid = cUid;
                }
                else if (rk.StartsWith("c_", StringComparison.OrdinalIgnoreCase)
                    && long.TryParse(rk.Substring(2), NumberStyles.Integer, CultureInfo.InvariantCulture, out long shortClubUid))
                {
                    uid = shortClubUid;
                }
                else if (DbTableTypeHelper.TryParseGenericDbRefKey(rk, out int tt, out int gDb)
                    && tt == (int)DatabaseTableType.Club)
                {
                    dbIndex = gDb;
                }
            }

            if (uid <= 0 && dbIndex < 0 && _cachedClubUid > 0)
                uid = _cachedClubUid;

            _ramEngine.TryReadClubFinancesSnapshotRam(uid, dbIndex, out var snap, out _);
            onDone(RamPhase3Helper.SerializeClubFinancesJson(snap));
        }

        // ==================== GET /api/ram/person/intel ====================
        private void HandleRamPersonIntel(string refKey, long uid, int dbIndex, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine == null || !_ramEngine.IsReady)
            {
                string err = _ramEngine == null ? "ram_engine_unavailable" : (_ramEngine.Layout?.Error ?? "ram_not_ready");
                onDone($"{{\"ok\":false,\"source\":\"unavailable\",\"uid\":{MiniJson.Num(uid)},\"dbIndex\":{MiniJson.Num(dbIndex)},\"refKey\":{MiniJson.Esc(refKey ?? "")},\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            _ramEngine.TryReadPersonIntelRam(dbIndex, uid, refKey, out var snap, out _);
            onDone(RamPhase3Helper.SerializePersonIntelJson(snap));
        }
    }
}
