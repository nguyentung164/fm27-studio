using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class LanguageRamOffsets
    {
        // Verified from game_plugin.dll disassembly (FM27):
        // - db::DATABASE + LanguageTableOffset (+0x50 PE-resolved) => db::DATABASE_TABLE<db::LANGUAGE>*
        // - db::DATABASE_TABLE<db::LANGUAGE>:
        //     +0x60 (PE-resolved LanguageTableIndexVecOffset): inline std::vector<LANGUAGE*> begin/end (indexed by dbIndex 0..N-1)
        //     +0x80 (PE-resolved LanguageTableVecOffset):      pointer to std::vector<LANGUAGE*> (sorted by UID)
        // - db::LANGUAGE:
        //     +0x08: int32 DbIndex
        //     +0x0C: uint32 UniqueId
        //     +0x18: sicore::STRING* Name (verified in LANGUAGE::GetProperty for 'Lnam' / 'dbnm' / 'dbnD')
        // - db::ACTUAL_PERSON (resolved via HybridRamEngine.TryResolveActualPersonSubObj):
        //     +0x40: NATION*
        //     +0x58: CITY* (fallback: *(city+0x30) = LANGUAGE*, *(city+0x20) = NATION*; nation+0x48..+0x50 = std::vector<LANGUAGE*>)
        //     +0x64: byte PrimaryLanguageIndex (0..N-1, 0xFF = none / fallback to city/nation)
        //     +0xC8: PERSON_LANGUAGE** begin
        //     +0xD0: PERSON_LANGUAGE** end
        // - db::PERSON_LANGUAGE:
        //     +0x00: LANGUAGE*
        //     +0x08: byte Proficiency (1..10; 0xFF = cannot_speak_language)
        public const int LanguageRecordDbIndexOffset = 0x08;
        public const int LanguageRecordUidOffset = 0x0C;
        public const int LanguageRecordNamePtrOffset = 0x18;

        public const int ActualPersonNationPtrOffset = 0x40;
        public const int ActualPersonBirthCityPtrOffset = 0x58;
        public const int ActualPersonPrimaryLanguageByteOffset = 0x64;
        public const int ActualPersonLanguagesVecBeginOffset = 0xC8;
        public const int ActualPersonLanguagesVecEndOffset = 0xD0;

        public const int CityNationPtrOffset = 0x20;
        public const int CityLanguagePtrOffset = 0x30;
        public const int NationLanguagesVecBeginOffset = 0x48;
        public const int NationLanguagesVecEndOffset = 0x50;

        public const int PersonLanguageLangPtrOffset = 0x00;
        public const int PersonLanguageProficiencyOffset = 0x08;

        public const byte PrimaryLanguageNoneSentinel = 0xFF;
        public const byte CannotSpeakSentinel = 0xFF;
        public const int MaxLanguageTableCount = 4096;
        public const int MaxPersonLanguagesCount = 64;
    }

    internal sealed class RamLanguageRecord
    {
        public int DbIndex;
        public long Uid;
        public string Name = "";
        public string RefKey = "";
    }

    internal sealed class RamPersonSpokenLanguage
    {
        public int DbIndex;
        public long Uid;
        public string Name = "";
        public string RefKey = "";
        public int Proficiency;
        public bool CannotSpeak;
        public bool IsPrimary;
    }

    internal sealed class RamPersonLanguagesItem
    {
        public long Uid;
        public int DbIndex = -1;
        public string RefKey = "";
        public int PrimaryLanguageIndex = -1;
        public string PrimaryLanguageName = "";
        public List<RamPersonSpokenLanguage> Languages = new List<RamPersonSpokenLanguage>();
        public string Error = "";
    }

    internal sealed class BulkAddLanguageRequest
    {
        public List<string> RefKeys = new List<string>();
        public string LanguageRefKey = "";
        public int LanguageDbIndex = -1;
        public int Proficiency = 10;
    }

    internal sealed class BulkAddLanguageItemResult
    {
        public string RefKey = "";
        public string Name = "";
        public string Status = "failed"; // "added" | "skipped" | "failed"
        public string Reason = "";       // e.g. "skippedAlreadySpoken"
        public string Error = "";
    }

    internal sealed class BulkAddLanguageSummary
    {
        public bool Ok;
        public string LanguageRefKey = "";
        public int LanguageDbIndex = -1;
        public int Proficiency = 10;
        public int Total;
        public int Added;
        public int Skipped;
        public int Failed;
        public bool Cancelled;
        public long ElapsedMs;
        public string Error = "";
        public List<BulkAddLanguageItemResult> Results = new List<BulkAddLanguageItemResult>();
    }

    internal static class BulkAddLanguageHelper
    {
        public const int MaxPersonsPerRequest = 40;
        public const int MaxRamPersonLanguagesBatch = 200;

        public static List<string> ParseRefKeysTokenList(string raw, bool bareNumbersAsPersonRefKey = false)
        {
            var result = new List<string>();
            if (string.IsNullOrWhiteSpace(raw)) return result;

            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Action<string> addToken = tok =>
            {
                if (string.IsNullOrWhiteSpace(tok)) return;
                string cleaned = tok.Trim();
                if (bareNumbersAsPersonRefKey
                    && long.TryParse(cleaned, NumberStyles.None, CultureInfo.InvariantCulture, out long uid)
                    && uid > 0)
                {
                    cleaned = $"p_{MiniJson.Num(uid)}";
                }
                if (cleaned.Length > 0 && seen.Add(cleaned))
                    result.Add(cleaned);
            };

            string s = raw.Trim();
            if (s.StartsWith("[", StringComparison.Ordinal) && s.EndsWith("]", StringComparison.Ordinal))
            {
                int i = 1;
                int end = s.Length - 1;
                while (i < end)
                {
                    while (i < end && (char.IsWhiteSpace(s[i]) || s[i] == ',')) i++;
                    if (i >= end) break;
                    if (s[i] == '"')
                    {
                        i++;
                        var sb = new StringBuilder();
                        while (i < end)
                        {
                            char c = s[i++];
                            if (c == '\\' && i < end)
                            {
                                char esc = s[i++];
                                switch (esc)
                                {
                                    case '"': sb.Append('"'); break;
                                    case '\\': sb.Append('\\'); break;
                                    case '/': sb.Append('/'); break;
                                    default: sb.Append(esc); break;
                                }
                            }
                            else if (c == '"')
                            {
                                break;
                            }
                            else
                            {
                                sb.Append(c);
                            }
                        }
                        addToken(sb.ToString());
                    }
                    else
                    {
                        int start = i;
                        while (i < end && s[i] != ',' && !char.IsWhiteSpace(s[i])) i++;
                        string tok = s.Substring(start, i - start);
                        if (!string.Equals(tok, "null", StringComparison.OrdinalIgnoreCase))
                            addToken(tok);
                    }
                }
                return result;
            }

            string[] parts = s.Split(new[] { ',', ';', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
            for (int p = 0; p < parts.Length; p++)
                addToken(parts[p]);

            return result;
        }

        public static bool TryParseBulkAddLanguageBody(string body, out BulkAddLanguageRequest req, out string error)
        {
            req = null;
            error = null;
            if (!MiniJson.TryParseFlatObject(body, out var dict, out string parseErr))
            {
                error = "Invalid JSON payload: " + parseErr;
                return false;
            }

            string rawRefKeys = GetProp(dict, "refKeys", "refKey", "persons");
            string rawUids = GetProp(dict, "uids", "uid");
            var tokens = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (string t in ParseRefKeysTokenList(rawRefKeys, bareNumbersAsPersonRefKey: true))
            {
                if (seen.Add(t)) tokens.Add(t);
            }
            foreach (string t in ParseRefKeysTokenList(rawUids, bareNumbersAsPersonRefKey: true))
            {
                if (seen.Add(t)) tokens.Add(t);
            }

            if (tokens.Count == 0)
            {
                error = "Missing 'refKeys' (comma-separated string or JSON array of person refKeys)";
                return false;
            }
            if (tokens.Count > MaxPersonsPerRequest)
            {
                error = $"Too many persons in a single bulk request (got {tokens.Count}, max {MaxPersonsPerRequest})";
                return false;
            }

            string langRefKey = GetProp(dict, "languageRefKey", "langRefKey", "recordRefKey").Trim();
            int langDbIdx = -1;
            string rawLangIdx = GetProp(dict, "languageDbIndex", "langDbIndex", "dbIndex").Trim();
            if (!string.IsNullOrEmpty(rawLangIdx))
            {
                if (!int.TryParse(rawLangIdx, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedIdx) || parsedIdx < 0)
                {
                    error = $"Invalid 'languageDbIndex': '{rawLangIdx}'";
                    return false;
                }
                langDbIdx = parsedIdx;
            }

            if (!string.IsNullOrEmpty(langRefKey))
            {
                if (DbTableTypeHelper.TryParseGenericDbRefKey(langRefKey, out int parsedTt, out int parsedIdx))
                {
                    if (parsedTt != (int)DatabaseTableType.Language)
                    {
                        error = $"Invalid 'languageRefKey' tableType ({parsedTt}; expected Language={((int)DatabaseTableType.Language)})";
                        return false;
                    }
                    if (langDbIdx < 0) langDbIdx = parsedIdx;
                }
            }

            if (string.IsNullOrEmpty(langRefKey) && langDbIdx >= 0)
            {
                langRefKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Language, 0, langDbIdx);
            }

            if (string.IsNullOrEmpty(langRefKey) && langDbIdx < 0)
            {
                error = "Missing 'languageRefKey' (e.g. 'dbr_8_7') or 'languageDbIndex'";
                return false;
            }

            int proficiency = 10;
            string rawProf = GetProp(dict, "proficiency", "level").Trim();
            if (!string.IsNullOrEmpty(rawProf))
            {
                if (!int.TryParse(rawProf, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedProf))
                {
                    error = $"Invalid 'proficiency': '{rawProf}' (expected integer 1..10)";
                    return false;
                }
                if (parsedProf < 1) parsedProf = 1;
                if (parsedProf > 10) parsedProf = 10;
                proficiency = parsedProf;
            }

            req = new BulkAddLanguageRequest
            {
                RefKeys = tokens,
                LanguageRefKey = langRefKey,
                LanguageDbIndex = langDbIdx,
                Proficiency = proficiency
            };
            return true;
        }

        public static bool TryParsePersonLanguagesQuery(
            string refKeysParam,
            string refKeyParam,
            string uidsParam,
            out List<(string refKey, long uid, int dbIndex)> targets,
            out string error)
        {
            targets = new List<(string refKey, long uid, int dbIndex)>();
            error = null;

            var rawTokens = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (string tok in ParseRefKeysTokenList(refKeysParam, bareNumbersAsPersonRefKey: false))
                if (seen.Add(tok)) rawTokens.Add(tok);
            foreach (string tok in ParseRefKeysTokenList(refKeyParam, bareNumbersAsPersonRefKey: false))
                if (seen.Add(tok)) rawTokens.Add(tok);
            foreach (string tok in ParseRefKeysTokenList(uidsParam, bareNumbersAsPersonRefKey: true))
                if (seen.Add(tok)) rawTokens.Add(tok);

            if (rawTokens.Count == 0)
            {
                error = "Missing 'refKeys', 'refKey', or 'uids' query parameter";
                return false;
            }
            if (rawTokens.Count > MaxRamPersonLanguagesBatch)
            {
                error = $"Too many person targets (got {rawTokens.Count}, max {MaxRamPersonLanguagesBatch})";
                return false;
            }

            for (int i = 0; i < rawTokens.Count; i++)
            {
                string tok = rawTokens[i];
                long uid = 0;
                int dbIdx = -1;

                if (HybridRamEngine.TryParseRefKeyPerson(tok, out long pUid, out int pDbIdx))
                {
                    uid = pUid;
                    dbIdx = pDbIdx;
                }
                else if (RefKeyHelper.TryParseDbRefKey(tok, out var cat, out int cDbIdx, out long cUid)
                    && cat == EntityCategory.Person)
                {
                    uid = cUid;
                    dbIdx = cDbIdx;
                }
                else if (long.TryParse(tok, NumberStyles.None, CultureInfo.InvariantCulture, out long bareUid) && bareUid > 0)
                {
                    uid = bareUid;
                    tok = $"p_{MiniJson.Num(bareUid)}";
                }

                targets.Add((tok, uid, dbIdx));
            }

            return true;
        }

        public static bool ShouldSkipAlreadySpoken(RamPersonLanguagesItem snap, int targetLangDbIndex, int minProficiency = 1)
        {
            if (snap == null || targetLangDbIndex < 0 || snap.Languages == null)
                return false;
            int minP = Math.Max(1, Math.Min(minProficiency, 10));
            for (int i = 0; i < snap.Languages.Count; i++)
            {
                var lang = snap.Languages[i];
                if (lang != null && lang.DbIndex == targetLangDbIndex && !lang.CannotSpeak && lang.Proficiency >= minP)
                    return true;
            }
            return false;
        }

        public static string SerializeLanguagesListJson(string source, IReadOnlyList<RamLanguageRecord> languages, string error = null)
        {
            bool ok = string.IsNullOrEmpty(error) && languages != null;
            int count = languages?.Count ?? 0;
            var sb = new StringBuilder(128 + count * 84);
            sb.Append("{");
            sb.Append($"\"ok\":{(ok ? "true" : "false")},");
            sb.Append($"\"source\":{MiniJson.Esc(source ?? "ram")},");
            if (!string.IsNullOrEmpty(error))
                sb.Append($"\"error\":{MiniJson.Esc(error)},");
            sb.Append($"\"count\":{MiniJson.Num(count)},");
            sb.Append("\"languages\":[");
            if (languages != null)
            {
                for (int i = 0; i < languages.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var l = languages[i];
                    sb.Append("{");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(l.DbIndex)},");
                    sb.Append($"\"uid\":{MiniJson.Num(l.Uid)},");
                    sb.Append($"\"name\":{MiniJson.Esc(l.Name ?? "")},");
                    sb.Append($"\"refKey\":{MiniJson.Esc(l.RefKey ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        public static string SerializePersonLanguagesBatchJson(
            IReadOnlyList<RamPersonLanguagesItem> items,
            long elapsedMs,
            string error = null)
        {
            bool ok = string.IsNullOrEmpty(error);
            int count = items?.Count ?? 0;
            var sb = new StringBuilder(160 + count * 220);
            sb.Append("{");
            sb.Append($"\"ok\":{(ok ? "true" : "false")},");
            sb.Append("\"source\":\"ram\",");
            if (!string.IsNullOrEmpty(error))
                sb.Append($"\"error\":{MiniJson.Esc(error)},");
            sb.Append($"\"count\":{MiniJson.Num(count)},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(elapsedMs)},");
            sb.Append("\"items\":[");
            if (items != null)
            {
                for (int i = 0; i < items.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var it = items[i];
                    sb.Append("{");
                    sb.Append($"\"uid\":{MiniJson.Num(it.Uid)},");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(it.DbIndex)},");
                    sb.Append($"\"refKey\":{MiniJson.Esc(it.RefKey ?? "")},");
                    sb.Append($"\"primaryLanguageIndex\":{MiniJson.Num(it.PrimaryLanguageIndex)},");
                    sb.Append($"\"primaryLanguageName\":{MiniJson.Esc(it.PrimaryLanguageName ?? "")},");
                    if (!string.IsNullOrEmpty(it.Error))
                        sb.Append($"\"error\":{MiniJson.Esc(it.Error)},");
                    sb.Append("\"languages\":[");
                    if (it.Languages != null)
                    {
                        for (int j = 0; j < it.Languages.Count; j++)
                        {
                            if (j > 0) sb.Append(",");
                            var l = it.Languages[j];
                            sb.Append("{");
                            sb.Append($"\"dbIndex\":{MiniJson.Num(l.DbIndex)},");
                            sb.Append($"\"uid\":{MiniJson.Num(l.Uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(l.Name ?? "")},");
                            sb.Append($"\"refKey\":{MiniJson.Esc(l.RefKey ?? "")},");
                            sb.Append($"\"proficiency\":{MiniJson.Num(l.Proficiency)},");
                            sb.Append($"\"cannotSpeak\":{(l.CannotSpeak ? "true" : "false")}");
                            sb.Append("}");
                        }
                    }
                    sb.Append("]}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        public static string SerializeBulkAddLanguageJson(BulkAddLanguageSummary summary)
        {
            if (summary == null)
                return "{\"ok\":false,\"total\":0,\"added\":0,\"skipped\":0,\"failed\":0,\"results\":[]}";

            int resCount = summary.Results?.Count ?? 0;
            var sb = new StringBuilder(256 + resCount * 120);
            sb.Append("{");
            sb.Append($"\"ok\":{(summary.Ok ? "true" : "false")},");
            sb.Append($"\"languageRefKey\":{MiniJson.Esc(summary.LanguageRefKey ?? "")},");
            sb.Append($"\"languageDbIndex\":{MiniJson.Num(summary.LanguageDbIndex)},");
            sb.Append($"\"proficiency\":{MiniJson.Num(summary.Proficiency)},");
            sb.Append($"\"total\":{MiniJson.Num(summary.Total)},");
            sb.Append($"\"added\":{MiniJson.Num(summary.Added)},");
            sb.Append($"\"skipped\":{MiniJson.Num(summary.Skipped)},");
            sb.Append($"\"failed\":{MiniJson.Num(summary.Failed)},");
            sb.Append($"\"cancelled\":{(summary.Cancelled ? "true" : "false")},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(summary.ElapsedMs)},");
            if (!string.IsNullOrEmpty(summary.Error))
                sb.Append($"\"error\":{MiniJson.Esc(summary.Error)},");
            sb.Append("\"results\":[");
            if (summary.Results != null)
            {
                for (int i = 0; i < summary.Results.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var r = summary.Results[i];
                    sb.Append("{");
                    sb.Append($"\"refKey\":{MiniJson.Esc(r.RefKey ?? "")},");
                    sb.Append($"\"name\":{MiniJson.Esc(r.Name ?? "")},");
                    sb.Append($"\"status\":{MiniJson.Esc(r.Status ?? "failed")},");
                    if (!string.IsNullOrEmpty(r.Reason))
                        sb.Append($"\"reason\":{MiniJson.Esc(r.Reason)},");
                    sb.Append($"\"error\":{MiniJson.Esc(r.Error ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static string GetProp(Dictionary<string, string> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                if (dict.TryGetValue(keys[i], out string v) && v != null)
                    return v;
            }
            return "";
        }
    }

    // Strictly READ-ONLY RAM reader extensions for db::DATABASE_TABLE<db::LANGUAGE> and db::ACTUAL_PERSON languages.
    // NEVER mutates C++ std::vector memory or LANGUAGE/PERSON_LANGUAGE structs in RAM.
    internal sealed partial class HybridRamEngine
    {
        private readonly object _langCacheLock = new object();
        private IntPtr _langCacheIdxBegin;
        private int _langCacheIdxCount;
        private IntPtr _langCacheUidBegin;
        private int _langCacheUidCount;
        private List<RamLanguageRecord> _langCacheList;
        private Dictionary<int, RamLanguageRecord> _langCacheByDbIdx;
        private Dictionary<long, RamLanguageRecord> _langCacheByPtr;

        internal void InvalidateLanguageCache()
        {
            lock (_langCacheLock)
            {
                _langCacheIdxBegin = IntPtr.Zero;
                _langCacheIdxCount = 0;
                _langCacheUidBegin = IntPtr.Zero;
                _langCacheUidCount = 0;
                _langCacheList = null;
                _langCacheByDbIdx = null;
                _langCacheByPtr = null;
            }
        }

        public bool TryGetLanguageTableVectors(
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

            if (_layout == null || !_layout.HasLanguageTable)
            {
                error = "language_table_not_resolved";
                return false;
            }

            long modBase = _moduleBase.ToInt64();
            IntPtr tableSlot = new IntPtr(modBase + _layout.DatabaseInstanceRva + _layout.LanguageTableOffset);
            if (!_mem.IsReadable(tableSlot, 8))
            {
                error = "language_table_slot_unreadable";
                return false;
            }

            IntPtr tablePtr = _mem.ReadPtr(tableSlot);
            int minTableRead = Math.Max(
                _layout.LanguageTableIndexVecOffset > 0 ? _layout.LanguageTableIndexVecOffset + 16 : 0,
                _layout.LanguageTableVecOffset > 0 ? _layout.LanguageTableVecOffset + 8 : 0);
            if (tablePtr == IntPtr.Zero || minTableRead <= 0 || !_mem.IsReadable(tablePtr, minTableRead))
            {
                error = "language_table_null_or_unreadable";
                return false;
            }

            IntPtr actualVt = _mem.ReadPtr(tablePtr);
            IntPtr expectedVt = new IntPtr(modBase + _layout.LanguageDbTableVtableRva);
            if (actualVt != expectedVt)
            {
                error = $"language_table_vtable_mismatch(0x{actualVt.ToInt64():X}!=0x{expectedVt.ToInt64():X})";
                return false;
            }

            if (_layout.LanguageTableIndexVecOffset > 0)
            {
                long idxSlot = tablePtr.ToInt64() + _layout.LanguageTableIndexVecOffset;
                IntPtr idxBegin = _mem.ReadPtr(new IntPtr(idxSlot));
                IntPtr idxEnd = _mem.ReadPtr(new IntPtr(idxSlot + 8L));
                long bytes = idxEnd.ToInt64() - idxBegin.ToInt64();
                if (idxBegin != IntPtr.Zero && bytes > 0 && (bytes & 7L) == 0)
                {
                    long cnt = bytes / 8L;
                    if (cnt >= 1 && cnt <= LanguageRamOffsets.MaxLanguageTableCount)
                    {
                        indexBeginPtr = idxBegin;
                        indexCount = (int)cnt;
                    }
                }
            }

            if (_layout.LanguageTableVecOffset > 0)
            {
                IntPtr vecPtr = _mem.ReadPtr(new IntPtr(tablePtr.ToInt64() + _layout.LanguageTableVecOffset));
                if (vecPtr != IntPtr.Zero && _mem.IsReadable(vecPtr, 16))
                {
                    IntPtr uBegin = _mem.ReadPtr(vecPtr);
                    IntPtr uEnd = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8L));
                    long bytes = uEnd.ToInt64() - uBegin.ToInt64();
                    if (uBegin != IntPtr.Zero && bytes > 0 && (bytes & 7L) == 0)
                    {
                        long cnt = bytes / 8L;
                        if (cnt >= 1 && cnt <= LanguageRamOffsets.MaxLanguageTableCount)
                        {
                            uidVecBeginPtr = uBegin;
                            uidVecCount = (int)cnt;
                        }
                    }
                }
            }

            if (indexCount == 0 && uidVecCount == 0)
            {
                error = "language_vectors_empty_or_invalid";
                return false;
            }

            return true;
        }

        public int TryGetLanguageCount()
        {
            if (!TryGetLanguageTableVectors(out _, out int idxCnt, out _, out int uidCnt, out _))
                return 0;
            return idxCnt > 0 ? idxCnt : uidCnt;
        }

        private bool TryReadSingleLanguageRecord(
            ILiveRamAccessor mem,
            IntPtr langPtr,
            byte[] scratchBuf,
            int expectedDbIndex,
            out RamLanguageRecord rec)
        {
            rec = null;
            if (langPtr == IntPtr.Zero || !mem.IsReadable(langPtr, 0x20))
                return false;

            if (_layout != null && _layout.LanguageTypeDescRva != 0 && !TryVerifyObjectRtti(langPtr, _layout.LanguageTypeDescRva))
                return false;

            long baseAddr = langPtr.ToInt64();
            int dbIdx = mem.ReadInt32(new IntPtr(baseAddr + LanguageRamOffsets.LanguageRecordDbIndexOffset));
            if (dbIdx < 0 || dbIdx >= LanguageRamOffsets.MaxLanguageTableCount)
                return false;
            if (expectedDbIndex >= 0 && dbIdx != expectedDbIndex)
                return false;

            long uid = mem.ReadUInt32(new IntPtr(baseAddr + LanguageRamOffsets.LanguageRecordUidOffset));
            if (!TryReadSiCoreString(mem, new IntPtr(baseAddr + LanguageRamOffsets.LanguageRecordNamePtrOffset), scratchBuf, out string name))
                return false;

            rec = new RamLanguageRecord
            {
                DbIndex = dbIdx,
                Uid = uid,
                Name = name,
                RefKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Language, uid, dbIdx)
            };
            return true;
        }

        private bool TryEnsureLanguageTableCache(
            out List<RamLanguageRecord> list,
            out Dictionary<int, RamLanguageRecord> byDbIdx,
            out Dictionary<long, RamLanguageRecord> byPtr,
            out string error)
        {
            list = null;
            byDbIdx = null;
            byPtr = null;
            error = "";

            if (!TryGetLanguageTableVectors(out IntPtr idxBegin, out int idxCnt, out IntPtr uidBegin, out int uidCnt, out error))
                return false;

            lock (_langCacheLock)
            {
                if (_langCacheList != null
                    && _langCacheIdxBegin == idxBegin && _langCacheIdxCount == idxCnt
                    && _langCacheUidBegin == uidBegin && _langCacheUidCount == uidCnt)
                {
                    list = _langCacheList;
                    byDbIdx = _langCacheByDbIdx;
                    byPtr = _langCacheByPtr;
                    return true;
                }
            }

            bool useIndexVec = idxCnt > 0;
            IntPtr scanBegin = useIndexVec ? idxBegin : uidBegin;
            int scanCount = useIndexVec ? idxCnt : uidCnt;

            var fastMem = new RamReadRegionCache(_mem);
            var builtList = new List<RamLanguageRecord>(scanCount);
            var builtByIdx = new Dictionary<int, RamLanguageRecord>(scanCount);
            var builtByPtr = new Dictionary<long, RamLanguageRecord>(scanCount);
            byte[] strBuf = new byte[256];
            long baseAddr = scanBegin.ToInt64();

            for (int i = 0; i < scanCount; i++)
            {
                IntPtr slot = new IntPtr(baseAddr + (long)i * 8L);
                if (!fastMem.IsReadable(slot, 8)) continue;
                IntPtr langPtr = fastMem.ReadPtr(slot);
                if (langPtr == IntPtr.Zero) continue;

                int expectedIdx = useIndexVec ? i : -1;
                if (!TryReadSingleLanguageRecord(fastMem, langPtr, strBuf, expectedIdx, out var rec))
                    continue;

                if (!builtByIdx.ContainsKey(rec.DbIndex))
                {
                    builtByIdx[rec.DbIndex] = rec;
                    builtList.Add(rec);
                }
                builtByPtr[langPtr.ToInt64()] = rec;
            }

            builtList.Sort((a, b) => a.DbIndex.CompareTo(b.DbIndex));

            lock (_langCacheLock)
            {
                _langCacheIdxBegin = idxBegin;
                _langCacheIdxCount = idxCnt;
                _langCacheUidBegin = uidBegin;
                _langCacheUidCount = uidCnt;
                _langCacheList = builtList;
                _langCacheByDbIdx = builtByIdx;
                _langCacheByPtr = builtByPtr;
            }

            list = builtList;
            byDbIdx = builtByIdx;
            byPtr = builtByPtr;
            return true;
        }

        public bool TryReadAllLanguagesRam(out List<RamLanguageRecord> languages, out string error)
        {
            languages = null;
            if (!TryEnsureLanguageTableCache(out var cached, out _, out _, out error))
                return false;

            languages = new List<RamLanguageRecord>(cached);
            return true;
        }

        private RamLanguageRecord ResolveFallbackPrimaryLanguageFromActualPerson(
            IntPtr apPtr,
            Dictionary<int, RamLanguageRecord> byDbIdx,
            Dictionary<long, RamLanguageRecord> byPtr,
            byte[] strBuf)
        {
            long apAddr = apPtr.ToInt64();
            IntPtr natPtr = IntPtr.Zero;

            // 1. Check birth city (+0x58): city+0x30 = LANGUAGE*, city+0x20 = NATION*
            IntPtr citySlot = new IntPtr(apAddr + LanguageRamOffsets.ActualPersonBirthCityPtrOffset);
            if (_mem.IsReadable(citySlot, 8))
            {
                IntPtr cityPtr = _mem.ReadPtr(citySlot);
                if (cityPtr != IntPtr.Zero && _mem.IsReadable(cityPtr, LanguageRamOffsets.CityLanguagePtrOffset + 8))
                {
                    IntPtr cityLangPtr = _mem.ReadPtr(new IntPtr(cityPtr.ToInt64() + LanguageRamOffsets.CityLanguagePtrOffset));
                    if (cityLangPtr != IntPtr.Zero)
                    {
                        if (byPtr != null && byPtr.TryGetValue(cityLangPtr.ToInt64(), out var hit))
                            return hit;
                        if (TryReadSingleLanguageRecord(_mem, cityLangPtr, strBuf, -1, out var directCityLang)
                            && byDbIdx != null && byDbIdx.TryGetValue(directCityLang.DbIndex, out var verifiedCityLang))
                            return verifiedCityLang;
                    }
                    natPtr = _mem.ReadPtr(new IntPtr(cityPtr.ToInt64() + LanguageRamOffsets.CityNationPtrOffset));
                }
            }

            // 2. Fallback to person's primary nation (+0x40)
            if (natPtr == IntPtr.Zero)
            {
                IntPtr natSlot = new IntPtr(apAddr + LanguageRamOffsets.ActualPersonNationPtrOffset);
                if (_mem.IsReadable(natSlot, 8))
                    natPtr = _mem.ReadPtr(natSlot);
            }

            if (natPtr == IntPtr.Zero || !_mem.IsReadable(natPtr, LanguageRamOffsets.NationLanguagesVecEndOffset + 8))
                return null;
            if (_layout != null && _layout.NationTypeDescRva != 0 && !TryVerifyObjectRtti(natPtr, _layout.NationTypeDescRva))
                return null;

            IntPtr natLangBegin = _mem.ReadPtr(new IntPtr(natPtr.ToInt64() + LanguageRamOffsets.NationLanguagesVecBeginOffset));
            IntPtr natLangEnd = _mem.ReadPtr(new IntPtr(natPtr.ToInt64() + LanguageRamOffsets.NationLanguagesVecEndOffset));
            long span = natLangEnd.ToInt64() - natLangBegin.ToInt64();
            if (natLangBegin == IntPtr.Zero || span < 8 || (span & 7L) != 0 || span > 64 * 8)
                return null;
            if (!_mem.IsReadable(natLangBegin, 8))
                return null;

            IntPtr firstLangPtr = _mem.ReadPtr(natLangBegin);
            if (firstLangPtr == IntPtr.Zero) return null;
            if (byPtr != null && byPtr.TryGetValue(firstLangPtr.ToInt64(), out var natHit))
                return natHit;
            if (TryReadSingleLanguageRecord(_mem, firstLangPtr, strBuf, -1, out var directNatLang)
                && byDbIdx != null && byDbIdx.TryGetValue(directNatLang.DbIndex, out var verifiedNatLang))
                return verifiedNatLang;

            return null;
        }

        public bool TryReadPersonLanguagesRam(
            int dbIdx,
            long uid,
            string refKey,
            out RamPersonLanguagesItem item,
            out string error)
        {
            item = new RamPersonLanguagesItem
            {
                Uid = uid,
                DbIndex = dbIdx,
                RefKey = refKey ?? ""
            };
            error = "";

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                item.Error = error;
                return false;
            }

            if (!TryEnsureLanguageTableCache(out _, out var byDbIdx, out var byPtr, out error))
            {
                item.Error = error;
                return false;
            }

            if ((uid <= 0 || dbIdx < 0) && !string.IsNullOrWhiteSpace(refKey))
            {
                if (TryParseRefKeyPerson(refKey, out long rkUid, out int rkDbIdx))
                {
                    if (uid <= 0) uid = rkUid;
                    if (dbIdx < 0 && rkDbIdx >= 0) dbIdx = rkDbIdx;
                }
                else if (RefKeyHelper.TryParseDbRefKey(refKey, out var cat, out int cDbIdx, out long cUid)
                    && cat == EntityCategory.Person)
                {
                    if (uid <= 0) uid = cUid;
                    if (dbIdx < 0 && cDbIdx >= 0) dbIdx = cDbIdx;
                }
            }

            if (dbIdx < 0 && uid > 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                {
                    error = "person_uid_not_found_in_ram";
                    item.Uid = uid;
                    item.Error = error;
                    return false;
                }
            }
            else if (uid <= 0 && dbIdx >= 0)
            {
                if (TryGetPersonVectorCore(false, out IntPtr pBegin, out int pCount, out string vecErr)
                    && dbIdx < pCount)
                {
                    IntPtr slot = new IntPtr(pBegin.ToInt64() + (long)dbIdx * 8L);
                    if (_mem.IsReadable(slot, 8))
                    {
                        IntPtr pPtr = _mem.ReadPtr(slot);
                        if (pPtr != IntPtr.Zero && _mem.IsReadable(pPtr, 0x10))
                        {
                            int liveIdx = _mem.ReadInt32(new IntPtr(pPtr.ToInt64() + 0x08));
                            int liveUid = _mem.ReadInt32(new IntPtr(pPtr.ToInt64() + 0x0C));
                            if (liveIdx == dbIdx && liveUid > 0)
                                uid = liveUid;
                        }
                    }
                }
                else if (!string.IsNullOrEmpty(vecErr))
                {
                    error = vecErr;
                    item.Error = error;
                    return false;
                }
            }

            item.Uid = uid;
            item.DbIndex = dbIdx;
            if (string.IsNullOrEmpty(item.RefKey) && uid > 0 && dbIdx >= 0)
                item.RefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx);

            if (!TryResolvePerson(dbIdx, uid, out var person, out error))
            {
                item.Error = error;
                return false;
            }

            if (!TryResolveActualPersonSubObj(person, out IntPtr apPtr, out error))
            {
                item.Error = error;
                return false;
            }

            long apAddr = apPtr.ToInt64();
            byte[] strBuf = new byte[256];

            // 1. Primary language byte at ACTUAL_PERSON + 0x64 (0xFF = none/fallback to birth city / nation)
            byte primaryByte = _mem.ReadByte(new IntPtr(apAddr + LanguageRamOffsets.ActualPersonPrimaryLanguageByteOffset));
            RamLanguageRecord primaryLang = null;
            if (primaryByte != LanguageRamOffsets.PrimaryLanguageNoneSentinel)
            {
                byDbIdx.TryGetValue(primaryByte, out primaryLang);
            }
            else
            {
                primaryLang = ResolveFallbackPrimaryLanguageFromActualPerson(apPtr, byDbIdx, byPtr, strBuf);
            }

            if (primaryLang != null)
            {
                item.PrimaryLanguageIndex = primaryLang.DbIndex;
                item.PrimaryLanguageName = primaryLang.Name;
            }

            // 2. Additional / explicit PERSON_LANGUAGE* vector at ACTUAL_PERSON + 0xC8 (begin) / +0xD0 (end)
            var dedup = new Dictionary<int, RamPersonSpokenLanguage>();
            IntPtr vecSlot = new IntPtr(apAddr + LanguageRamOffsets.ActualPersonLanguagesVecBeginOffset);
            if (_mem.IsReadable(vecSlot, 16))
            {
                IntPtr vecBegin = _mem.ReadPtr(vecSlot);
                IntPtr vecEnd = _mem.ReadPtr(new IntPtr(apAddr + LanguageRamOffsets.ActualPersonLanguagesVecEndOffset));
                long span = vecEnd.ToInt64() - vecBegin.ToInt64();
                if (vecBegin != IntPtr.Zero && span > 0 && (span & 7L) == 0)
                {
                    long rawCnt = span / 8L;
                    if (rawCnt <= LanguageRamOffsets.MaxPersonLanguagesCount)
                    {
                        int cnt = (int)rawCnt;
                        long vecBase = vecBegin.ToInt64();
                        for (int i = 0; i < cnt; i++)
                        {
                            IntPtr elemSlot = new IntPtr(vecBase + (long)i * 8L);
                            if (!_mem.IsReadable(elemSlot, 8)) continue;
                            IntPtr plPtr = _mem.ReadPtr(elemSlot);
                            if (plPtr == IntPtr.Zero || !_mem.IsReadable(plPtr, 9)) continue;

                            IntPtr langPtr = _mem.ReadPtr(new IntPtr(plPtr.ToInt64() + LanguageRamOffsets.PersonLanguageLangPtrOffset));
                            if (langPtr == IntPtr.Zero) continue;

                            byte rawProf = _mem.ReadByte(new IntPtr(plPtr.ToInt64() + LanguageRamOffsets.PersonLanguageProficiencyOffset));
                            bool cannotSpeak = rawProf == LanguageRamOffsets.CannotSpeakSentinel || unchecked((sbyte)rawProf) < 0;
                            if (!cannotSpeak && rawProf > 20)
                                continue; // Guard against corrupt/unaligned pointer garbage

                            RamLanguageRecord langRec = null;
                            if (!byPtr.TryGetValue(langPtr.ToInt64(), out langRec))
                            {
                                if (TryReadSingleLanguageRecord(_mem, langPtr, strBuf, -1, out var directRec))
                                    langRec = byDbIdx.TryGetValue(directRec.DbIndex, out var canonicalRec) ? canonicalRec : directRec;
                            }
                            if (langRec == null) continue;

                            int prof = cannotSpeak ? 0 : Math.Min((int)rawProf, 10);
                            if (dedup.TryGetValue(langRec.DbIndex, out var existing))
                            {
                                if (cannotSpeak)
                                {
                                    existing.CannotSpeak = true;
                                    existing.Proficiency = 0;
                                }
                                else if (!existing.CannotSpeak && prof > existing.Proficiency)
                                {
                                    existing.Proficiency = prof;
                                }
                            }
                            else
                            {
                                dedup[langRec.DbIndex] = new RamPersonSpokenLanguage
                                {
                                    DbIndex = langRec.DbIndex,
                                    Uid = langRec.Uid,
                                    Name = langRec.Name,
                                    RefKey = langRec.RefKey,
                                    Proficiency = prof,
                                    CannotSpeak = cannotSpeak,
                                    IsPrimary = false
                                };
                            }
                        }
                    }
                }
            }

            // 3. Deduplicate primary language against additional entries cleanly
            if (primaryLang != null)
            {
                if (dedup.TryGetValue(primaryLang.DbIndex, out var existingPrimary))
                {
                    existingPrimary.IsPrimary = true;
                    if (!existingPrimary.CannotSpeak && existingPrimary.Proficiency < 10)
                        existingPrimary.Proficiency = 10;
                }
                else
                {
                    dedup[primaryLang.DbIndex] = new RamPersonSpokenLanguage
                    {
                        DbIndex = primaryLang.DbIndex,
                        Uid = primaryLang.Uid,
                        Name = primaryLang.Name,
                        RefKey = primaryLang.RefKey,
                        Proficiency = 10,
                        CannotSpeak = false,
                        IsPrimary = true
                    };
                }
            }

            var ordered = new List<RamPersonSpokenLanguage>(dedup.Values);
            ordered.Sort((a, b) =>
            {
                int pCmp = b.IsPrimary.CompareTo(a.IsPrimary);
                if (pCmp != 0) return pCmp;
                int csCmp = a.CannotSpeak.CompareTo(b.CannotSpeak);
                if (csCmp != 0) return csCmp;
                int profCmp = b.Proficiency.CompareTo(a.Proficiency);
                if (profCmp != 0) return profCmp;
                return a.DbIndex.CompareTo(b.DbIndex);
            });

            item.Languages = ordered;
            return true;
        }

        public bool ReadPersonLanguagesBatch(
            IReadOnlyList<(string refKey, long uid, int dbIndex)> targets,
            out List<RamPersonLanguagesItem> items,
            out long elapsedMs,
            out string error)
        {
            var sw = Stopwatch.StartNew();
            items = new List<RamPersonLanguagesItem>();
            error = "";

            if (!IsReady)
            {
                error = _circuitOpen ? ("circuit_open:" + CircuitReason) : (_layout?.Error ?? "not_initialized");
                sw.Stop();
                elapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if (!TryEnsureLanguageTableCache(out _, out _, out _, out error))
            {
                sw.Stop();
                elapsedMs = sw.ElapsedMilliseconds;
                return false;
            }

            if (targets != null)
            {
                items.Capacity = targets.Count;
                for (int i = 0; i < targets.Count; i++)
                {
                    var t = targets[i];
                    TryReadPersonLanguagesRam(t.dbIndex, t.uid, t.refKey, out var item, out _);
                    items.Add(item);
                }
            }

            sw.Stop();
            elapsedMs = sw.ElapsedMilliseconds;
            return true;
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== GET /api/ram/languages ====================
        private void HandleRamLanguages(Func<bool> isCancelled, Action<string> onDone)
        {
            if (onDone == null) return;
            EnsureRamEngineReady();
            if (_ramEngine.TryReadAllLanguagesRam(out var ramLangs, out string ramErr))
            {
                onDone(BulkAddLanguageHelper.SerializeLanguagesListJson("ram", ramLangs));
                return;
            }

            // Safe native fallback when RAM engine / Language PE layout is unavailable
            if (!EnsureSubsystems(out string sysErr))
            {
                onDone(BulkAddLanguageHelper.SerializeLanguagesListJson("unavailable", null, !string.IsNullOrEmpty(ramErr) ? ramErr : sysErr));
                return;
            }

            EnsureSaveGuidThen(() =>
            {
                const int maxProbe = 256;
                var results = new List<RamLanguageRecord>();
                var lockObj = new object();
                var props = new List<string> { "Name", "UniqueId" };
                int doneFlag = 0;

                BoundedAsyncWindow.Run(
                    maxProbe,
                    12,
                    (idx, finishSlot) =>
                    {
                        if (isCancelled != null && isCancelled())
                        {
                            finishSlot();
                            return;
                        }
                        InteropReference recRef = null;
                        try { recRef = CreateDbRecordRef((int)DatabaseTableType.Language, idx); } catch { }
                        if (recRef == null) { finishSlot(); return; }

                        BindObjProps(recRef, props, 200, false, (vals, _) =>
                        {
                            try
                            {
                                string name = TvToStr(vals.GetValueOrDefault("Name"));
                                long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                if (!string.IsNullOrWhiteSpace(name))
                                {
                                    string refKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Language, uid, idx);
                                    CacheEntity(refKey, recRef);
                                    lock (lockObj)
                                    {
                                        results.Add(new RamLanguageRecord
                                        {
                                            DbIndex = idx,
                                            Uid = uid,
                                            Name = name.Trim(),
                                            RefKey = refKey
                                        });
                                    }
                                }
                            }
                            catch { }
                            finishSlot();
                        });
                    },
                    () =>
                    {
                        if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                        results.Sort((a, b) => a.DbIndex.CompareTo(b.DbIndex));
                        onDone(BulkAddLanguageHelper.SerializeLanguagesListJson("native", results));
                    });
            }, guidErr =>
            {
                onDone(BulkAddLanguageHelper.SerializeLanguagesListJson("unavailable", null, guidErr));
            });
        }

        // ==================== GET /api/ram/person/languages ====================
        private void HandleRamPersonLanguages(
            string refKeysParam,
            string refKeyParam,
            string uidsParam,
            Action<string> onDone)
        {
            if (onDone == null) return;
            if (!BulkAddLanguageHelper.TryParsePersonLanguagesQuery(refKeysParam, refKeyParam, uidsParam, out var targets, out string parseErr))
            {
                onDone(BulkAddLanguageHelper.SerializePersonLanguagesBatchJson(null, 0, parseErr));
                return;
            }

            EnsureRamEngineReady();
            if (!_ramEngine.ReadPersonLanguagesBatch(targets, out var items, out long elapsedMs, out string ramErr))
            {
                onDone(BulkAddLanguageHelper.SerializePersonLanguagesBatchJson(null, elapsedMs, ramErr));
                return;
            }

            onDone(BulkAddLanguageHelper.SerializePersonLanguagesBatchJson(items, elapsedMs));
        }

        // ==================== POST /api/bulk/add-language ====================
        private void HandleBulkAddLanguage(string body, Func<bool> isCancelled, Action<string> onDone)
        {
            if (onDone == null) return;
            if (_readOnlyMode) { onDone(ReadOnlyModeErrorJson); return; }
            if (!TryCheckWriteSaveGuid(body, out string saveErr)) { onDone(saveErr); return; }
            if (!EnsureSubsystems(out string sysErr))
            {
                onDone($"{{\"ok\":false,\"total\":0,\"added\":0,\"skipped\":0,\"failed\":0,\"error\":{MiniJson.Esc(sysErr)},\"results\":[]}}");
                return;
            }

            if (!BulkAddLanguageHelper.TryParseBulkAddLanguageBody(body, out var req, out string parseErr))
            {
                onDone($"{{\"ok\":false,\"total\":0,\"added\":0,\"skipped\":0,\"failed\":0,\"error\":{MiniJson.Esc(parseErr)},\"results\":[]}}");
                return;
            }

            EnsureRamEngineReady();

            ResolveGenericDbRecordRef(
                req.LanguageRefKey,
                (int)DatabaseTableType.Language,
                req.LanguageDbIndex >= 0 ? (int?)req.LanguageDbIndex : null,
                (langRecordRef, langErr) =>
                {
                    if (langRecordRef == null)
                    {
                        onDone($"{{\"ok\":false,\"total\":{MiniJson.Num(req.RefKeys.Count)},\"added\":0,\"skipped\":0,\"failed\":0,\"error\":{MiniJson.Esc(langErr ?? "Could not resolve target language record")},\"results\":[]}}");
                        return;
                    }

                    int targetLangDbIdx = req.LanguageDbIndex;
                    if (targetLangDbIdx < 0 && TryExtractDbIndex(langRecordRef, out int extractedTt, out int extractedIdx)
                        && extractedTt == (int)DatabaseTableType.Language)
                    {
                        targetLangDbIdx = extractedIdx;
                    }
                    string canonicalLangRefKey = !string.IsNullOrEmpty(req.LanguageRefKey)
                        ? req.LanguageRefKey
                        : (targetLangDbIdx >= 0 ? DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Language, 0, targetLangDbIdx) : "");

                    EnqueueSerializedWrite(releaseWrite =>
                    {
                        var sw = Stopwatch.StartNew();
                        int finishFlag = 0;
                        var summary = new BulkAddLanguageSummary
                        {
                            Ok = true,
                            LanguageRefKey = canonicalLangRefKey,
                            LanguageDbIndex = targetLangDbIdx,
                            Proficiency = req.Proficiency,
                            Total = req.RefKeys.Count,
                            Results = new List<BulkAddLanguageItemResult>(req.RefKeys.Count)
                        };

                        Action finishBatch = () =>
                        {
                            if (Interlocked.Exchange(ref finishFlag, 1) != 0) return;
                            sw.Stop();
                            summary.ElapsedMs = sw.ElapsedMilliseconds;
                            summary.Ok = !summary.Cancelled && (summary.Added > 0 || summary.Skipped > 0 || summary.Failed == 0);
                            releaseWrite();
                            onDone(BulkAddLanguageHelper.SerializeBulkAddLanguageJson(summary));
                        };

                        if (_readOnlyMode)
                        {
                            if (Interlocked.Exchange(ref finishFlag, 1) == 0)
                            {
                                releaseWrite();
                                onDone(ReadOnlyModeErrorJson);
                            }
                            return;
                        }
                        if (!TryCheckWriteSaveGuid(body, out string qSaveErr))
                        {
                            if (Interlocked.Exchange(ref finishFlag, 1) == 0)
                            {
                                releaseWrite();
                                onDone(qSaveErr);
                            }
                            return;
                        }

                        Action<int> processNext = null;
                        processNext = index =>
                        {
                            if (Volatile.Read(ref finishFlag) != 0) return;

                            if (index >= req.RefKeys.Count)
                            {
                                finishBatch();
                                return;
                            }

                            if (isCancelled != null && isCancelled())
                            {
                                summary.Cancelled = true;
                                finishBatch();
                                return;
                            }

                            string refKey = req.RefKeys[index];

                            // Fast read-only RAM pre-check: skip immediately if person ALREADY speaks this language (cannotSpeak == false)
                            if (_ramEngine.IsReady && targetLangDbIdx >= 0)
                            {
                                long pUid = 0;
                                int pDbIdx = -1;
                                if (HybridRamEngine.TryParseRefKeyPerson(refKey, out long rkUid, out int rkDbIdx))
                                {
                                    pUid = rkUid;
                                    pDbIdx = rkDbIdx;
                                }
                                else if (RefKeyHelper.TryParseDbRefKey(refKey, out var rCat, out int rDbIdx, out long rUid)
                                    && rCat == EntityCategory.Person)
                                {
                                    pUid = rUid;
                                    pDbIdx = rDbIdx;
                                }

                                if ((pUid > 0 || pDbIdx >= 0)
                                    && _ramEngine.TryReadPersonLanguagesRam(pDbIdx, pUid, refKey, out var langSnap, out _)
                                    && BulkAddLanguageHelper.ShouldSkipAlreadySpoken(langSnap, targetLangDbIdx))
                                {
                                    summary.Skipped++;
                                    summary.Results.Add(new BulkAddLanguageItemResult
                                    {
                                        RefKey = refKey,
                                        Name = "",
                                        Status = "skipped",
                                        Reason = "skippedAlreadySpoken",
                                        Error = ""
                                    });
                                    processNext(index + 1);
                                    return;
                                }
                            }

                            AddLanguageViaNativeIgeForPerson(
                                refKey,
                                langRecordRef,
                                isCancelled,
                                itemRes =>
                                {
                                    if (itemRes.Status == "added") summary.Added++;
                                    else if (itemRes.Status == "skipped") summary.Skipped++;
                                    else summary.Failed++;
                                    summary.Results.Add(itemRes);
                                    processNext(index + 1);
                                });
                        };

                        processNext(0);
                    });
                });
        }

        private void AddLanguageViaNativeIgeForPerson(
            string refKey,
            InteropReference langRecordRef,
            Func<bool> isCancelled,
            Action<BulkAddLanguageItemResult> onItemDone)
        {
            var tempScope = new BindingScope();
            int itemDoneFlag = 0;
            DelayedTask watchdog = null;
            string personName = "";

            Action<string, string, string> completeItem = (status, reason, err) =>
            {
                if (Interlocked.Exchange(ref itemDoneFlag, 1) != 0) return;
                var wd = Interlocked.Exchange(ref watchdog, null);
                if (wd != null) wd.Cancelled = true;
                try { tempScope.Dispose(_bindings); } catch { }
                onItemDone(new BulkAddLanguageItemResult
                {
                    RefKey = refKey,
                    Name = personName ?? "",
                    Status = status,
                    Reason = reason ?? "",
                    Error = err ?? ""
                });
            };

            watchdog = RunDelayed(5500, () =>
            {
                completeItem("failed", "", "Timed out adding language via native IGE");
            });

            // Fast RAM UID->dbIndex enrichment so cold p_<uid> keys avoid slow native search
            string effectiveRefKey = refKey;
            if (_ramEngine.IsReady
                && HybridRamEngine.TryParseRefKeyPerson(refKey, out long pUid, out int pDbIdx)
                && pUid > 0 && pDbIdx < 0
                && _ramEngine.TryFindPersonDbIdxByUid(pUid, out int resolvedDbIdx))
            {
                effectiveRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, pUid, resolvedDbIdx);
            }

            ResolveEntity("person", effectiveRefKey, (personRef, resolveErr) =>
            {
                if (Volatile.Read(ref itemDoneFlag) != 0) return;
                if (isCancelled != null && isCancelled()) { completeItem("failed", "", "Cancelled"); return; }
                if (personRef == null) { completeItem("failed", "", resolveErr ?? "Person not found"); return; }

                // Pin personRef.Editor in tempScope ONLY — never evict user's open EntitySessions!
                BindObjProps(personRef, new List<string> { "Name", "Editor" }, 550, true, (metaVals, _) =>
                {
                    if (Volatile.Read(ref itemDoneFlag) != 0) return;
                    if (isCancelled != null && isCancelled()) { completeItem("failed", "", "Cancelled"); return; }

                    personName = TvToStr(metaVals.GetValueOrDefault("Name"));
                    EditorReference editorRef = null;
                    try { editorRef = metaVals.TryGetValue("Editor", out var edTv) ? edTv?.Get()?.TryCast<EditorReference>() : null; } catch { }
                    if (editorRef == null)
                    {
                        completeItem("failed", "", "EditorReference unavailable for person");
                        return;
                    }

                    // Activate FM27 C++ IGE editor on this person and invalidate active session ID so any open user tab auto-refreshes cleanly on next edit!
                    Volatile.Write(ref _activeEditorSessionId, 0L);
                    try
                    {
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, editorRef, TypedValue.Create((uint)EditorMode.AllSections));
                    }
                    catch (Exception ex)
                    {
                        completeItem("failed", "", "RefreshIgeProperties failed: " + ex.Message);
                        return;
                    }

                    RunDelayed(260, () =>
                    {
                        if (Volatile.Read(ref itemDoneFlag) != 0) return;
                        if (isCancelled != null && isCancelled()) { completeItem("failed", "", "Cancelled"); return; }

                        BindObjProps(editorRef, new List<string> { "Sections" }, 550, true, (edVals, __) =>
                        {
                            if (Volatile.Read(ref itemDoneFlag) != 0) return;
                            if (isCancelled != null && isCancelled()) { completeItem("failed", "", "Cancelled"); return; }

                            var topSections = edVals.TryGetValue("Sections", out var stv)
                                ? ExtractRefList(stv)
                                : new List<EditorFieldReference>();
                            if (topSections.Count == 0)
                            {
                                completeItem("failed", "", "No Sections returned for person EditorReference");
                                return;
                            }

                            FindLanguageTableRefInTempScope(
                                topSections,
                                tempScope,
                                0,
                                4,
                                () => Volatile.Read(ref itemDoneFlag) != 0 || (isCancelled != null && isCancelled()),
                                tableRef =>
                                {
                                    if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                    if (isCancelled != null && isCancelled()) { completeItem("failed", "", "Cancelled"); return; }
                                    if (tableRef == null)
                                    {
                                        completeItem("failed", "", "Language table (DatabaseTableType.Language) not found in person IGE sections");
                                        return;
                                    }

                                    // Read beforeRows -> EventFmxSetDatabaseRecordSearch -> 60ms -> DatabaseRecordSearchIsValid -> EventFmxConfirmDatabaseRecordSearch -> verify rowCount increased!
                                    BindObjProps(tableRef, new List<string> { "Rows" }, 350, true, (beforeVals, ___) =>
                                    {
                                        if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                        var beforeList = beforeVals.TryGetValue("Rows", out var brtv)
                                            ? ExtractRefList(brtv)
                                            : new List<EditorFieldReference>();
                                        int beforeRows = beforeList.Count;

                                        try
                                        {
                                            _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, tableRef, TypedValue.Create(langRecordRef));
                                        }
                                        catch (Exception ex)
                                        {
                                            completeItem("failed", "", "EventFmxSetDatabaseRecordSearch failed: " + ex.Message);
                                            return;
                                        }

                                        RunDelayed(60, () =>
                                        {
                                            if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                            BindObjProps(tableRef, new List<string> { "DatabaseRecordSearchIsValid" }, 200, false, (sv, ____) =>
                                            {
                                                if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                                bool? searchValid = sv.ContainsKey("DatabaseRecordSearchIsValid")
                                                    ? (bool?)TvToBool(sv.GetValueOrDefault("DatabaseRecordSearchIsValid"))
                                                    : null;

                                                if (searchValid.HasValue && !searchValid.Value)
                                                {
                                                    completeItem("failed", "", "FM27 rejected language record (DatabaseRecordSearchIsValid=false)");
                                                    return;
                                                }

                                                try
                                                {
                                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, tableRef, TypedValue.Null);
                                                }
                                                catch (Exception ex)
                                                {
                                                    completeItem("failed", "", "EventFmxConfirmDatabaseRecordSearch failed: " + ex.Message);
                                                    return;
                                                }

                                                Action<int> pollAfter = null;
                                                pollAfter = pollTry =>
                                                {
                                                    if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                                    BindObjProps(tableRef, new List<string> { "Rows" }, 350, false, (afterVals, _____) =>
                                                    {
                                                        if (Volatile.Read(ref itemDoneFlag) != 0) return;
                                                        var afterList = afterVals.TryGetValue("Rows", out var artv)
                                                            ? ExtractRefList(artv)
                                                            : new List<EditorFieldReference>();
                                                        int afterRows = afterVals.ContainsKey("Rows") ? afterList.Count : beforeRows;

                                                        bool ok = TableOpHelper.EvaluateTableRowMutationOutcome("add_record", beforeRows, afterRows, searchValid, out string outcomeErr);
                                                        if (!ok && pollTry == 0)
                                                        {
                                                            RunDelayed(220, () => pollAfter(1));
                                                            return;
                                                        }

                                                        if (ok)
                                                            completeItem("added", "", "");
                                                        else
                                                            completeItem("failed", "", outcomeErr ?? $"Language row count did not increase ({beforeRows} -> {afterRows})");
                                                    }, null, SettleDebounceMs, skipEmptyEarlySettle: true);
                                                };

                                                RunDelayed(220, () => pollAfter(0));
                                            });
                                        });
                                    }, tempScope, SettleDebounceMs, skipEmptyEarlySettle: true);
                                });
                        }, tempScope, SectionsSettleDebounceMs);
                    });
                }, tempScope);
            });
        }

        private void FindLanguageTableRefInTempScope(
            List<EditorFieldReference> nodes,
            BindingScope tempScope,
            int depth,
            int maxDepth,
            Func<bool> isAborted,
            Action<EditorFieldReference> onFound)
        {
            if (nodes == null || nodes.Count == 0 || tempScope == null || tempScope.IsDisposed || isAborted())
            {
                onFound(null);
                return;
            }

            int foundFlag = 0;
            int rem = nodes.Count;
            Action<EditorFieldReference> reportFound = hit =>
            {
                if (hit != null && Interlocked.Exchange(ref foundFlag, 1) == 0)
                    onFound(hit);
            };
            Action branchDone = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0 && Volatile.Read(ref foundFlag) == 0)
                    onFound(null);
            };

            var sectionProps = new List<string> { "Type", "DatabaseTableType", "IsReadOnly", "Fields", "Sections", "SegmentedSections" };
            var leafProps = new List<string> { "Type", "DatabaseTableType", "IsReadOnly" };

            for (int i = 0; i < nodes.Count; i++)
            {
                var nodeRef = nodes[i];
                if (nodeRef == null) { branchDone(); continue; }

                BindObjProps(nodeRef, sectionProps, 400, true, (vals, _) =>
                {
                    if (Volatile.Read(ref foundFlag) != 0 || tempScope.IsDisposed || isAborted())
                    {
                        branchDone();
                        return;
                    }

                    bool delegated = false;
                    try
                    {
                        var typeTv = vals.GetValueOrDefault("Type");
                        int? fieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(typeTv), TvToStr(typeTv));
                        int dbtt = TvToDbTableType(vals.GetValueOrDefault("DatabaseTableType"));
                        bool isRo = TvToBool(vals.GetValueOrDefault("IsReadOnly"));

                        if (fieldType == KitTableExclusionHelper.FieldTypeList
                            && dbtt == (int)DatabaseTableType.Language
                            && !isRo)
                        {
                            reportFound(nodeRef);
                            return;
                        }

                        var leafRefs = new List<EditorFieldReference>();
                        if (vals.TryGetValue("Fields", out var ftv))
                        {
                            var fList = ExtractRefList(ftv);
                            int maxF = Math.Min(fList.Count, MaxLeavesPerSection);
                            for (int fi = 0; fi < maxF; fi++)
                                if (fList[fi] != null) leafRefs.Add(fList[fi]);
                        }

                        var childSecs = new List<EditorFieldReference>();
                        if (depth < maxDepth)
                        {
                            if (vals.TryGetValue("Sections", out var stv))
                                childSecs.AddRange(ExtractRefList(stv));
                            if (vals.TryGetValue("SegmentedSections", out var sgtv))
                                childSecs.AddRange(ExtractRefList(sgtv));
                        }

                        int subBranches = (leafRefs.Count > 0 ? 1 : 0) + (childSecs.Count > 0 ? 1 : 0);
                        if (subBranches > 0)
                        {
                            delegated = true;
                            Action subDone = () =>
                            {
                                if (Interlocked.Decrement(ref subBranches) == 0)
                                    branchDone();
                            };

                            if (leafRefs.Count > 0)
                            {
                                int leafRem = leafRefs.Count;
                                Action oneLeafDone = () =>
                                {
                                    if (Interlocked.Decrement(ref leafRem) == 0)
                                        subDone();
                                };

                                for (int li = 0; li < leafRefs.Count; li++)
                                {
                                    var lRef = leafRefs[li];
                                    BindObjProps(lRef, leafProps, 280, true, (lVals, __) =>
                                    {
                                        try
                                        {
                                            if (Volatile.Read(ref foundFlag) == 0 && !tempScope.IsDisposed && !isAborted())
                                            {
                                                var lTypeTv = lVals.GetValueOrDefault("Type");
                                                int? lType = KitTableExclusionHelper.ParseFieldType(TvToLong(lTypeTv), TvToStr(lTypeTv));
                                                int lDbtt = TvToDbTableType(lVals.GetValueOrDefault("DatabaseTableType"));
                                                bool lRo = TvToBool(lVals.GetValueOrDefault("IsReadOnly"));
                                                if (lType == KitTableExclusionHelper.FieldTypeList
                                                    && lDbtt == (int)DatabaseTableType.Language
                                                    && !lRo)
                                                {
                                                    reportFound(lRef);
                                                }
                                            }
                                        }
                                        catch { }
                                        finally { oneLeafDone(); }
                                    }, tempScope);
                                }
                            }

                            if (childSecs.Count > 0)
                            {
                                FindLanguageTableRefInTempScope(
                                    childSecs,
                                    tempScope,
                                    depth + 1,
                                    maxDepth,
                                    () => Volatile.Read(ref foundFlag) != 0 || isAborted(),
                                    childHit =>
                                    {
                                        if (childHit != null) reportFound(childHit);
                                        subDone();
                                    });
                            }
                        }
                    }
                    catch { }
                    finally
                    {
                        if (!delegated) branchDone();
                    }
                }, tempScope);
            }
        }
    }
}
