using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using FM.GamePlugin;
using FM.UI;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class KitTableExclusionHelper
    {
        public const int FieldTypeList = 2;
        public const int FieldTypeRecord = 4;
        public const int FieldTypeColor = 16;
        public const int FieldTypeDbRecord = 27;
        public const int FieldTypeDbRecordList = 30;
        public const int FieldTypeDbTable = 31;
        public const int FieldTypeColoursExample = 32;
        public const int FieldTypeKitStyle = 33;
        public const int EditorModeKitEditor = 1;
        public const int DbTableTypeCount = 74;

        private static readonly string[] KitTableTokens = new[]
        {
            "kit", "kits", "shirt", "shirts", "shorts", "socks", "uniform", "uniforms"
        };

        public static int? ParseFieldType(long? numericVal, string rawStr)
        {
            if (numericVal.HasValue && numericVal.Value >= 0 && numericVal.Value <= 255)
                return (int)numericVal.Value;
            if (string.IsNullOrWhiteSpace(rawStr)) return null;
            string s = rawStr.Trim().ToLowerInvariant();
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int n) && n >= 0 && n <= 255)
                return n;
            switch (s)
            {
                case "integer": return 1;
                case "list": return FieldTypeList;
                case "boolean": return 3;
                case "record": return FieldTypeRecord;
                case "colour":
                case "color": return FieldTypeColor;
                case "database_record_unique_id": return FieldTypeDbRecord;
                case "database_record_list": return FieldTypeDbRecordList;
                case "database_table": return FieldTypeDbTable;
                case "colours_example":
                case "colors_example": return FieldTypeColoursExample;
                case "kit_style": return FieldTypeKitStyle;
                default: return null;
            }
        }

        public static bool IsExcludedKitField(int? fieldType, int? editorSection)
        {
            if (editorSection.HasValue && editorSection.Value == EditorModeKitEditor)
                return true;
            if (fieldType.HasValue && (fieldType.Value == FieldTypeKitStyle || fieldType.Value == FieldTypeColoursExample))
                return true;
            return false;
        }

        public static bool IsIncludedClubKitFieldType(int? fieldType)
        {
            if (!fieldType.HasValue) return false;
            int ft = fieldType.Value;
            if (ft == FieldTypeList
                || ft == FieldTypeColoursExample
                || ft == FieldTypeDbRecord
                || ft == FieldTypeRecord
                || ft == FieldTypeDbRecordList
                || ft == FieldTypeDbTable)
                return false;
            return true;
        }

        private static bool ContainsWholeWordToken(string text, string[] tokens)
        {
            if (string.IsNullOrWhiteSpace(text)) return false;
            int len = text.Length;
            int start = -1;
            for (int i = 0; i <= len; i++)
            {
                bool isWord = i < len && char.IsLetterOrDigit(text[i]);
                if (isWord)
                {
                    if (start < 0) start = i;
                }
                else if (start >= 0)
                {
                    string word = text.Substring(start, i - start);
                    for (int t = 0; t < tokens.Length; t++)
                    {
                        if (word.Equals(tokens[t], StringComparison.OrdinalIgnoreCase))
                            return true;
                    }
                    start = -1;
                }
            }
            return false;
        }

        public static bool IsExcludedKitTable(int? fieldType, int? editorSection, string path, string name)
        {
            if (IsExcludedKitField(fieldType, editorSection)) return true;
            if (ContainsWholeWordToken(name, KitTableTokens)) return true;
            if (ContainsWholeWordToken(path, KitTableTokens)) return true;
            return false;
        }

        public static bool IsEditableTableField(int? fieldType, int? editorSection, string path, string name)
        {
            if (!fieldType.HasValue || fieldType.Value != FieldTypeList) return false;
            return !IsExcludedKitTable(fieldType, editorSection, path, name);
        }

        public static bool IsDbRecordLeafField(int? fieldType, int? dbTableType, int? editorSection)
        {
            if (IsExcludedKitField(fieldType, editorSection)) return false;
            if (fieldType.HasValue && fieldType.Value == FieldTypeList) return false;
            if (!dbTableType.HasValue) return false;
            return dbTableType.Value >= 0 && dbTableType.Value != DbTableTypeCount;
        }
    }

    internal static class TableOpHelper
    {
        public const uint EventAddRow = 0x6D4D3254u;
        public const uint EventSetDbRecordSearch = 0x70554542u;
        public const uint EventConfirmDbRecordSearch = 0x7A746120u;
        public const uint EventDeleteRow = 0x7A544547u;
        public const uint EventDuplicateRow = 0x3679525Au;
        public const uint EventMoveRow = 0x7159394Bu;
        public const uint EventSortRows = 0x356E5450u;
        public const uint EventConfirmClearRows = 0x69484F66u;

        public static bool TryValidateTableOp(
            string rawOp,
            int dbTableType,
            bool hasRowId,
            int? rowIndex,
            bool hasRecordInput,
            out string normOp,
            out int moveTargetIndex,
            out string err,
            int? rowCount = null)
        {
            normOp = "";
            moveTargetIndex = -1;
            err = null;

            if (string.IsNullOrWhiteSpace(rawOp))
            {
                err = "Missing 'op' (expected add, add_record, delete, duplicate, move_up, move_down, sort, clear)";
                return false;
            }

            string op = rawOp.Trim().ToLowerInvariant();
            switch (op)
            {
                case "add":
                    if (dbTableType != KitTableExclusionHelper.DbTableTypeCount && dbTableType >= 0)
                    {
                        err = "DB-keyed table requires op='add_record' with a selected database record";
                        return false;
                    }
                    normOp = "add";
                    return true;

                case "add_record":
                    if (!hasRecordInput)
                    {
                        err = "op='add_record' requires 'recordRefKey' or ('dbTableType' + 'dbIndex')";
                        return false;
                    }
                    normOp = "add_record";
                    return true;

                case "delete":
                    if (!hasRowId)
                    {
                        err = "op='delete' requires 'rowId'";
                        return false;
                    }
                    normOp = "delete";
                    return true;

                case "duplicate":
                    if (!hasRowId)
                    {
                        err = "op='duplicate' requires 'rowId'";
                        return false;
                    }
                    normOp = "duplicate";
                    return true;

                case "move_down":
                    if (!rowIndex.HasValue || rowIndex.Value < 0)
                    {
                        err = "op='move_down' requires non-negative 'rowIndex'";
                        return false;
                    }
                    if (rowCount.HasValue && rowCount.Value > 0 && rowIndex.Value >= rowCount.Value - 1)
                    {
                        err = $"op='move_down' requires 'rowIndex' < rowCount - 1 (got {rowIndex.Value}, rowCount={rowCount.Value})";
                        return false;
                    }
                    normOp = "move_down";
                    moveTargetIndex = rowIndex.Value;
                    return true;

                case "move_up":
                    if (!rowIndex.HasValue || rowIndex.Value <= 0)
                    {
                        err = "op='move_up' requires 'rowIndex' > 0";
                        return false;
                    }
                    if (rowCount.HasValue && rowCount.Value > 0 && rowIndex.Value >= rowCount.Value)
                    {
                        err = $"op='move_up' requires 'rowIndex' < rowCount (got {rowIndex.Value}, rowCount={rowCount.Value})";
                        return false;
                    }
                    normOp = "move_up";
                    moveTargetIndex = rowIndex.Value - 1;
                    return true;

                case "sort":
                    normOp = "sort";
                    return true;

                case "clear":
                    normOp = "clear";
                    return true;

                default:
                    err = $"Unknown table row operation '{rawOp}'";
                    return false;
            }
        }

        public static bool NeedsTableHandleRefresh(
            bool sessionNeedsWriteRefresh,
            bool scopeMissingOrDisposed,
            bool scopeMismatch,
            long sessionId,
            long activeEditorSessionId)
        {
            return sessionNeedsWriteRefresh
                || scopeMissingOrDisposed
                || scopeMismatch
                || sessionId <= 0
                || sessionId != activeEditorSessionId;
        }

        public static bool EvaluateTableRowMutationOutcome(
            string normOp,
            int beforeRows,
            int afterRows,
            bool? searchValidBeforeConfirm,
            out string err)
        {
            err = null;
            string op = (normOp ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "add_record":
                    if (searchValidBeforeConfirm.HasValue && !searchValidBeforeConfirm.Value)
                    {
                        err = "FM27 rejected the selected database record for this table.";
                        return false;
                    }
                    if (afterRows > beforeRows)
                        return true;
                    err = $"FM27 did not add the selected record to this table (rows remained {afterRows.ToString(CultureInfo.InvariantCulture)}). It may already exist or be restricted for this entity.";
                    return false;

                case "add":
                case "duplicate":
                    if (afterRows > beforeRows)
                        return true;
                    err = $"FM27 did not add a row to this table (rows remained {afterRows.ToString(CultureInfo.InvariantCulture)}).";
                    return false;

                case "delete":
                    if (beforeRows <= 0 || afterRows < beforeRows)
                        return true;
                    err = $"FM27 did not delete the row from this table (rows remained {afterRows.ToString(CultureInfo.InvariantCulture)}).";
                    return false;

                case "clear":
                    if (afterRows == 0)
                        return true;
                    err = $"FM27 did not clear this table (rows remained {afterRows.ToString(CultureInfo.InvariantCulture)}).";
                    return false;

                case "move_up":
                case "move_down":
                case "sort":
                    return true;

                default:
                    err = $"Unsupported table row operation '{normOp}'";
                    return false;
            }
        }

        public static bool IsTableDetailUnhydrated(int expectedRowCount, int hydratedRowCount, int emptyRowCount)
        {
            return expectedRowCount > 0 && hydratedRowCount == 0 && emptyRowCount >= expectedRowCount;
        }
    }

    internal static class DbTableTypeHelper
    {
        private static readonly HashSet<int> NativeSearchTableTypes = new HashSet<int>
        {
            0,  // Award
            1,  // Person
            3,  // Club
            5,  // Continent
            7,  // MediaSource
            8,  // Language
            9,  // NationalTeamContainer
            10, // Nation
            19, // Region
            21, // Stadium
            25, // Comp
            56  // Agreement
        };

        public static bool IsNativeSearchSupported(int tableType)
        {
            return NativeSearchTableTypes.Contains(tableType);
        }

        public static bool TryGetDirectSearchBucketProp(int tableType, out string bucketProp)
        {
            switch (tableType)
            {
                case (int)DatabaseTableType.Person:
                    bucketProp = "PersonList";
                    return true;
                case (int)DatabaseTableType.Club:
                    bucketProp = "Clubs";
                    return true;
                case (int)DatabaseTableType.Comp:
                    bucketProp = "Competitions";
                    return true;
                case (int)DatabaseTableType.Nation:
                    bucketProp = "Nations";
                    return true;
                case (int)DatabaseTableType.Language:
                    bucketProp = "Languages";
                    return true;
                case (int)DatabaseTableType.NationalTeamContainer:
                    bucketProp = "NationalTeamContainers";
                    return true;
                default:
                    bucketProp = null;
                    return false;
            }
        }

        public static bool TryGetContextualSearchBucketProp(int tableType, string contextMode, out string contextBucketProp)
        {
            contextBucketProp = null;
            if (string.IsNullOrWhiteSpace(contextMode)) return false;
            string mode = contextMode.Trim().ToLowerInvariant();
            if (tableType == (int)DatabaseTableType.Club && mode == "move_club")
            {
                contextBucketProp = "ClubsPlayerCanMoveTo";
                return true;
            }
            if (tableType == (int)DatabaseTableType.Comp && mode == "comp_team")
            {
                contextBucketProp = "CompsTeamCanPlayIn";
                return true;
            }
            return false;
        }

        public static bool TryGetFallbackWaveScanLimit(int tableType, out int maxScan)
        {
            switch (tableType)
            {
                case (int)DatabaseTableType.Nation:
                case (int)DatabaseTableType.NationalTeamContainer:
                case (int)DatabaseTableType.Language:
                case (int)DatabaseTableType.Continent:
                case (int)DatabaseTableType.Region:
                case (int)DatabaseTableType.Weather:
                case (int)DatabaseTableType.Injury:
                case (int)DatabaseTableType.CurrencyRecord:
                case (int)DatabaseTableType.Colour:
                case (int)DatabaseTableType.PlayerType:
                case (int)DatabaseTableType.Agreement:
                    maxScan = 512;
                    return true;
                case (int)DatabaseTableType.Club:
                case (int)DatabaseTableType.Comp:
                case (int)DatabaseTableType.Stadium:
                case (int)DatabaseTableType.Award:
                case (int)DatabaseTableType.Derby:
                case (int)DatabaseTableType.City:
                case (int)DatabaseTableType.MediaSource:
                case (int)DatabaseTableType.LocalRegion:
                case (int)DatabaseTableType.StageName:
                case (int)DatabaseTableType.FixtureName:
                case (int)DatabaseTableType.StadiumChange:
                case (int)DatabaseTableType.AwardHistory:
                case (int)DatabaseTableType.CompHistory:
                case (int)DatabaseTableType.PlayingHistory:
                case (int)DatabaseTableType.NonPlayingHistory:
                case (int)DatabaseTableType.RemovedRecord:
                    maxScan = 1200;
                    return true;
                default:
                    maxScan = 0;
                    return false;
            }
        }

        public static bool IsValidDbTableType(int tableType)
        {
            return tableType >= 0
                && tableType != KitTableExclusionHelper.DbTableTypeCount
                && Enum.IsDefined(typeof(DatabaseTableType), tableType);
        }

        public static string GetTableTypeName(int tableType)
        {
            if (Enum.IsDefined(typeof(DatabaseTableType), tableType))
                return ((DatabaseTableType)tableType).ToString();
            return $"Table{tableType.ToString(CultureInfo.InvariantCulture)}";
        }

        public static bool TryCategoryToTableType(EntityCategory cat, out int tableType)
        {
            switch (cat)
            {
                case EntityCategory.Person: tableType = (int)DatabaseTableType.Person; return true;
                case EntityCategory.Club: tableType = (int)DatabaseTableType.Club; return true;
                case EntityCategory.Competition: tableType = (int)DatabaseTableType.Comp; return true;
                case EntityCategory.Nation: tableType = (int)DatabaseTableType.Nation; return true;
                case EntityCategory.NationalTeam: tableType = (int)DatabaseTableType.NationalTeamContainer; return true;
                default: tableType = KitTableExclusionHelper.DbTableTypeCount; return false;
            }
        }

        public static bool TryTableTypeToCategory(int tableType, out EntityCategory cat)
        {
            switch (tableType)
            {
                case (int)DatabaseTableType.Person: cat = EntityCategory.Person; return true;
                case (int)DatabaseTableType.Club: cat = EntityCategory.Club; return true;
                case (int)DatabaseTableType.Comp: cat = EntityCategory.Competition; return true;
                case (int)DatabaseTableType.Nation: cat = EntityCategory.Nation; return true;
                case (int)DatabaseTableType.NationalTeamContainer: cat = EntityCategory.NationalTeam; return true;
                default: cat = EntityCategory.Other; return false;
            }
        }

        public static string BuildDbRecordRefKey(int tableType, long uid, int dbIdx, string fallbackSuffix = null)
        {
            if (TryTableTypeToCategory(tableType, out var cat))
                return RefKeyHelper.BuildRefKey(cat, uid, dbIdx, fallbackSuffix);

            if (dbIdx >= 0 && dbIdx <= RefKeyHelper.MaxDbIndex)
                return $"dbr_{tableType.ToString(CultureInfo.InvariantCulture)}_{dbIdx.ToString(CultureInfo.InvariantCulture)}";

            if (uid > 0)
                return $"dbr_{tableType.ToString(CultureInfo.InvariantCulture)}_u_{uid.ToString(CultureInfo.InvariantCulture)}";

            return $"dbr_{tableType.ToString(CultureInfo.InvariantCulture)}_s_{fallbackSuffix ?? "0"}";
        }

        public static bool TryParseGenericDbRefKey(string refKey, out int tableType, out int dbIdx)
        {
            tableType = KitTableExclusionHelper.DbTableTypeCount;
            dbIdx = -1;
            if (string.IsNullOrWhiteSpace(refKey)) return false;

            string s = refKey.Trim();
            if (RefKeyHelper.TryParseDbRefKey(s, out var cat, out int catIdx, out _)
                && TryCategoryToTableType(cat, out int catTableType))
            {
                tableType = catTableType;
                dbIdx = catIdx;
                return true;
            }

            if (!s.StartsWith("dbr_", StringComparison.OrdinalIgnoreCase))
                return false;

            string rest = s.Substring(4);
            int sep = rest.IndexOf('_');
            if (sep <= 0 || sep + 1 >= rest.Length) return false;

            string ttPart = rest.Substring(0, sep);
            string idxPart = rest.Substring(sep + 1);
            if (!int.TryParse(ttPart, NumberStyles.None, CultureInfo.InvariantCulture, out int tt)
                || !IsValidDbTableType(tt))
                return false;

            if (!int.TryParse(idxPart, NumberStyles.None, CultureInfo.InvariantCulture, out int idx)
                || idx < 0 || idx > RefKeyHelper.MaxDbIndex)
                return false;

            tableType = tt;
            dbIdx = idx;
            return true;
        }
    }

    internal static class CanonicalActionHelper
    {
        // [v6.0.7 / v7.3.1] In FM27, ActionID values (235 non-None menu action IDs) have ZERO overlap with
        // InteropEventIDs (882 event IDs). Sending (uint)actionId directly via _interop.SendEvent is
        // silently ignored by FM27 C++; EVERY valid ActionID (including PlayerMakeCaptain,
        // PlayerMakeViceCaptain, PersonSetPlayersTransferStatus, PersonRemovePlayersFromLoanList,
        // PersonRemovePlayersFromTransferList, PlayerRemoveAllInjuries, PlayerRemoveAllBans,
        // PlayerRemoveAllUnhappiness, TeamRemoveAll*, TeamContainer*, PersonFreezeAttributes, etc.)
        // must execute canonically through GameReference.Action -> Items -> Event (EventFmxDoAction = 44)
        // + ActionData unless explicitly overridden.
        public static bool IsDefaultCanonicalAction(ActionID actionId)
        {
            return actionId != ActionID.None;
        }

        public static bool ShouldUseCanonicalExecution(ActionID actionId, bool? explicitCanonical)
        {
            if (actionId == ActionID.None) return false;
            if (explicitCanonical.HasValue) return explicitCanonical.Value;
            return IsDefaultCanonicalAction(actionId);
        }
    }
}
