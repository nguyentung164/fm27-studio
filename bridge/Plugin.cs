using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;
using UnityEngine;

[assembly: InternalsVisibleTo("BridgeTests")]

namespace FM27StudioBridge
{
    [BepInPlugin("com.nqt.fm27.studiobridge", "FM27 Studio Bridge", "6.3.2")]
    public class Plugin : BasePlugin
    {
        internal const string BridgeVersion = "6.3.2";
        internal static readonly string[] BridgeCapabilities = new[]
        {
            "date", "color", "dynamic_ref", "batch_set", "reactive_readback",
            "nations", "teams", "staff", "search", "field_meta", "field_optional",
            "event", "move", "national_team", "tables", "dbrecord_picker",
            "future_transfer", "loan_clauses", "swap", "canonical_action",
            "person_stats", "youth_intake", "shortlists", "scout_pro",
            "coaching_stars", "club_audit", "similar_players", "opposition_scout",
            "smart_scout", "bargains", "extended_db_tables", "tactics",
            "datahub", "live_match", "finances", "dynamics", "fixtures", "game_images",
            "multi_write_refresh", "turbo_write_refresh", "hybrid_ram_turbo",
            "ram_direct_batch", "ram_world_scanner",
            "ram_tactics_read", "ram_dynamics_read", "ram_staff_read", "ram_opposition_read",
            "ram_circuit_breaker", "cooperative_cancel", "bridge_logs",
            "fortress_safety", "read_only_lock", "ram_write_killswitch",
            "save_guid_write_guard", "csrf_origin_guard"
        };
        private const long MaxLogFileBytes = 2L * 1024L * 1024L;
        internal static ManualLogSource Logger;
        internal static string LogFilePath;
        private static readonly object _logLock = new object();

        public override void Load()
        {
            Logger = Log;
            LogFilePath = Path.Combine(Paths.BepInExRootPath, "FM27StudioBridge.log");
            RotateLogIfNeeded(LogFilePath);
            WriteLog("============================================================");
            WriteLog($"FM27 Studio Bridge v{BridgeVersion} loading...");
            try
            {
                AddComponent<BridgeBehaviour>();
                WriteLog("BridgeBehaviour attached! API listening at http://127.0.0.1:27027/api/");
            }
            catch (Exception ex)
            {
                WriteLog("ERROR in Plugin.Load: " + ex);
            }
        }

        internal static void RotateLogIfNeeded(string logPath, long maxBytes = MaxLogFileBytes)
        {
            if (string.IsNullOrEmpty(logPath)) return;
            lock (_logLock)
            {
                try
                {
                    if (!File.Exists(logPath)) return;
                    var info = new FileInfo(logPath);
                    if (info.Length <= maxBytes) return;
                    string backupPath = logPath + ".old";
                    if (File.Exists(backupPath))
                    {
                        try { File.Delete(backupPath); } catch { }
                    }
                    File.Move(logPath, backupPath);
                }
                catch { }
            }
        }

        internal static void WriteLog(string msg)
        {
            string line = $"[{System.DateTime.Now:HH:mm:ss.fff}] {msg}";
            lock (_logLock)
            {
                try { Logger?.LogInfo(msg); } catch { }
                try
                {
                    if (!string.IsNullOrEmpty(LogFilePath))
                        File.AppendAllText(LogFilePath, line + Environment.NewLine, Encoding.UTF8);
                }
                catch { }
            }
        }
    }

    public class BridgeBehaviour : MonoBehaviour
    {
        public BridgeBehaviour(IntPtr ptr) : base(ptr) { }
        public void Start() => BridgeController.Instance.OnStart();
        public void Update() => BridgeController.Instance.OnUpdate();
        public void OnDestroy() => BridgeController.Instance.OnDestroy();
    }

    internal enum EntityCategory
    {
        Person,
        Club,
        Competition,
        Nation,
        NationalTeam,
        Other
    }

    internal enum NumericWriteKind
    {
        None,
        Int32,
        Int64,
        UInt32,
        UInt64,
        Double
    }

    internal enum PayloadKind
    {
        Null,
        Bool,
        Int32,
        Int64,
        Double,
        String
    }

    internal sealed class DelayedTask
    {
        public long DueTicks;
        public Action Callback;
        public volatile bool Cancelled;
    }

    internal sealed class SessionEvictionTracker
    {
        private readonly object _lock = new object();
        private readonly int _maxTracked;
        private readonly Queue<long> _order = new Queue<long>();
        private readonly HashSet<long> _evicted = new HashSet<long>();

        public SessionEvictionTracker(int maxTracked = 256)
        {
            _maxTracked = Math.Max(1, maxTracked);
        }

        public int Count
        {
            get { lock (_lock) return _evicted.Count; }
        }

        public void RecordEvicted(long sessionId)
        {
            if (sessionId <= 0) return;
            lock (_lock)
            {
                if (_evicted.Contains(sessionId)) return;
                _evicted.Add(sessionId);
                _order.Enqueue(sessionId);
                while (_order.Count > _maxTracked)
                {
                    long oldest = _order.Dequeue();
                    _evicted.Remove(oldest);
                }
            }
        }

        public bool IsEvicted(long sessionId)
        {
            if (sessionId <= 0) return false;
            lock (_lock)
            {
                return _evicted.Contains(sessionId);
            }
        }

        public void Clear()
        {
            lock (_lock)
            {
                _evicted.Clear();
                _order.Clear();
            }
        }

        public static bool TryParseFieldSessionId(string fieldId, out long sessionId)
        {
            return TryParseScopedId(fieldId, "_f", out sessionId);
        }

        public static bool TryParseTableSessionId(string tableId, out long sessionId)
        {
            return TryParseScopedId(tableId, "_t", out sessionId);
        }

        public static bool TryParseRowSessionId(string rowId, out long sessionId)
        {
            return TryParseScopedId(rowId, "_r", out sessionId);
        }

        public static bool TryParseAnySessionId(string id, out long sessionId)
        {
            return TryParseScopedId(id, "_f", out sessionId)
                || TryParseScopedId(id, "_t", out sessionId)
                || TryParseScopedId(id, "_r", out sessionId);
        }

        private static bool TryParseScopedId(string scopedId, string marker, out long sessionId)
        {
            sessionId = 0;
            if (string.IsNullOrEmpty(scopedId)) return false;
            if (scopedId.Length < 5 || scopedId[0] != 's') return false;

            int sep = scopedId.IndexOf(marker, 1, StringComparison.Ordinal);
            if (sep <= 1 || sep + marker.Length >= scopedId.Length) return false;

            for (int i = 1; i < sep; i++)
            {
                char c = scopedId[i];
                if (c < '0' || c > '9') return false;
            }
            for (int i = sep + marker.Length; i < scopedId.Length; i++)
            {
                char c = scopedId[i];
                if (c < '0' || c > '9') return false;
            }

            if (!long.TryParse(scopedId.Substring(1, sep - 1), NumberStyles.None, CultureInfo.InvariantCulture, out long sid) || sid <= 0)
                return false;
            if (!long.TryParse(scopedId.Substring(sep + marker.Length), NumberStyles.None, CultureInfo.InvariantCulture, out long seq) || seq <= 0)
                return false;

            sessionId = sid;
            return true;
        }
    }

    internal static class DateWriteHelper
    {
        public const int MinYear = 1900;
        public const int MaxYear = 2150;

        public static bool TryParseIsoDate(string raw, out int year, out int month, out int day, out string err)
        {
            year = 0;
            month = 0;
            day = 0;
            err = null;

            if (string.IsNullOrWhiteSpace(raw))
            {
                err = "Invalid ISO date (expected YYYY-MM-DD)";
                return false;
            }

            string s = raw.Trim();
            if (s.Length != 10 || s[4] != '-' || s[7] != '-')
            {
                err = $"Invalid ISO date '{raw}' (expected YYYY-MM-DD)";
                return false;
            }

            for (int i = 0; i < 10; i++)
            {
                if (i == 4 || i == 7) continue;
                char c = s[i];
                if (c < '0' || c > '9')
                {
                    err = $"Invalid ISO date '{raw}' (expected YYYY-MM-DD)";
                    return false;
                }
            }

            int y = (s[0] - '0') * 1000 + (s[1] - '0') * 100 + (s[2] - '0') * 10 + (s[3] - '0');
            int m = (s[5] - '0') * 10 + (s[6] - '0');
            int d = (s[8] - '0') * 10 + (s[9] - '0');

            if (y < MinYear || y > MaxYear)
            {
                err = $"Date year {y} out of supported range [{MinYear}..{MaxYear}]";
                return false;
            }
            if (m < 1 || m > 12)
            {
                err = $"Date month {m} out of range [1..12]";
                return false;
            }
            int maxDay = System.DateTime.DaysInMonth(y, m);
            if (d < 1 || d > maxDay)
            {
                err = $"Date day {d} out of range [1..{maxDay}] for {y:D4}-{m:D2}";
                return false;
            }

            year = y;
            month = m;
            day = d;
            return true;
        }

        public static string FormatIsoDate(int year, int month, int day)
        {
            return string.Create(CultureInfo.InvariantCulture, $"{year:D4}-{month:D2}-{day:D2}");
        }
    }

    internal static class GameDateFormatHelper
    {
        // Verified directly against FM27 game_plugin.dll format table (numeric YYYY.MM.DD across all locales)
        public const string PreferredDateFormatToken = "[%date#1-short_reversed_leading_zero_full_stop_separator]";
        public const string FallbackDateFormatToken = "[%date#1-date_short_month_year]";

        private static readonly string[] ExactInvariantFormats = new[]
        {
            "yyyy-MM-dd",
            "yyyy.MM.dd",
            "yyyy/MM/dd",
            "yyyy-M-d",
            "yyyy.M.d",
            "yyyy/M/d",
            "d MMM yyyy",
            "dd MMM yyyy",
            "d MMMM yyyy",
            "dd MMMM yyyy",
            "MMM d, yyyy",
            "MMMM d, yyyy",
            "MMM d yyyy",
            "MMMM d yyyy"
        };

        // Explicit UK/VN day-first numeric formats used by FM (NEVER fall through to US MM/dd/yyyy InvariantCulture!)
        private static readonly string[] ExactDayFirstNumericFormats = new[]
        {
            "dd/MM/yyyy",
            "d/M/yyyy",
            "dd/M/yyyy",
            "d/MM/yyyy",
            "dd.MM.yyyy",
            "d.M.yyyy",
            "dd.M.yyyy",
            "d.MM.yyyy",
            "dd-MM-yyyy",
            "d-M-yyyy",
            "dd-M-yyyy",
            "d-MM-yyyy"
        };

        private static bool ContainsAsciiLetter(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'))
                    return true;
            }
            return false;
        }

        public static bool IsRawRecordDump(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            if (t.StartsWith("DateTime {", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("DateTime{", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("GameDate {", StringComparison.OrdinalIgnoreCase)
                || t.StartsWith("GameDate{", StringComparison.OrdinalIgnoreCase)
                || t.Equals("SI.Core.DateTime", StringComparison.OrdinalIgnoreCase)
                || t.Equals("FM.GamePlugin.GameDate", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            if (t.IndexOf('{') >= 0
                && (t.IndexOf("Data1 =", StringComparison.OrdinalIgnoreCase) >= 0
                    || t.IndexOf("IsValid =", StringComparison.OrdinalIgnoreCase) >= 0))
            {
                return true;
            }
            return false;
        }

        private static bool TryParseAsciiInt(string s, int start, int len, out int val)
        {
            val = 0;
            if (len <= 0 || start < 0 || start + len > s.Length) return false;
            int acc = 0;
            for (int i = 0; i < len; i++)
            {
                char c = s[start + i];
                if (c < '0' || c > '9') return false;
                acc = acc * 10 + (c - '0');
            }
            val = acc;
            return true;
        }

        public static bool TryParseToIsoDate(string raw, out string isoDate)
        {
            isoDate = null;
            if (string.IsNullOrWhiteSpace(raw)) return false;

            string s = MiniJson.CleanRichText(raw);
            if (string.IsNullOrEmpty(s) || IsRawRecordDump(s) || s.IndexOf("[%", StringComparison.Ordinal) >= 0)
                return false;

            // Fast locale-invariant YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD (1- or 2-digit month/day)
            if (s.Length >= 8 && s.Length <= 10)
            {
                char sep = s[4];
                if (sep == '-' || sep == '.' || sep == '/')
                {
                    int sep2 = s.IndexOf(sep, 5);
                    if (sep2 >= 6 && sep2 <= 7 && sep2 + 1 < s.Length)
                    {
                        int dayLen = s.Length - (sep2 + 1);
                        if (dayLen >= 1 && dayLen <= 2
                            && TryParseAsciiInt(s, 0, 4, out int y)
                            && TryParseAsciiInt(s, 5, sep2 - 5, out int m)
                            && TryParseAsciiInt(s, sep2 + 1, dayLen, out int d)
                            && y >= DateWriteHelper.MinYear && y <= DateWriteHelper.MaxYear
                            && m >= 1 && m <= 12)
                        {
                            int maxDay = System.DateTime.DaysInMonth(y, m);
                            if (d >= 1 && d <= maxDay)
                            {
                                isoDate = DateWriteHelper.FormatIsoDate(y, m, d);
                                return true;
                            }
                        }
                    }
                }
            }

            if (System.DateTime.TryParseExact(s, ExactInvariantFormats, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var exact)
                && exact.Year >= DateWriteHelper.MinYear && exact.Year <= DateWriteHelper.MaxYear)
            {
                isoDate = DateWriteHelper.FormatIsoDate(exact.Year, exact.Month, exact.Day);
                return true;
            }

            // Explicit UK/VN day-first numeric dates (e.g. "06/07/2027" -> 2027-07-06, "30/06/2027" -> 2027-06-30)
            if (System.DateTime.TryParseExact(s, ExactDayFirstNumericFormats, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var dmy)
                && dmy.Year >= DateWriteHelper.MinYear && dmy.Year <= DateWriteHelper.MaxYear)
            {
                isoDate = DateWriteHelper.FormatIsoDate(dmy.Year, dmy.Month, dmy.Day);
                return true;
            }

            // Fallback invariant parse ONLY for textual month dates containing letters (never ambiguous slash-numeric strings)
            if (s.Length >= 8
                && ContainsAsciiLetter(s)
                && System.DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var parsed)
                && parsed.Year >= DateWriteHelper.MinYear && parsed.Year <= DateWriteHelper.MaxYear)
            {
                isoDate = DateWriteHelper.FormatIsoDate(parsed.Year, parsed.Month, parsed.Day);
                return true;
            }

            return false;
        }

        public static bool TryNormalizeDateString(string raw, out string cleanDate)
        {
            cleanDate = "";
            if (string.IsNullOrWhiteSpace(raw)) return false;

            string s = MiniJson.CleanRichText(raw);
            if (string.IsNullOrEmpty(s)
                || IsRawRecordDump(s)
                || DynamicValueHelper.IsRawTypeNameDump(s)
                || s.IndexOf("[%", StringComparison.Ordinal) >= 0)
            {
                return false;
            }

            if (TryParseToIsoDate(s, out string iso))
            {
                cleanDate = iso;
                return true;
            }

            cleanDate = s;
            return true;
        }

        public const long GameDateCacheTtlMs = 3000L;

        public static bool IsCachedGameDateFresh(
            string cachedIso,
            long cachedAtMs,
            long nowMs,
            long ttlMs = GameDateCacheTtlMs)
        {
            if (string.IsNullOrEmpty(cachedIso)) return false;
            if (cachedAtMs <= 0L || ttlMs <= 0L) return false;
            long ageMs = nowMs - cachedAtMs;
            return ageMs >= 0L && ageMs < ttlMs;
        }
    }

    internal static class DynamicValueHelper
    {
        public static bool IsRawTypeNameDump(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            if (GameDateFormatHelper.IsRawRecordDump(s)) return true;

            string t = s.Trim();
            if (t.Equals("SI.Bindable.DynamicReference", StringComparison.OrdinalIgnoreCase)
                || t.Equals("SI.Core.Record", StringComparison.OrdinalIgnoreCase)
                || t.Equals("SI.Core.DateTime", StringComparison.OrdinalIgnoreCase)
                || t.Equals("SI.Interop.InteropReference", StringComparison.OrdinalIgnoreCase)
                || t.Equals("FM.GamePlugin.GameDate", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            // Guard against any CLR proxy ToString() namespace dump (no whitespace, starts with engine namespace)
            if (t.IndexOf(' ') < 0
                && (t.StartsWith("SI.Bindable.", StringComparison.Ordinal)
                    || t.StartsWith("SI.Core.", StringComparison.Ordinal)
                    || t.StartsWith("SI.Interop.", StringComparison.Ordinal)
                    || t.StartsWith("FM.UI.", StringComparison.Ordinal)))
            {
                return true;
            }

            return false;
        }

        public static string SanitizeText(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string cleaned = MiniJson.CleanRichText(raw);
            if (string.IsNullOrEmpty(cleaned) || IsRawTypeNameDump(cleaned))
                return "";
            return cleaned;
        }

        public static long? ParseAttributeRangeOrNumber(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string s = SanitizeText(raw);
            if (string.IsNullOrEmpty(s)) return null;

            if (long.TryParse(s, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long exact))
                return exact;

            if (double.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                && !double.IsNaN(dv) && !double.IsInfinity(dv)
                && dv >= -9223372036854775808.0 && dv < 9223372036854775808.0)
            {
                return (long)Math.Round(dv);
            }

            // Range syntax like "14-18", "14 - 18", "14–18", "14—18" (separator must be after index 0)
            int sepIdx = -1;
            for (int i = 1; i < s.Length - 1; i++)
            {
                char c = s[i];
                if (c == '-' || c == '\u2013' || c == '\u2014')
                {
                    if (sepIdx >= 0) return null; // multiple separators -> invalid
                    sepIdx = i;
                }
            }

            if (sepIdx > 0)
            {
                string left = s.Substring(0, sepIdx).Trim();
                string right = s.Substring(sepIdx + 1).Trim();
                if (long.TryParse(left, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long lo)
                    && long.TryParse(right, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long hi))
                {
                    return CombineAttrBounds(lo, hi);
                }
            }

            return null;
        }

        public static long? CombineAttrBounds(long? minVal, long? maxVal)
        {
            if (minVal.HasValue && maxVal.HasValue)
            {
                long lo = minVal.Value;
                long hi = maxVal.Value;
                if (lo <= 0 && hi > 0) return hi;
                if (hi <= 0 && lo > 0) return lo;
                return (lo + hi) / 2L;
            }
            if (maxVal.HasValue) return maxVal.Value;
            if (minVal.HasValue) return minVal.Value;
            return null;
        }

        // FM27 returns out-of-range sentinel values (e.g. 108) for non-player hidden attrs.
        // Reject any value outside the valid 0..20 FM attribute scale.
        public static long? SanitizeAttrNullable(long? raw)
        {
            if (!raw.HasValue) return null;
            long v = raw.Value;
            if (v < 0 || v > 20) return null;
            return v;
        }

        public static long SanitizeAttrOrZero(long? raw, bool allowValue = true)
        {
            if (!allowValue) return 0;
            return SanitizeAttrNullable(raw) ?? 0;
        }
    }

    internal static class LeafSettleHelper
    {
        public const int LeafPlaceholderSettleMs = 95;

        public static bool IsPlaceholderDateIso(string isoDate)
        {
            if (string.IsNullOrWhiteSpace(isoDate)) return true;
            string s = isoDate.Trim();
            return string.Equals(s, "1946-05-14", StringComparison.Ordinal)
                || string.Equals(s, "1900-01-01", StringComparison.Ordinal)
                || string.Equals(s, "0001-01-01", StringComparison.Ordinal);
        }

        public static bool IsPlaceholderNumber(long value)
        {
            return value == 0L || value == -1L || value == 1L;
        }

        public static bool IsPlaceholderDouble(double value)
        {
            if (double.IsNaN(value) || double.IsInfinity(value)) return true;
            return Math.Abs(value) < 1e-9 || Math.Abs(value + 1.0) < 1e-9 || Math.Abs(value - 1.0) < 1e-9;
        }

        public static bool IsPlaceholderString(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return true;
            string t = s.Trim();
            if (t == "0" || t == "-1" || t == "1" || t == "-" || t == "N/A" || t == "None")
                return true;
            return IsPlaceholderDateIso(t);
        }

        public static bool IsPlaceholderBool(bool value)
        {
            return !value;
        }

        public static bool ShouldMarkSettledOnCallback(bool isBaseSettled, bool isLikelyPlaceholder, int callbackIndex)
        {
            if (!isBaseSettled) return false;
            if (callbackIndex <= 1 && isLikelyPlaceholder) return false;
            return true;
        }
    }

    internal static class MoveValidationHelper
    {
        public const int MinSquadNumber = 1;
        public const int MaxSquadNumber = 99;

        public static bool IsValidSquadNumber(int n)
        {
            return n >= MinSquadNumber && n <= MaxSquadNumber;
        }

        public static bool TryParseOptionalSquadNumber(string raw, out int? squadNumber, out string err)
        {
            squadNumber = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            if (!int.TryParse(raw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed)
                || !IsValidSquadNumber(parsed))
            {
                err = $"Invalid 'squadNumber' ({MinSquadNumber}..{MaxSquadNumber}): {raw}";
                return false;
            }
            squadNumber = parsed;
            return true;
        }

        public static bool TryParseOptionalFee(string raw, out long? fee, out string err)
        {
            return TryParseOptionalNonNegativeLong(raw, "fee", out fee, out err);
        }

        public static bool TryParseOptionalNonNegativeLong(string raw, string fieldName, out long? val, out string err)
        {
            val = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            if (!long.TryParse(raw.Trim(), NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long parsed)
                || parsed < 0)
            {
                err = $"Invalid '{fieldName}': {raw}";
                return false;
            }
            val = parsed;
            return true;
        }

        public const int MinSellOnPercent = 0;
        public const int MaxSellOnPercent = 100;

        public static bool TryParseOptionalPercentage(string raw, string fieldName, int minPct, int maxPct, out sbyte? val, out string err)
        {
            val = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            if (!int.TryParse(raw.Trim(), NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out int parsed)
                || parsed < minPct || parsed > maxPct || parsed < sbyte.MinValue || parsed > sbyte.MaxValue)
            {
                err = $"Invalid '{fieldName}' ({minPct}..{maxPct}): {raw}";
                return false;
            }
            val = (sbyte)parsed;
            return true;
        }

        public static bool TryParseOptionalIsoDate(string raw, string fieldName, out (int y, int m, int d)? date, out string err)
        {
            date = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            if (!DateWriteHelper.TryParseIsoDate(raw, out int y, out int m, out int d, out string dateErr))
            {
                err = $"Invalid '{fieldName}': {dateErr}";
                return false;
            }
            date = (y, m, d);
            return true;
        }

        public static bool TryParseOptionalBool(string raw, string fieldName, out bool? val, out string err)
        {
            val = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            string t = raw.Trim();
            if (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1")
            {
                val = true;
                return true;
            }
            if (t.Equals("false", StringComparison.OrdinalIgnoreCase) || t == "0")
            {
                val = false;
                return true;
            }
            err = $"Invalid boolean '{fieldName}': {raw}";
            return false;
        }

        public static (int y, int m, int d) ClampDateToRange(
            (int y, int m, int d) date,
            (int y, int m, int d)? minDate,
            (int y, int m, int d)? maxDate)
        {
            var dt = new System.DateTime(date.y, date.m, date.d);
            if (minDate.HasValue)
            {
                var minDt = new System.DateTime(minDate.Value.y, minDate.Value.m, minDate.Value.d);
                if (dt < minDt) dt = minDt;
            }
            if (maxDate.HasValue)
            {
                var maxDt = new System.DateTime(maxDate.Value.y, maxDate.Value.m, maxDate.Value.d);
                if (dt > maxDt) dt = maxDt;
            }
            return (dt.Year, dt.Month, dt.Day);
        }

        public static string NormalizeTargetKind(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string t = raw.Trim().ToLowerInvariant();
            if (t == "national_team" || t == "nationalteam" || t == "nation" || t == "ntc")
                return "national_team";
            if (t == "club")
                return "club";
            return "";
        }
    }

    internal static class WriteSettlePolicy
    {
        public const int PrimitiveSilentSettleMs = 140;
        public const int PrimitivePostCallbackDebounceMs = 80;
        public const int PrimitiveMaxMs = 450;

        public const int DynamicRefFirstHitGraceMs = 180;
        public const int DynamicRefPostEchoDebounceMs = 60;
        public const int DynamicRefMaxMs = 450;

        public static bool IsDynamicRecord(FieldRecord rec)
        {
            return rec != null && (rec.IsDynamicRef || rec.HasInnerValueKey);
        }

        public static bool HasAnyDynamicRecord(IList<FieldRecord> recs)
        {
            if (recs == null) return false;
            for (int i = 0; i < recs.Count; i++)
            {
                if (IsDynamicRecord(recs[i])) return true;
            }
            return false;
        }

        public static int GetInitialMaxTimeoutMs(bool batchHasDynamic)
        {
            return batchHasDynamic ? DynamicRefMaxMs : PrimitiveMaxMs;
        }

        public static int GetSilentAcceptWindowMs(bool batchHasDynamic)
        {
            return batchHasDynamic ? DynamicRefMaxMs : PrimitiveSilentSettleMs;
        }

        public static int ComputeNextDelayMs(bool batchHasDynamic, bool isDynamicRec, int hitCount, int elapsedMs)
        {
            if (isDynamicRec)
            {
                return hitCount >= 2 ? DynamicRefPostEchoDebounceMs : DynamicRefFirstHitGraceMs;
            }
            if (batchHasDynamic)
            {
                // Keep grace window alive in mixed batches so DynamicRef C++ echo isn't cut short
                return DynamicRefFirstHitGraceMs;
            }
            int remainingSilent = Math.Max(0, PrimitiveSilentSettleMs - Math.Max(0, elapsedMs));
            return Math.Max(remainingSilent, PrimitivePostCallbackDebounceMs);
        }
    }

    internal static class ColorWriteHelper
    {
        private static int HexVal(char c)
        {
            if (c >= '0' && c <= '9') return c - '0';
            if (c >= 'a' && c <= 'f') return c - 'a' + 10;
            if (c >= 'A' && c <= 'F') return c - 'A' + 10;
            return -1;
        }

        public static bool TryParseHexColor(string raw, out byte r, out byte g, out byte b, out string err)
        {
            r = 0;
            g = 0;
            b = 0;
            err = null;

            if (string.IsNullOrWhiteSpace(raw))
            {
                err = "Invalid hex color (expected #RRGGBB)";
                return false;
            }

            string s = raw.Trim();
            if (s[0] != '#')
            {
                err = $"Invalid hex color '{raw}' (must start with '#')";
                return false;
            }

            if (s.Length == 4)
            {
                int r1 = HexVal(s[1]);
                int g1 = HexVal(s[2]);
                int b1 = HexVal(s[3]);
                if (r1 < 0 || g1 < 0 || b1 < 0)
                {
                    err = $"Invalid hex color '{raw}'";
                    return false;
                }
                r = (byte)((r1 << 4) | r1);
                g = (byte)((g1 << 4) | g1);
                b = (byte)((b1 << 4) | b1);
                return true;
            }

            if (s.Length == 7)
            {
                int rHi = HexVal(s[1]);
                int rLo = HexVal(s[2]);
                int gHi = HexVal(s[3]);
                int gLo = HexVal(s[4]);
                int bHi = HexVal(s[5]);
                int bLo = HexVal(s[6]);
                if (rHi < 0 || rLo < 0 || gHi < 0 || gLo < 0 || bHi < 0 || bLo < 0)
                {
                    err = $"Invalid hex color '{raw}'";
                    return false;
                }
                r = (byte)((rHi << 4) | rLo);
                g = (byte)((gHi << 4) | gLo);
                b = (byte)((bHi << 4) | bLo);
                return true;
            }

            err = $"Invalid hex color '{raw}' (expected #RRGGBB)";
            return false;
        }

        public static string FormatHexColor(byte r, byte g, byte b)
        {
            return string.Create(CultureInfo.InvariantCulture, $"#{r:X2}{g:X2}{b:X2}");
        }
    }

    internal static class CorsHelper
    {
        public static bool IsAllowedOrigin(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return false;
            for (int i = 0; i < origin.Length; i++)
            {
                char c = origin[i];
                if (char.IsWhiteSpace(c) || char.IsControl(c)) return false;
            }

            if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri)) return false;
            bool isHttp = string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase);
            bool isHttps = string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase);
            if (!isHttp && !isHttps) return false;
            if (!string.IsNullOrEmpty(uri.UserInfo)) return false;
            if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment)) return false;
            if (!string.Equals(uri.AbsolutePath, "/", StringComparison.Ordinal)) return false;

            string authority = uri.GetLeftPart(UriPartial.Authority);
            if (!string.Equals(origin, authority, StringComparison.OrdinalIgnoreCase)) return false;

            if (string.Equals(uri.Host, "tauri.localhost", StringComparison.OrdinalIgnoreCase))
                return true;

            if (!isHttp) return false;

            return string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)
                || string.Equals(uri.Host, "127.0.0.1", StringComparison.Ordinal);
        }

        public static bool ShouldBlockCrossOrigin(string origin)
        {
            return !string.IsNullOrWhiteSpace(origin) && !IsAllowedOrigin(origin);
        }
    }

    internal static class WriteSafetyGuard
    {
        public static bool TryExtractExpectedSaveGuid(string body, out int expectedGuid)
        {
            expectedGuid = 0;
            if (string.IsNullOrWhiteSpace(body)) return false;
            if (!MiniJson.TryParseFlatObject(body, out var dict, out _)) return false;
            if (!dict.TryGetValue("expectedSaveGuid", out string raw) || string.IsNullOrWhiteSpace(raw))
                return false;
            if (!int.TryParse(raw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed) || parsed <= 0)
                return false;
            expectedGuid = parsed;
            return true;
        }

        public static bool IsSaveGuidMismatch(int expectedGuid, int activeSaveGuid)
        {
            return expectedGuid > 0 && activeSaveGuid != expectedGuid;
        }
    }

    internal static class MoneyOverflowGuard
    {
        public const long SafeMaxClubMoney = 1_900_000_000L;
        public const long SafeMinClubMoney = -1_900_000_000L;

        private static readonly string[] MoneyFieldKeywords = new[]
        {
            "số dư",
            "ngân sách",
            "quỹ lương",
            "balance",
            "budget",
            "wage",
            "salary",
            "lương",
            "phí chuyển nhượng",
            "transfer fee"
        };

        public static bool IsMoneyField(string fieldKind, string fieldName)
        {
            if (string.Equals((fieldKind ?? "").Trim(), "cash", StringComparison.OrdinalIgnoreCase))
                return true;
            if (string.IsNullOrWhiteSpace(fieldName))
                return false;

            string trimmed = fieldName.Trim();
            for (int i = 0; i < MoneyFieldKeywords.Length; i++)
            {
                if (trimmed.IndexOf(MoneyFieldKeywords[i], StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            return false;
        }

        public static bool TryDetectOverflow(string fieldKind, string fieldName, string rawValue, out string errorMsg)
        {
            errorMsg = null;
            if (!IsMoneyField(fieldKind, fieldName)) return false;
            if (string.IsNullOrWhiteSpace(rawValue)) return false;

            var sb = new StringBuilder(rawValue.Length);
            for (int i = 0; i < rawValue.Length; i++)
            {
                char c = rawValue[i];
                if (char.IsWhiteSpace(c) || c == ',' || c == '_' || c == '£' || c == '$' || c == '€' || c == '¥' || c == '₫' || c == '₩')
                    continue;
                sb.Append(c);
            }

            string cleaned = sb.ToString();
            if (cleaned.Length == 0) return false;

            bool isOverflow = false;
            if (decimal.TryParse(cleaned, NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out decimal decVal))
            {
                isOverflow = decVal > SafeMaxClubMoney || decVal < SafeMinClubMoney;
            }
            else if (double.TryParse(cleaned, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dblVal)
                && !double.IsNaN(dblVal))
            {
                isOverflow = double.IsInfinity(dblVal) || dblVal > SafeMaxClubMoney || dblVal < SafeMinClubMoney;
            }
            else
            {
                return false;
            }

            if (!isOverflow) return false;

            errorMsg = $"Giá trị tài chính '{rawValue.Trim()}' vượt ngưỡng an toàn Int32 (±1,900,000,000) — đã chặn ghi để tránh tràn số gây phá sản CLB trong FM27.";
            return true;
        }
    }

    internal static class ActionPayloadHelper
    {
        public static void ClassifyPayload(
            string rawVal,
            string explicitType,
            out PayloadKind kind,
            out bool boolVal,
            out int intVal,
            out long longVal,
            out double doubleVal,
            out string strVal)
        {
            kind = PayloadKind.Null;
            boolVal = false;
            intVal = 0;
            longVal = 0;
            doubleVal = 0;
            strVal = null;

            string typeHint = (explicitType ?? "").Trim().ToLowerInvariant();
            if (rawVal == null || typeHint == "null")
            {
                kind = PayloadKind.Null;
                return;
            }

            if (typeHint == "string")
            {
                kind = PayloadKind.String;
                strVal = rawVal;
                return;
            }

            if (rawVal.Length == 0)
            {
                kind = PayloadKind.Null;
                return;
            }

            string trimmed = rawVal.Trim();
            if (typeHint == "bool" || typeHint == "boolean")
            {
                if (trimmed.Equals("true", StringComparison.OrdinalIgnoreCase) || trimmed == "1")
                {
                    kind = PayloadKind.Bool;
                    boolVal = true;
                    return;
                }
                if (trimmed.Equals("false", StringComparison.OrdinalIgnoreCase) || trimmed == "0")
                {
                    kind = PayloadKind.Bool;
                    boolVal = false;
                    return;
                }
                kind = PayloadKind.String;
                strVal = rawVal;
                return;
            }

            if (typeHint == "int" || typeHint == "int32")
            {
                if (int.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out int iv))
                {
                    kind = PayloadKind.Int32;
                    intVal = iv;
                    return;
                }
            }
            else if (typeHint == "long" || typeHint == "int64")
            {
                if (long.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long lv))
                {
                    kind = PayloadKind.Int64;
                    longVal = lv;
                    return;
                }
            }
            else if (typeHint == "double" || typeHint == "float" || typeHint == "number")
            {
                if (double.TryParse(trimmed, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                    && !double.IsNaN(dv) && !double.IsInfinity(dv))
                {
                    kind = PayloadKind.Double;
                    doubleVal = dv;
                    return;
                }
            }

            if (trimmed.Equals("true", StringComparison.OrdinalIgnoreCase))
            {
                kind = PayloadKind.Bool;
                boolVal = true;
                return;
            }
            if (trimmed.Equals("false", StringComparison.OrdinalIgnoreCase))
            {
                kind = PayloadKind.Bool;
                boolVal = false;
                return;
            }
            if (int.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out int autoInt))
            {
                kind = PayloadKind.Int32;
                intVal = autoInt;
                return;
            }
            if (long.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long autoLong))
            {
                kind = PayloadKind.Int64;
                longVal = autoLong;
                return;
            }
            if (double.TryParse(trimmed, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double autoDouble)
                && !double.IsNaN(autoDouble) && !double.IsInfinity(autoDouble))
            {
                kind = PayloadKind.Double;
                doubleVal = autoDouble;
                return;
            }

            kind = PayloadKind.String;
            strVal = rawVal;
        }
    }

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
                case (int)DatabaseTableType.NationalTeamContainer:
                    bucketProp = "NationalTeamContainers";
                    return true;
                default:
                    bucketProp = null;
                    return false;
            }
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
                    maxScan = 512;
                    return true;
                case (int)DatabaseTableType.Club:
                case (int)DatabaseTableType.Comp:
                case (int)DatabaseTableType.Stadium:
                case (int)DatabaseTableType.Award:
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
        // [v6.0.7] In FM27, ActionID values (235 non-None menu action IDs) have ZERO overlap with
        // InteropEventIDs (882 event IDs). Sending (uint)actionId directly via _interop.SendEvent is
        // silently ignored by FM27 C++; EVERY valid ActionID (including PlayerRemoveAllInjuries,
        // PlayerRemoveAllBans, PlayerRemoveAllUnhappiness, TeamRemoveAll*, TeamContainer*,
        // PersonFreezeAttributes, etc.) must execute canonically through GameReference.Action ->
        // Items -> Event (EventFmxDoAction = 44) + ActionData unless explicitly overridden.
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
                        && (position.IndexOf("GK", StringComparison.OrdinalIgnoreCase) >= 0
                            || position.IndexOf("TM", StringComparison.OrdinalIgnoreCase) >= 0);
                    if (!isGoalkeeper && !posGk) return false;
                }
            }

            if (!string.IsNullOrEmpty(f.Position))
            {
                if (string.IsNullOrEmpty(position)) return false;
                string[] tokens = f.Position.Split(new[] { ',', '|' }, StringSplitOptions.RemoveEmptyEntries);
                bool anyPos = false;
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
            long injuryProneness)
        {
            if (!MatchesPerson(f, dbIdx, uid, name, ca, pa, age, position, nationality, isPlayer, isNonPlayer, isUnemployed, isGoalkeeper))
                return false;

            if (f == null) return true;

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

    internal static class CoachingAttrHelper
    {
        // Verified 13 zero-context FM27 PersonReference staff coaching attributes
        // (FM27 unifies GK coaching into GoalkeepingCoaching; gkShotStopping/gkHandling map from it when separate props are absent)
        public static readonly string[] StaffCoachingProps = new[]
        {
            "Attacking",
            "Defending",
            "CoachingFitness",
            "GoalkeepingCoaching",
            "Tactical",
            "Technical",
            "Possession",
            "SetPieces",
            "Determination",
            "Authority",
            "PeopleManagement",
            "Motivating",
            "WorkingWithYoungster"
        };

        public static int ClampAttr(long? raw)
        {
            if (!raw.HasValue) return 0;
            long v = raw.Value;
            if (v < 0) return 0;
            if (v > 20) return 20;
            return (int)v;
        }

        public static int ResolveGkSubAttr(int? specific, int goalkeepingFallback)
        {
            int gk = ClampAttr(goalkeepingFallback);
            if (specific.HasValue && specific.Value > 0)
                return ClampAttr(specific.Value);
            return gk;
        }

        public static string BuildCoachingJson(
            int attacking,
            int defending,
            int fitness,
            int goalkeeping,
            int tactical,
            int technical,
            int possession,
            int setPieces,
            int determination,
            int discipline,
            int motivating,
            int peopleManagement,
            int workingWithYoungsters,
            int? gkShotStopping = null,
            int? gkHandling = null)
        {
            int gk = ClampAttr(goalkeeping);
            int shot = ResolveGkSubAttr(gkShotStopping, gk);
            int hand = ResolveGkSubAttr(gkHandling, gk);

            var sb = new StringBuilder(280);
            sb.Append("{");
            sb.Append($"\"attacking\":{MiniJson.Num(ClampAttr(attacking))},");
            sb.Append($"\"defending\":{MiniJson.Num(ClampAttr(defending))},");
            sb.Append($"\"fitness\":{MiniJson.Num(ClampAttr(fitness))},");
            sb.Append($"\"goalkeeping\":{MiniJson.Num(gk)},");
            sb.Append($"\"gkShotStopping\":{MiniJson.Num(shot)},");
            sb.Append($"\"gkHandling\":{MiniJson.Num(hand)},");
            sb.Append($"\"tactical\":{MiniJson.Num(ClampAttr(tactical))},");
            sb.Append($"\"technical\":{MiniJson.Num(ClampAttr(technical))},");
            sb.Append($"\"possession\":{MiniJson.Num(ClampAttr(possession))},");
            sb.Append($"\"setPieces\":{MiniJson.Num(ClampAttr(setPieces))},");
            sb.Append($"\"determination\":{MiniJson.Num(ClampAttr(determination))},");
            sb.Append($"\"discipline\":{MiniJson.Num(ClampAttr(discipline))},");
            sb.Append($"\"motivating\":{MiniJson.Num(ClampAttr(motivating))},");
            sb.Append($"\"peopleManagement\":{MiniJson.Num(ClampAttr(peopleManagement))},");
            sb.Append($"\"workingWithYoungsters\":{MiniJson.Num(ClampAttr(workingWithYoungsters))}");
            sb.Append("}");
            return sb.ToString();
        }
    }

    internal static class ClubAuditHelper
    {
        public const int MaxAuditPlayers = 45;

        public static readonly string[] AuditPlayerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "Condition", "Sharpness", "Fatigue",
            "Morale", "MoraleString",
            "IsInjured", "CurrentInjury", "SuspensionsCount", "InjuryProneness",
            "ContextContractWeeklyWage", "TransferValueRange", "FullContract",
            "HierarchyOverallHappinessLevel", "HappinessNegativesCount"
        };

        public static readonly string[] AuditContractProps = new[]
        {
            "EndDate", "EndDateShortText",
            "MinimumFeeReleaseClauseValue",
            "WillLeaveAtEndOfContract",
            "IsContractExpiringSoon"
        };

        public static int ClampPlayerCount(int rawCount)
        {
            if (rawCount <= 0) return 0;
            return rawCount > MaxAuditPlayers ? MaxAuditPlayers : rawCount;
        }

        public static long ParseMoneyValue(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = DynamicValueHelper.SanitizeText(raw);
            if (string.IsNullOrEmpty(s)) return 0;

            string trimmed = s.Trim();
            if (trimmed == "-" || trimmed == "--" || trimmed.Equals("none", StringComparison.OrdinalIgnoreCase)
                || trimmed.Equals("n/a", StringComparison.OrdinalIgnoreCase)
                || trimmed.IndexOf("not for sale", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                return 0;
            }

            double multiplier = 1.0;
            string work = trimmed.Replace("\u00A0", " ").Trim();

            int slashIdx = work.IndexOf('/');
            if (slashIdx > 0) work = work.Substring(0, slashIdx).Trim();

            int numStart = -1;
            int numEnd = -1;
            bool isNeg = false;
            for (int i = 0; i < work.Length; i++)
            {
                char c = work[i];
                if (c >= '0' && c <= '9')
                {
                    if (numStart < 0)
                    {
                        numStart = i;
                        if (i > 0 && work[i - 1] == '-') isNeg = true;
                    }
                    numEnd = i;
                }
                else if (numStart >= 0 && (c == '.' || c == ','))
                {
                    if (i + 1 < work.Length && work[i + 1] >= '0' && work[i + 1] <= '9')
                        numEnd = i;
                    else
                        break;
                }
                else if (numStart >= 0)
                {
                    break;
                }
            }

            if (numStart < 0 || numEnd < numStart || isNeg) return 0;

            string numPart = work.Substring(numStart, numEnd - numStart + 1);
            int afterIdx = numEnd + 1;
            while (afterIdx < work.Length && work[afterIdx] == ' ') afterIdx++;
            if (afterIdx < work.Length)
            {
                char suf = char.ToUpperInvariant(work[afterIdx]);
                if (suf == 'B') multiplier = 1_000_000_000.0;
                else if (suf == 'M') multiplier = 1_000_000.0;
                else if (suf == 'K') multiplier = 1_000.0;
            }

            int lastComma = numPart.LastIndexOf(',');
            int lastDot = numPart.LastIndexOf('.');
            if (lastComma >= 0 && lastDot >= 0)
            {
                if (lastComma > lastDot)
                    numPart = numPart.Replace(".", "").Replace(',', '.');
                else
                    numPart = numPart.Replace(",", "");
            }
            else if (lastComma >= 0)
            {
                int digitsAfter = numPart.Length - lastComma - 1;
                int commaCount = 0;
                for (int i = 0; i < numPart.Length; i++) if (numPart[i] == ',') commaCount++;
                if (commaCount == 1 && digitsAfter <= 2 && multiplier > 1.0)
                    numPart = numPart.Replace(',', '.');
                else
                    numPart = numPart.Replace(",", "");
            }
            else if (lastDot >= 0)
            {
                int digitsAfter = numPart.Length - lastDot - 1;
                int dotCount = 0;
                for (int i = 0; i < numPart.Length; i++) if (numPart[i] == '.') dotCount++;
                if (dotCount > 1 || (dotCount == 1 && digitsAfter == 3 && multiplier == 1.0))
                    numPart = numPart.Replace(".", "");
            }

            if (!double.TryParse(numPart, NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed)
                || double.IsNaN(parsed) || double.IsInfinity(parsed) || parsed <= 0.0)
            {
                return 0;
            }

            double scaled = parsed * multiplier;
            if (scaled >= (double)long.MaxValue) return long.MaxValue;
            return (long)Math.Round(scaled);
        }

        public static long ParseTransferValueMax(string rangeText)
        {
            if (string.IsNullOrWhiteSpace(rangeText)) return 0;
            string s = DynamicValueHelper.SanitizeText(rangeText);
            if (string.IsNullOrEmpty(s)) return 0;
            if (s.IndexOf("not for sale", StringComparison.OrdinalIgnoreCase) >= 0) return 0;

            string[] parts = s.Split(new[] { '-', '\u2013', '\u2014' }, StringSplitOptions.RemoveEmptyEntries);
            long maxVal = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                long v = ParseMoneyValue(parts[i]);
                if (v > maxVal) maxVal = v;
            }
            return maxVal;
        }

        public static int ComputeContractMonthsLeft(string contractExpiryRaw, string gameDateRaw, bool isExpiringSoonFallback = false)
        {
            if (!string.IsNullOrWhiteSpace(contractExpiryRaw)
                && !string.IsNullOrWhiteSpace(gameDateRaw)
                && GameDateFormatHelper.TryParseToIsoDate(contractExpiryRaw, out string endIso)
                && GameDateFormatHelper.TryParseToIsoDate(gameDateRaw, out string gameIso)
                && DateWriteHelper.TryParseIsoDate(endIso, out int ey, out int em, out int ed, out _)
                && DateWriteHelper.TryParseIsoDate(gameIso, out int gy, out int gm, out int gd, out _))
            {
                int months = (ey - gy) * 12 + (em - gm);
                if (ed < gd) months--;
                return months < 0 ? 0 : months;
            }

            return isExpiringSoonFallback ? 6 : -1;
        }

        public static bool ComputeIsUnhappy(long? hierarchyHappinessLevel, long happinessNegativesCount, long morale)
        {
            if (happinessNegativesCount > 0) return true;
            if (hierarchyHappinessLevel.HasValue && hierarchyHappinessLevel.Value < 0) return true;
            if (morale > 0 && morale <= 5) return true;
            return false;
        }
    }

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

        public static HashSet<string> ExtractPositionTokens(string rawPos)
        {
            var tokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (string.IsNullOrWhiteSpace(rawPos)) return tokens;

            string[] clauses = rawPos.Split(new[] { ',', ';', '|' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < clauses.Length; i++)
            {
                string clause = clauses[i].Trim();
                if (clause.Length == 0) continue;

                string sides = "";
                string basePart = clause;
                int openParen = clause.IndexOf('(');
                int closeParen = openParen >= 0 ? clause.IndexOf(')', openParen + 1) : -1;
                if (openParen >= 0 && closeParen > openParen)
                {
                    sides = clause.Substring(openParen + 1, closeParen - openParen - 1).Trim().ToUpperInvariant();
                    basePart = clause.Substring(0, openParen).Trim();
                }

                string[] roles = basePart.Split(new[] { '/', ' ' }, StringSplitOptions.RemoveEmptyEntries);
                for (int r = 0; r < roles.Length; r++)
                {
                    string role = roles[r].Trim().ToUpperInvariant();
                    if (role.Length == 0) continue;

                    if (role == "GK" || role == "TM") { tokens.Add("GK"); continue; }
                    if (role == "ST" || role == "STC" || role == "SC" || role == "FC" || role == "CF") { tokens.Add("ST"); continue; }
                    if (role == "DM" || role == "DMC") { tokens.Add("DM"); continue; }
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

                    if (role == "D" || role == "WB" || role == "M" || role == "AM")
                    {
                        if (sides.Length > 0)
                        {
                            for (int sIdx = 0; sIdx < sides.Length; sIdx++)
                            {
                                char sc = sides[sIdx];
                                if (sc == 'R' || sc == 'L' || sc == 'C')
                                    tokens.Add(role + sc);
                            }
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

    internal static class OppositionHelper
    {
        public const int MaxOppositionPlayers = 35;

        public static readonly string[] OppositionClubProps = new[]
        {
            "UniqueId", "Name", "Reputation", "MainTeam", "Teams"
        };

        public static readonly string[] OppositionTeamProps = new[]
        {
            "Players", "Manager"
        };

        public static readonly string[] OppositionManagerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "NonPlayerCurrentAbility"
        };

        public static readonly string[] OppositionPlayerProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "PlayerCurrentAbility", "PlayerPotentialAbility",
            "Condition", "Sharpness", "Fatigue",
            "Morale", "MoraleString",
            "IsInjured", "CurrentInjury", "SuspensionsCount",
            "AttributeComposure", "AttributeBravery", "AttributeConcentration", "AttributeAnticipation",
            "AttributePace", "AttributeAcceleration", "AttributeFinishing",
            "ImportantMatches", "Consistency", "Dirtiness", "InjuryProneness"
        };

        // [v6.3.2] 11 Native metadata props when RAM Turbo reads all 17 numeric scalars & attributes
        public static readonly string[] OppositionPlayerLiteMetaProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "IsGoalkeeper",
            "MoraleString", "IsInjured", "CurrentInjury", "SuspensionsCount"
        };

        public static int ClampAttr(long? raw)
        {
            if (!raw.HasValue) return 0;
            long v = raw.Value;
            if (v < 0) return 0;
            if (v > 20) return 20;
            return (int)v;
        }

        public static int ClampPlayerCount(int rawCount)
        {
            if (rawCount <= 0) return 0;
            return rawCount > MaxOppositionPlayers ? MaxOppositionPlayers : rawCount;
        }

        public static bool IsWeakLink(
            int composure,
            int bravery,
            int concentration,
            int importantMatches,
            int consistency,
            int dirtiness,
            long condition,
            long morale)
        {
            if (condition > 0 && condition < 7500) return true;
            if (morale > 0 && morale <= 6) return true;
            if (dirtiness >= 15) return true;
            if (importantMatches > 0 && importantMatches <= 8) return true;
            if (composure > 0 && bravery > 0 && composure <= 9 && bravery <= 9) return true;
            if (concentration > 0 && consistency > 0 && concentration <= 9 && consistency <= 9) return true;
            return false;
        }
    }

    internal sealed class BindingScope
    {
        private readonly object _lock = new object();
        private readonly List<(Bindings.Key key, Bindings.ValueChangedCallback cb)> _handles = new List<(Bindings.Key, Bindings.ValueChangedCallback)>();
        private readonly List<Bindings.Key> _roots = new List<Bindings.Key>();
        private volatile bool _disposed;

        public bool IsDisposed => _disposed;

        public int HandleCount
        {
            get { lock (_lock) return _handles.Count; }
        }

        public bool AddHandle(Bindings.Key key, Bindings.ValueChangedCallback cb)
        {
            lock (_lock)
            {
                if (_disposed) return false;
                _handles.Add((key, cb));
                return true;
            }
        }

        public bool AddRoot(Bindings.Key rootKey)
        {
            lock (_lock)
            {
                if (_disposed) return false;
                _roots.Add(rootKey);
                return true;
            }
        }

        public void Dispose(BindingSubsystem bindings)
        {
            List<(Bindings.Key key, Bindings.ValueChangedCallback cb)> handles;
            List<Bindings.Key> roots;
            lock (_lock)
            {
                if (_disposed) return;
                _disposed = true;
                handles = new List<(Bindings.Key, Bindings.ValueChangedCallback)>(_handles);
                roots = new List<Bindings.Key>(_roots);
                _handles.Clear();
                _roots.Clear();
            }

            if (bindings == null) return;
            for (int i = handles.Count - 1; i >= 0; i--)
            {
                try
                {
                    var k = handles[i].key;
                    bindings.Unbind(ref k, handles[i].cb);
                }
                catch { }
            }
            for (int i = roots.Count - 1; i >= 0; i--)
            {
                try
                {
                    var rk = roots[i];
                    bindings.Remove(ref rk);
                }
                catch { }
            }
        }
    }

    internal struct SectionTreeHop
    {
        public string ListProp; // "Sections" | "SegmentedSections" (or groupName at hop 0)
        public int Index;
    }

    internal static class WriteRefreshPathHelper
    {
        public static bool IsPathAncestorOrMatch(string curPath, string targetPath)
        {
            if (string.IsNullOrWhiteSpace(targetPath)) return true;
            if (string.IsNullOrWhiteSpace(curPath)) return true;
            string cur = curPath.Trim();
            string tgt = targetPath.Trim();
            if (string.Equals(cur, tgt, StringComparison.OrdinalIgnoreCase)) return true;
            return tgt.Length > cur.Length + 3
                && tgt.StartsWith(cur, StringComparison.OrdinalIgnoreCase)
                && tgt.Substring(cur.Length, 3) == " > ";
        }

        public static bool ShouldTakeSyncOptionFastPath(string valueStr, string labelStr)
        {
            return !string.IsNullOrEmpty(valueStr) && !string.IsNullOrEmpty(labelStr);
        }

        public static bool IsUsableOption(string valueStr, string labelStr)
        {
            return !string.IsNullOrWhiteSpace(valueStr) || !string.IsNullOrWhiteSpace(labelStr);
        }

        private static bool TryParseNormBool(string s, out bool val)
        {
            val = false;
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            if (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") { val = true; return true; }
            if (t.Equals("false", StringComparison.OrdinalIgnoreCase) || t == "0") { val = false; return true; }
            return false;
        }

        /// <summary>
        /// Detects when FM27 C++ silently ignored a write (requested value differs from pre-write value,
        /// yet readback remained identically equal to the pre-write value — NOT clamped to a different value).
        /// </summary>
        public static bool LooksSilentlyDropped(string kind, string preVal, string requestedVal, string readbackVal)
        {
            if (string.IsNullOrWhiteSpace(kind)
                || string.IsNullOrWhiteSpace(preVal)
                || string.IsNullOrWhiteSpace(requestedVal)
                || string.IsNullOrWhiteSpace(readbackVal))
                return false;

            string k = kind.Trim().ToLowerInvariant();
            if (k == "number" || k == "cash")
            {
                if (double.TryParse(preVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double preD)
                    && double.TryParse(requestedVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double reqD)
                    && double.TryParse(readbackVal.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double rbD))
                {
                    return Math.Abs(reqD - preD) > 1e-6 && Math.Abs(rbD - preD) <= 1e-6;
                }
                return false;
            }

            if (k == "boolean")
            {
                if (TryParseNormBool(preVal, out bool preB)
                    && TryParseNormBool(requestedVal, out bool reqB)
                    && TryParseNormBool(readbackVal, out bool rbB))
                {
                    return reqB != preB && rbB == preB;
                }
                return false;
            }

            return false;
        }

        internal enum SilentDropResolution
        {
            Accepted,
            RetryAutoHeal,
            Rejected
        }

        /// <summary>
        /// Evaluates post-write readback for silent-drop handling:
        /// - attempt == 0 with an active session -> RetryAutoHeal (refresh handle and retry once)
        /// - attempt > 0 (or non-healable) while still silently dropped -> Rejected (FM27 C++ locked/ignored the write)
        /// - otherwise -> Accepted
        /// </summary>
        public static SilentDropResolution ResolveSilentDropOutcome(
            int attempt,
            bool isTableCell,
            bool canAutoHealSession,
            string kind,
            string preVal,
            string requestedVal,
            string readbackVal)
        {
            if (isTableCell) return SilentDropResolution.Accepted;
            if (!LooksSilentlyDropped(kind, preVal, requestedVal, readbackVal))
                return SilentDropResolution.Accepted;
            if (attempt == 0 && canAutoHealSession)
                return SilentDropResolution.RetryAutoHeal;
            return SilentDropResolution.Rejected;
        }

        public static string FormatWriteRejectedMessage(string fieldName, string currentVal)
        {
            return $"FM27 từ chối thay đổi '{fieldName}' (giá trị vẫn là {currentVal} — trường này bị game khóa hoặc chỉ đọc)";
        }

        public static bool IsZeroNumericString(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            return double.TryParse(s.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double d)
                && Math.Abs(d) <= 1e-9;
        }

        /// <summary>
        /// Detects FM27 C++ sentinel-locked numeric fields whose live value is 0 while FM27's own
        /// metadata declares MinValue >= 1 (e.g., Human Manager's unused Negotiating/TacticalKnowledge/
        /// Physiotherapy/SportsScience attributes) or a zero-width locked range MinValue == MaxValue == 0.
        /// </summary>
        public static bool IsLockedZeroField(string valueStr, string minValueStr, string maxValueStr)
        {
            if (!IsZeroNumericString(valueStr)) return false;
            double minD = 0;
            double maxD = 0;
            bool hasMin = !string.IsNullOrWhiteSpace(minValueStr)
                && double.TryParse(minValueStr.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out minD);
            bool hasMax = !string.IsNullOrWhiteSpace(maxValueStr)
                && double.TryParse(maxValueStr.Trim(), NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out maxD);
            if (!hasMin) return false;
            if (minD >= 1.0 - 1e-9) return true;
            if (hasMax && Math.Abs(minD) <= 1e-9 && Math.Abs(maxD) <= 1e-9) return true;
            return false;
        }
    }

    internal sealed class EntitySession
    {
        private readonly object _lock = new object();
        private readonly HashSet<string> _fieldIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly HashSet<string> _tableIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly HashSet<string> _rowIds = new HashSet<string>(StringComparer.Ordinal);
        private readonly List<TableRecord> _tableRecs = new List<TableRecord>();
        private volatile bool _disposed;
        private BindingScope _activeScope;

        public long SessionId { get; }
        public string CanonicalId { get; internal set; }
        public BindingScope Scope { get { lock (_lock) return _activeScope; } }
        public InteropReference OwnerRef { get; internal set; }
        public EditorReference EditorRef { get; internal set; }
        public EntityCategory Category { get; internal set; } = EntityCategory.Other;
        public long Uid { get; internal set; }
        public int DbIndex { get; internal set; } = -1;
        public IReadOnlyList<FieldRecord> SnapshotFields { get; internal set; }
        public volatile bool NeedsWriteRefresh;
        public bool IsDisposed => _disposed;

        public EntitySession(long sessionId, string canonicalId, BindingScope scope)
        {
            SessionId = sessionId;
            CanonicalId = canonicalId;
            _activeScope = scope;
        }

        public bool CommitScope(BindingScope nextScope, BindingSubsystem bindings)
        {
            if (nextScope == null) return false;
            BindingScope oldScope;
            lock (_lock)
            {
                if (_disposed || nextScope.IsDisposed) return false;
                oldScope = _activeScope;
                _activeScope = nextScope;
            }
            if (oldScope != null && !ReferenceEquals(oldScope, nextScope))
            {
                try { oldScope.Dispose(bindings); } catch { }
            }
            return true;
        }

        public BindingScope ReplaceScope(BindingSubsystem bindings)
        {
            var nextScope = new BindingScope();
            if (!CommitScope(nextScope, bindings))
            {
                try { nextScope.Dispose(bindings); } catch { }
                return null;
            }
            return nextScope;
        }

        public bool TryAddField(string fieldId, FieldRecord rec, ConcurrentDictionary<string, FieldRecord> fieldMap, int maxFieldMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (fieldMap.Count >= maxFieldMapSize) return false;
                fieldMap[fieldId] = rec;
                _fieldIds.Add(fieldId);
                return true;
            }
        }

        public bool TryAddTable(string tableId, TableRecord rec, ConcurrentDictionary<string, TableRecord> tableMap, int maxTableMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (tableMap.Count >= maxTableMapSize) return false;
                tableMap[tableId] = rec;
                _tableIds.Add(tableId);
                if (rec != null) _tableRecs.Add(rec);
                return true;
            }
        }

        public bool TryAddRow(string rowId, RowRecord rec, ConcurrentDictionary<string, RowRecord> rowMap, int maxRowMapSize)
        {
            lock (_lock)
            {
                if (_disposed || (_activeScope != null && _activeScope.IsDisposed)) return false;
                if (rowMap.Count >= maxRowMapSize) return false;
                rowMap[rowId] = rec;
                _rowIds.Add(rowId);
                return true;
            }
        }

        public void RemoveField(string fieldId, ConcurrentDictionary<string, FieldRecord> fieldMap)
        {
            if (string.IsNullOrEmpty(fieldId)) return;
            lock (_lock)
            {
                _fieldIds.Remove(fieldId);
            }
            fieldMap.TryRemove(fieldId, out _);
        }

        public void RemoveRow(string rowId, ConcurrentDictionary<string, RowRecord> rowMap)
        {
            if (string.IsNullOrEmpty(rowId)) return;
            lock (_lock)
            {
                _rowIds.Remove(rowId);
            }
            rowMap.TryRemove(rowId, out _);
        }

        public void Dispose(BindingSubsystem bindings, ConcurrentDictionary<string, FieldRecord> fieldMap)
        {
            Dispose(bindings, fieldMap, null, null);
        }

        public void Dispose(
            BindingSubsystem bindings,
            ConcurrentDictionary<string, FieldRecord> fieldMap,
            ConcurrentDictionary<string, TableRecord> tableMap,
            ConcurrentDictionary<string, RowRecord> rowMap)
        {
            List<string> fIds;
            List<string> tIds;
            List<string> rIds;
            List<TableRecord> tRecs;
            BindingScope scopeToDispose;
            lock (_lock)
            {
                if (_disposed) return;
                _disposed = true;
                scopeToDispose = _activeScope;
                fIds = new List<string>(_fieldIds);
                tIds = new List<string>(_tableIds);
                rIds = new List<string>(_rowIds);
                tRecs = new List<TableRecord>(_tableRecs);
                _fieldIds.Clear();
                _tableIds.Clear();
                _rowIds.Clear();
                _tableRecs.Clear();
            }
            for (int i = 0; i < tRecs.Count; i++)
            {
                try { tRecs[i]?.DisposeDetail(bindings, fieldMap, rowMap); } catch { }
            }
            if (fieldMap != null)
            {
                for (int i = 0; i < fIds.Count; i++)
                    fieldMap.TryRemove(fIds[i], out _);
            }
            if (tableMap != null)
            {
                for (int i = 0; i < tIds.Count; i++)
                {
                    if (tableMap.TryRemove(tIds[i], out var tr) && tr != null)
                    {
                        try { tr.DisposeDetail(bindings, fieldMap, rowMap); } catch { }
                    }
                }
            }
            if (rowMap != null)
            {
                for (int i = 0; i < rIds.Count; i++)
                    rowMap.TryRemove(rIds[i], out _);
            }
            try { scopeToDispose?.Dispose(bindings); } catch { }
        }
    }

    internal sealed class TableRecord
    {
        public readonly object DetailLock = new object();
        public string Id;
        public long Sequence;
        public string SectionGroup;
        public string PathLabel;
        public string Name;
        public string FieldPersistentId;
        public int DbTableType = KitTableExclusionHelper.DbTableTypeCount;
        public bool AllowSort;
        public bool IsReadOnly;
        public int RowCount;
        public List<string> Columns = new List<string>();
        public EditorFieldReference FieldRef;
        public EditorReference EditorRef;
        public InteropReference OwnerRef;
        public EntitySession OwnerSession;
        public BindingScope DetailScope;
        public List<string> DetailRowIds = new List<string>();
        public List<string> DetailFieldIds = new List<string>();

        public void DisposeDetail(
            BindingSubsystem bindings,
            ConcurrentDictionary<string, FieldRecord> fieldMap,
            ConcurrentDictionary<string, RowRecord> rowMap)
        {
            BindingScope prevScope;
            List<string> prevRowIds;
            List<string> prevFieldIds;
            lock (DetailLock)
            {
                prevScope = DetailScope;
                DetailScope = null;
                prevRowIds = DetailRowIds != null && DetailRowIds.Count > 0 ? new List<string>(DetailRowIds) : null;
                prevFieldIds = DetailFieldIds != null && DetailFieldIds.Count > 0 ? new List<string>(DetailFieldIds) : null;
                if (DetailRowIds != null) DetailRowIds.Clear();
                if (DetailFieldIds != null) DetailFieldIds.Clear();
            }

            if (prevFieldIds != null && fieldMap != null)
            {
                for (int i = 0; i < prevFieldIds.Count; i++)
                {
                    if (OwnerSession != null)
                        OwnerSession.RemoveField(prevFieldIds[i], fieldMap);
                    else
                        fieldMap.TryRemove(prevFieldIds[i], out _);
                }
            }
            if (prevRowIds != null && rowMap != null)
            {
                for (int i = 0; i < prevRowIds.Count; i++)
                {
                    if (OwnerSession != null)
                        OwnerSession.RemoveRow(prevRowIds[i], rowMap);
                    else
                        rowMap.TryRemove(prevRowIds[i], out _);
                }
            }
            if (prevScope != null)
            {
                try { prevScope.Dispose(bindings); } catch { }
            }
        }
    }

    internal sealed class RowRecord
    {
        public string Id;
        public int RowIndex;
        public EditorFieldReference RowRef;
        public TableRecord OwnerTable;
        public EntitySession OwnerSession;
    }

    internal sealed class FieldRecord
    {
        public string Id;
        public long Sequence;
        public string SectionGroup;
        public string PathLabel;
        public string Name;
        public string Kind; // number | boolean | string | cash | date | color | dbrecord | ref | null
        public int FieldType = -1;
        public int DbTableType = KitTableExclusionHelper.DbTableTypeCount;
        public string NumericKindName; // SignedWhole | UnsignedWhole | FloatingPoint | Invalid | ""
        public string NumericTypeName; // DynamicNumber | Single | Double | Int32 | Int64 | UInt32 | UInt64 | etc.
        public string DateTypeName; // GameDate | SI.Core.DateTime | ""
        public string FieldPersistentId;
        public int PathNameOccurrence;
        public SectionTreeHop[] TreeHops;
        public int LeafIndex = -1;
        public bool IsTableCell;
        public string Value;
        public string DisplayValue;
        public bool IsReadOnly;
        public bool IsDynamicRef;
        public EditorFieldReference FieldRef;
        public EditorReference EditorRef;
        public InteropReference OwnerRef;
        public EntitySession OwnerSession;
        public BindingScope OwnerScope;
        public Bindings.Key RootKey;
        public bool HasRootKey;
        public Bindings.Key PropKey;
        public bool HasPropKey;
        public Bindings.Key InnerValueKey;
        public bool HasInnerValueKey;
        public Bindings.Key InnerDisplayKey;
        public bool HasInnerDisplayKey;
        public Bindings.Key RgbRedKey;
        public Bindings.Key RgbGreenKey;
        public Bindings.Key RgbBlueKey;
        public bool HasRgbKeys;
        public bool RgbBindAttempted;

        private Action _writeObserver;

        public void SetWriteObserver(Action cb)
        {
            Interlocked.Exchange(ref _writeObserver, cb);
        }

        public void ClearWriteObserver(Action expected)
        {
            Interlocked.CompareExchange(ref _writeObserver, null, expected);
        }

        public void NotifyChanged()
        {
            var cb = Volatile.Read(ref _writeObserver);
            if (cb != null)
            {
                try { cb(); } catch { }
            }
        }
    }

    internal static class NumericWriteParser
    {
        private const double MinSignedLongDouble = -9223372036854775808.0; // -2^63 (exact in double)
        private const double MaxSignedLongExclusiveDouble = 9223372036854775808.0; // +2^63 (exact in double)
        private const double MaxUnsignedLongExclusiveDouble = 18446744073709551616.0; // 2^64 (exact in double)

        public static bool TryParse(
            string valStr,
            string numericKindName,
            string numericTypeName,
            out NumericWriteKind writeKind,
            out long signedVal,
            out ulong unsignedVal,
            out double doubleVal,
            out string err)
        {
            writeKind = NumericWriteKind.None;
            signedVal = 0;
            unsignedVal = 0;
            doubleVal = 0;
            err = null;

            string trimmed = (valStr ?? "").Trim();
            if (string.IsNullOrEmpty(trimmed))
            {
                err = $"Invalid numeric value '{valStr}'";
                return false;
            }

            string kind = numericKindName ?? "";
            string typeName = numericTypeName ?? "";

            bool isFloating = kind.Equals("FloatingPoint", StringComparison.OrdinalIgnoreCase)
                || (string.IsNullOrEmpty(kind) && (typeName == "Single" || typeName == "Double"));
            bool isUnsigned = kind.Equals("UnsignedWhole", StringComparison.OrdinalIgnoreCase)
                || (string.IsNullOrEmpty(kind) && (typeName == "UInt64" || typeName == "UInt32" || typeName == "UInt16" || typeName == "Byte"));
            bool isSigned = kind.Equals("SignedWhole", StringComparison.OrdinalIgnoreCase)
                || (string.IsNullOrEmpty(kind) && (typeName == "Int64" || typeName == "Int32" || typeName == "Int16" || typeName == "SByte"));

            bool isUnknownNumeric = !isFloating && !isUnsigned && !isSigned;
            if (isFloating || (isUnknownNumeric && trimmed.IndexOf('.') >= 0))
            {
                if (!double.TryParse(trimmed, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                    || double.IsNaN(dv) || double.IsInfinity(dv))
                {
                    err = $"Invalid floating-point value '{valStr}'";
                    return false;
                }
                writeKind = NumericWriteKind.Double;
                doubleVal = dv;
                return true;
            }

            if (isUnsigned)
            {
                if (ulong.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out ulong ulv))
                {
                    unsignedVal = ulv;
                    writeKind = ulv <= uint.MaxValue ? NumericWriteKind.UInt32 : NumericWriteKind.UInt64;
                    return true;
                }
                if (double.TryParse(trimmed, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                    && !double.IsNaN(dv) && !double.IsInfinity(dv) && dv >= 0.0)
                {
                    double rounded = Math.Round(dv);
                    if (rounded >= 0.0 && rounded < MaxUnsignedLongExclusiveDouble)
                    {
                        ulong ul = (ulong)rounded;
                        unsignedVal = ul;
                        writeKind = ul <= uint.MaxValue ? NumericWriteKind.UInt32 : NumericWriteKind.UInt64;
                        return true;
                    }
                }
                err = $"Invalid unsigned numeric value '{valStr}'";
                return false;
            }

            // SignedWhole or default whole
            if (long.TryParse(trimmed, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long lv))
            {
                signedVal = lv;
                writeKind = (lv >= int.MinValue && lv <= int.MaxValue) ? NumericWriteKind.Int32 : NumericWriteKind.Int64;
                return true;
            }
            if (double.TryParse(trimmed, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dsv)
                && !double.IsNaN(dsv) && !double.IsInfinity(dsv))
            {
                double rounded = Math.Round(dsv);
                if (rounded >= MinSignedLongDouble && rounded < MaxSignedLongExclusiveDouble)
                {
                    long l = (long)rounded;
                    signedVal = l;
                    writeKind = (l >= int.MinValue && l <= int.MaxValue) ? NumericWriteKind.Int32 : NumericWriteKind.Int64;
                    return true;
                }
            }

            err = $"Invalid numeric value '{valStr}'";
            return false;
        }
    }

    internal static class RefKeyHelper
    {
        public const int MaxDbIndex = 0x00FFFFFF;

        public static int SafeScanUpperBound(EntityCategory cat)
        {
            switch (cat)
            {
                case EntityCategory.Person: return 240_000;
                case EntityCategory.Club: return 60_000;
                case EntityCategory.Competition: return 15_000;
                case EntityCategory.Nation: return 2_500;
                case EntityCategory.NationalTeam: return 2_500;
                default: return 60_000;
            }
        }

        public static string CategoryPrefix(EntityCategory cat)
        {
            switch (cat)
            {
                case EntityCategory.Club: return "c";
                case EntityCategory.Competition: return "comp";
                case EntityCategory.Nation: return "nat";
                case EntityCategory.NationalTeam: return "ntc";
                case EntityCategory.Person: return "p";
                default: return "o";
            }
        }

        public static string CategoryKindString(EntityCategory cat)
        {
            switch (cat)
            {
                case EntityCategory.Club: return "club";
                case EntityCategory.Competition: return "competition";
                case EntityCategory.Nation: return "nation";
                case EntityCategory.NationalTeam: return "national_team";
                case EntityCategory.Person: return "person";
                default: return "other";
            }
        }

        public static string BuildRefKey(EntityCategory cat, long uid, int dbIdx, string fallbackSuffix = null)
        {
            string prefix = CategoryPrefix(cat);
            if (dbIdx >= 0 && dbIdx <= MaxDbIndex && cat != EntityCategory.Other)
            {
                if (uid > 0)
                    return $"{prefix}_{uid.ToString(CultureInfo.InvariantCulture)}_db_{dbIdx.ToString(CultureInfo.InvariantCulture)}";
                return $"{prefix}_db_{dbIdx.ToString(CultureInfo.InvariantCulture)}";
            }
            if (uid > 0)
                return $"{prefix}_{uid.ToString(CultureInfo.InvariantCulture)}";
            return $"{prefix}_{fallbackSuffix ?? "0"}";
        }

        public static bool TryParseDbRefKey(string refKey, out EntityCategory cat, out int dbIdx)
        {
            return TryParseDbRefKey(refKey, out cat, out dbIdx, out _);
        }

        public static bool TryParseDbRefKey(string refKey, out EntityCategory cat, out int dbIdx, out long expectedUid)
        {
            cat = EntityCategory.Other;
            dbIdx = -1;
            expectedUid = 0;
            if (string.IsNullOrWhiteSpace(refKey)) return false;

            string s = refKey.Trim();
            string rest;
            if (s.StartsWith("nationalteam_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.NationalTeam;
                rest = s.Substring(13);
            }
            else if (s.StartsWith("competition_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Competition;
                rest = s.Substring(12);
            }
            else if (s.StartsWith("person_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Person;
                rest = s.Substring(7);
            }
            else if (s.StartsWith("nation_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Nation;
                rest = s.Substring(7);
            }
            else if (s.StartsWith("club_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Club;
                rest = s.Substring(5);
            }
            else if (s.StartsWith("comp_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Competition;
                rest = s.Substring(5);
            }
            else if (s.StartsWith("nat_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Nation;
                rest = s.Substring(4);
            }
            else if (s.StartsWith("ntc_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.NationalTeam;
                rest = s.Substring(4);
            }
            else if (s.StartsWith("p_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Person;
                rest = s.Substring(2);
            }
            else if (s.StartsWith("c_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Club;
                rest = s.Substring(2);
            }
            else
            {
                return false;
            }

            string idxPart;
            if (rest.StartsWith("db_", StringComparison.OrdinalIgnoreCase))
            {
                idxPart = rest.Substring(3);
            }
            else
            {
                int dbMarker = rest.IndexOf("_db_", StringComparison.OrdinalIgnoreCase);
                if (dbMarker <= 0) return false;
                string uidPart = rest.Substring(0, dbMarker);
                if (!long.TryParse(uidPart, NumberStyles.None, CultureInfo.InvariantCulture, out long parsedUid) || parsedUid <= 0)
                    return false;
                expectedUid = parsedUid;
                idxPart = rest.Substring(dbMarker + 4);
            }

            if (string.IsNullOrEmpty(idxPart)) return false;
            if (!int.TryParse(idxPart, NumberStyles.None, CultureInfo.InvariantCulture, out int parsed))
                return false;
            if (parsed < 0 || parsed > MaxDbIndex)
                return false;

            dbIdx = parsed;
            return true;
        }

        public static bool TryParseLegacyUidRefKey(string refKey, out EntityCategory cat, out long uid)
        {
            cat = EntityCategory.Other;
            uid = 0;
            if (string.IsNullOrWhiteSpace(refKey)) return false;

            string s = refKey.Trim();
            string numPart;
            if (s.StartsWith("club_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Club;
                numPart = s.Substring(5);
            }
            else if (s.StartsWith("person_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Person;
                numPart = s.Substring(7);
            }
            else if (s.StartsWith("c_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Club;
                numPart = s.Substring(2);
            }
            else if (s.StartsWith("p_", StringComparison.OrdinalIgnoreCase))
            {
                cat = EntityCategory.Person;
                numPart = s.Substring(2);
            }
            else
            {
                return false;
            }

            return long.TryParse(numPart, NumberStyles.None, CultureInfo.InvariantCulture, out uid) && uid > 0;
        }
    }

    internal static class FieldDedupeHelper
    {
        public static int GroupOrderPriority(string groupName)
        {
            switch (groupName)
            {
                case "PlayerAttributeSections":
                case "StaffDetailsSections":
                    return 0;
                case "ClubContractSections":
                case "NationContractSections":
                    return 1;
                case "Sections":
                    return 2;
                default:
                    return 3;
            }
        }

        public static int ScoreCandidate(FieldRecord r)
        {
            if (r == null) return int.MinValue;
            int score = 0;
            if (!r.IsReadOnly) score += 1000;
            if (!string.Equals(r.Kind, "null", StringComparison.Ordinal)) score += 200;
            if (!string.Equals(r.Kind, "ref", StringComparison.Ordinal)
                && !string.Equals(r.Kind, "null", StringComparison.Ordinal))
                score += 100;
            if (!string.IsNullOrEmpty(r.Value)) score += 50;
            if (!string.IsNullOrEmpty(r.DisplayValue)
                && !string.Equals(r.DisplayValue, r.Value, StringComparison.Ordinal))
                score += 25;
            return score;
        }

        private static bool CandidateBeats(FieldRecord candidate, FieldRecord incumbent)
        {
            int cScore = ScoreCandidate(candidate);
            int iScore = ScoreCandidate(incumbent);
            if (cScore != iScore) return cScore > iScore;

            int cPrio = GroupOrderPriority(candidate.SectionGroup);
            int iPrio = GroupOrderPriority(incumbent.SectionGroup);
            if (cPrio != iPrio) return cPrio < iPrio;

            return candidate.Sequence < incumbent.Sequence;
        }

        public static List<FieldRecord> Deduplicate(
            List<FieldRecord> ordered,
            bool multiGroup,
            out List<FieldRecord> dropped)
        {
            dropped = new List<FieldRecord>();
            if (ordered == null || ordered.Count == 0)
                return new List<FieldRecord>();

            if (!multiGroup)
                return new List<FieldRecord>(ordered);

            var groupPidCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var groupPathNameCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            var pidWinners = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var pathNameWinners = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            var slotKeys = new List<(string pidSlot, string pathNameSlot)>(ordered.Count);
            var result = new List<FieldRecord>(ordered.Count);

            foreach (var r in ordered)
            {
                string grp = r.SectionGroup ?? "";
                string pidSlot = null;
                if (!string.IsNullOrEmpty(r.FieldPersistentId))
                {
                    string basePid = $"{r.PathLabel}::{r.FieldPersistentId}::{r.Name}";
                    string grpPidKey = $"{grp}||{basePid}";
                    groupPidCounts.TryGetValue(grpPidKey, out int occ);
                    groupPidCounts[grpPidKey] = occ + 1;
                    pidSlot = $"{basePid}#{occ.ToString(CultureInfo.InvariantCulture)}";
                }

                string pathNameSlot = null;
                if (!string.IsNullOrEmpty(r.Name))
                {
                    string basePathName = $"{r.PathLabel}::{r.Name}";
                    string grpPathNameKey = $"{grp}||{basePathName}";
                    groupPathNameCounts.TryGetValue(grpPathNameKey, out int occ);
                    groupPathNameCounts[grpPathNameKey] = occ + 1;
                    pathNameSlot = $"{basePathName}#{occ.ToString(CultureInfo.InvariantCulture)}";
                }

                int matchedIdx = -1;
                if (pidSlot != null && pidWinners.TryGetValue(pidSlot, out int pIdx))
                {
                    var existing = result[pIdx];
                    if (existing != null && !string.Equals(existing.SectionGroup, r.SectionGroup, StringComparison.Ordinal))
                        matchedIdx = pIdx;
                }
                if (matchedIdx < 0 && pathNameSlot != null && pathNameWinners.TryGetValue(pathNameSlot, out int pnIdx))
                {
                    var existing = result[pnIdx];
                    if (existing != null && !string.Equals(existing.SectionGroup, r.SectionGroup, StringComparison.Ordinal))
                        matchedIdx = pnIdx;
                }

                if (matchedIdx >= 0)
                {
                    var incumbent = result[matchedIdx];
                    if (CandidateBeats(r, incumbent))
                    {
                        dropped.Add(incumbent);
                        result[matchedIdx] = r;
                        var prevKeys = slotKeys[matchedIdx];

                        // Clean stale pidWinners / pathNameWinners pointers owned by the displaced incumbent
                        if (prevKeys.pidSlot != null
                            && !string.Equals(prevKeys.pidSlot, pidSlot, StringComparison.OrdinalIgnoreCase)
                            && pidWinners.TryGetValue(prevKeys.pidSlot, out int oldPidIdx)
                            && oldPidIdx == matchedIdx)
                        {
                            pidWinners.Remove(prevKeys.pidSlot);
                        }
                        if (prevKeys.pathNameSlot != null
                            && !string.Equals(prevKeys.pathNameSlot, pathNameSlot, StringComparison.OrdinalIgnoreCase)
                            && pathNameWinners.TryGetValue(prevKeys.pathNameSlot, out int oldPnIdx)
                            && oldPnIdx == matchedIdx)
                        {
                            pathNameWinners.Remove(prevKeys.pathNameSlot);
                        }

                        slotKeys[matchedIdx] = (pidSlot, pathNameSlot);
                        if (pidSlot != null) pidWinners[pidSlot] = matchedIdx;
                        if (pathNameSlot != null) pathNameWinners[pathNameSlot] = matchedIdx;
                    }
                    else
                    {
                        dropped.Add(r);
                    }
                }
                else
                {
                    int newIdx = result.Count;
                    result.Add(r);
                    slotKeys.Add((pidSlot, pathNameSlot));
                    if (pidSlot != null && !pidWinners.ContainsKey(pidSlot))
                        pidWinners[pidSlot] = newIdx;
                    if (pathNameSlot != null && !pathNameWinners.ContainsKey(pathNameSlot))
                        pathNameWinners[pathNameSlot] = newIdx;
                }
            }

            return result;
        }
    }

    internal static class MiniJson
    {
        public static string Num(long v) => v.ToString(CultureInfo.InvariantCulture);
        public static string Num(int v) => v.ToString(CultureInfo.InvariantCulture);
        public static string Num(uint v) => v.ToString(CultureInfo.InvariantCulture);
        public static string Num(ulong v) => v.ToString(CultureInfo.InvariantCulture);
        public static string Num(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v)) return "0";
            return v.ToString("0.##", CultureInfo.InvariantCulture);
        }

        public static string Esc(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder(s.Length + 8);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.AppendFormat(CultureInfo.InvariantCulture, "\\u{0:x4}", (int)c);
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        public static string CleanRichText(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            var sb = new StringBuilder(raw.Length);
            int i = 0;
            int n = raw.Length;
            while (i < n)
            {
                char c = raw[i];
                if (c == '\x01')
                {
                    int end = raw.IndexOf('\x02', i + 1);
                    if (end >= 0)
                    {
                        i = end + 1;
                        continue;
                    }
                    i++;
                    continue;
                }
                if (c == '\r')
                {
                    if (i + 1 < n && raw[i + 1] == '\n') i++;
                    sb.Append(' ');
                }
                else if (c == '\n')
                {
                    sb.Append(' ');
                }
                else if (c >= 0x20 || c == '\t')
                {
                    sb.Append(c);
                }
                i++;
            }
            return sb.ToString().Trim();
        }

        private static bool IsHexDigit(char c)
        {
            return (c >= '0' && c <= '9')
                || (c >= 'a' && c <= 'f')
                || (c >= 'A' && c <= 'F');
        }

        public static bool TryParseFlatObject(string json, out Dictionary<string, string> dict, out string err)
        {
            dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            err = null;
            if (string.IsNullOrWhiteSpace(json))
            {
                err = "Empty JSON object";
                return false;
            }

            int i = 0;
            int n = json.Length;
            SkipWs(json, ref i);
            if (i >= n || json[i] != '{')
            {
                err = "Expected '{' at start of JSON object";
                return false;
            }
            i++;

            bool expectKeyOrEnd = true;
            bool closed = false;
            while (i < n)
            {
                SkipWs(json, ref i);
                if (i >= n) break;
                if (json[i] == '}')
                {
                    i++;
                    closed = true;
                    break;
                }
                if (!expectKeyOrEnd)
                {
                    if (json[i] != ',')
                    {
                        err = "Expected ',' or '}' in JSON object";
                        return false;
                    }
                    i++;
                    SkipWs(json, ref i);
                    if (i >= n || json[i] == '}')
                    {
                        err = "Trailing comma in JSON object";
                        return false;
                    }
                }

                string key = ReadStringStrict(json, ref i, out bool keyOk, out string keyErr);
                if (!keyOk)
                {
                    err = keyErr ?? "Invalid JSON object key";
                    return false;
                }

                SkipWs(json, ref i);
                if (i >= n || json[i] != ':')
                {
                    err = "Expected ':' after JSON key";
                    return false;
                }
                i++;
                SkipWs(json, ref i);

                string val = ReadPrimitiveStrict(json, ref i, out bool valOk, out string valErr);
                if (!valOk)
                {
                    err = valErr ?? "Invalid JSON value";
                    return false;
                }

                dict[key] = val;
                expectKeyOrEnd = false;
            }

            if (!closed)
            {
                err = "Unbalanced '{' in JSON object";
                dict.Clear();
                return false;
            }

            SkipWs(json, ref i);
            if (i < n)
            {
                err = "Unexpected trailing content after JSON object";
                dict.Clear();
                return false;
            }

            return true;
        }

        public static Dictionary<string, string> ParseFlatObject(string json)
        {
            if (TryParseFlatObject(json, out var dict, out _))
                return dict;
            return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        public static bool TryParseEditsArray(string json, out List<Dictionary<string, string>> list, out string err)
        {
            list = new List<Dictionary<string, string>>();
            err = null;
            if (string.IsNullOrWhiteSpace(json))
            {
                err = "Empty JSON payload";
                return false;
            }

            int i = 0;
            int n = json.Length;
            SkipWs(json, ref i);
            if (i >= n)
            {
                err = "Empty JSON payload";
                return false;
            }

            int arrStart = -1;
            int arrEndAfter = -1;
            if (json[i] == '[')
            {
                int probe = i;
                string balanced = ReadBalancedContainerStrict(json, ref probe, out bool ok, out string cErr);
                if (!ok)
                {
                    err = cErr ?? "Unbalanced JSON array";
                    return false;
                }
                SkipWs(json, ref probe);
                if (probe < n)
                {
                    err = "Unexpected trailing content after JSON array";
                    return false;
                }
                arrStart = i;
                arrEndAfter = i + balanced.Length;
            }
            else if (json[i] == '{')
            {
                int probe = i;
                ReadBalancedContainerStrict(json, ref probe, out bool objBalanced, out string cErr);
                if (!objBalanced)
                {
                    err = cErr ?? "Unbalanced JSON object";
                    return false;
                }
                SkipWs(json, ref probe);
                if (probe < n)
                {
                    err = "Unexpected trailing content after JSON object";
                    return false;
                }

                i++;
                bool expectKeyOrEnd = true;
                while (i < n)
                {
                    SkipWs(json, ref i);
                    if (i >= n || json[i] == '}') break;
                    if (!expectKeyOrEnd)
                    {
                        if (json[i] != ',')
                        {
                            err = "Expected ',' in JSON object";
                            return false;
                        }
                        i++;
                        SkipWs(json, ref i);
                    }
                    string key = ReadStringStrict(json, ref i, out bool keyOk, out string keyErr);
                    if (!keyOk)
                    {
                        err = keyErr ?? "Invalid key in JSON object";
                        return false;
                    }
                    SkipWs(json, ref i);
                    if (i >= n || json[i] != ':')
                    {
                        err = "Expected ':' in JSON object";
                        return false;
                    }
                    i++;
                    SkipWs(json, ref i);
                    if (key.Equals("edits", StringComparison.OrdinalIgnoreCase))
                    {
                        if (i >= n || json[i] != '[')
                        {
                            err = "'edits' must be a JSON array";
                            return false;
                        }
                        int start = i;
                        string arrSlice = ReadBalancedContainerStrict(json, ref i, out bool arrOk, out string aErr);
                        if (!arrOk)
                        {
                            err = aErr ?? "Invalid 'edits' array";
                            return false;
                        }
                        arrStart = start;
                        arrEndAfter = start + arrSlice.Length;
                        break;
                    }
                    ReadPrimitiveStrict(json, ref i, out bool skipOk, out string skipErr);
                    if (!skipOk)
                    {
                        err = skipErr ?? "Invalid property value in JSON object";
                        return false;
                    }
                    expectKeyOrEnd = false;
                }
            }
            else
            {
                err = "Expected JSON array or object";
                return false;
            }

            if (arrStart < 0) return true;

            i = arrStart + 1;
            int limit = arrEndAfter - 1;
            bool expectItemOrEnd = true;
            while (i < limit)
            {
                SkipWs(json, ref i);
                if (i >= limit) break;
                if (!expectItemOrEnd)
                {
                    if (json[i] != ',')
                    {
                        err = "Expected ',' between edits array items";
                        list.Clear();
                        return false;
                    }
                    i++;
                    SkipWs(json, ref i);
                    if (i >= limit)
                    {
                        err = "Trailing comma in edits array";
                        list.Clear();
                        return false;
                    }
                }
                if (json[i] == '{')
                {
                    string objSlice = ReadBalancedContainerStrict(json, ref i, out bool sliceOk, out string sliceErr);
                    if (!sliceOk || !TryParseFlatObject(objSlice, out var parsedObj, out sliceErr))
                    {
                        err = sliceErr ?? "Malformed edit item in array";
                        list.Clear();
                        return false;
                    }
                    list.Add(parsedObj);
                }
                else
                {
                    ReadPrimitiveStrict(json, ref i, out bool primOk, out string primErr);
                    if (!primOk)
                    {
                        err = primErr ?? "Malformed item in edits array";
                        list.Clear();
                        return false;
                    }
                }
                expectItemOrEnd = false;
            }

            return true;
        }

        public static List<Dictionary<string, string>> ParseEditsArray(string json)
        {
            if (TryParseEditsArray(json, out var list, out _))
                return list;
            return new List<Dictionary<string, string>>();
        }

        private static void SkipWs(string s, ref int i)
        {
            while (i < s.Length && char.IsWhiteSpace(s[i])) i++;
        }

        private static string ReadStringStrict(string s, ref int i, out bool ok, out string err)
        {
            ok = false;
            err = null;
            SkipWs(s, ref i);
            if (i >= s.Length || s[i] != '"')
            {
                err = "Expected string literal";
                return null;
            }
            i++;
            var sb = new StringBuilder();
            while (i < s.Length)
            {
                char c = s[i++];
                if (c == '"')
                {
                    ok = true;
                    return sb.ToString();
                }
                if (c == '\\')
                {
                    if (i >= s.Length)
                    {
                        err = "Unterminated escape sequence in string";
                        return null;
                    }
                    char e = s[i++];
                    switch (e)
                    {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u':
                            if (i + 4 > s.Length
                                || !IsHexDigit(s[i])
                                || !IsHexDigit(s[i + 1])
                                || !IsHexDigit(s[i + 2])
                                || !IsHexDigit(s[i + 3]))
                            {
                                err = "Invalid \\uXXXX escape sequence";
                                return null;
                            }
                            if (!int.TryParse(s.Substring(i, 4), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out int cp))
                            {
                                err = "Invalid \\uXXXX hex code";
                                return null;
                            }
                            sb.Append((char)cp);
                            i += 4;
                            break;
                        default:
                            err = $"Invalid escape character '\\{e}'";
                            return null;
                    }
                }
                else
                {
                    sb.Append(c);
                }
            }
            err = "Unterminated string literal";
            return null;
        }

        private static string ReadBalancedContainerStrict(string s, ref int i, out bool ok, out string err)
        {
            ok = false;
            err = null;
            if (i >= s.Length || (s[i] != '{' && s[i] != '['))
            {
                err = "Expected '{' or '['";
                return null;
            }

            int start = i;
            var stack = new Stack<char>();
            bool inStr = false;
            while (i < s.Length)
            {
                char c = s[i++];
                if (inStr)
                {
                    if (c == '\\')
                    {
                        if (i >= s.Length)
                        {
                            err = "Unterminated escape inside container";
                            return null;
                        }
                        char esc = s[i++];
                        if (esc == 'u')
                        {
                            if (i + 4 > s.Length
                                || !IsHexDigit(s[i])
                                || !IsHexDigit(s[i + 1])
                                || !IsHexDigit(s[i + 2])
                                || !IsHexDigit(s[i + 3]))
                            {
                                err = "Invalid \\uXXXX escape inside container";
                                return null;
                            }
                            i += 4;
                        }
                    }
                    else if (c == '"')
                    {
                        inStr = false;
                    }
                }
                else
                {
                    if (c == '"')
                    {
                        inStr = true;
                    }
                    else if (c == '{')
                    {
                        stack.Push('}');
                    }
                    else if (c == '[')
                    {
                        stack.Push(']');
                    }
                    else if (c == '}' || c == ']')
                    {
                        if (stack.Count == 0 || stack.Pop() != c)
                        {
                            err = $"Mismatched '{c}' in JSON";
                            return null;
                        }
                        if (stack.Count == 0)
                        {
                            ok = true;
                            return s.Substring(start, i - start);
                        }
                    }
                }
            }

            err = inStr ? "Unterminated string inside JSON container" : "Unbalanced JSON container";
            return null;
        }

        private static string ReadPrimitiveStrict(string s, ref int i, out bool ok, out string err)
        {
            ok = false;
            err = null;
            SkipWs(s, ref i);
            if (i >= s.Length)
            {
                err = "Unexpected end of JSON value";
                return null;
            }
            if (s[i] == '"')
                return ReadStringStrict(s, ref i, out ok, out err);
            if (s[i] == '{' || s[i] == '[')
                return ReadBalancedContainerStrict(s, ref i, out ok, out err);

            int start = i;
            while (i < s.Length && s[i] != ',' && s[i] != '}' && s[i] != ']' && !char.IsWhiteSpace(s[i])) i++;
            string raw = s.Substring(start, i - start);
            if (raw.Length == 0)
            {
                err = "Missing JSON value";
                return null;
            }
            if (raw == "null")
            {
                ok = true;
                return null;
            }
            if (raw == "true" || raw == "false")
            {
                ok = true;
                return raw;
            }
            if ((raw[0] == '-' || (raw[0] >= '0' && raw[0] <= '9'))
                && double.TryParse(raw, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double numCheck)
                && !double.IsNaN(numCheck)
                && !double.IsInfinity(numCheck))
            {
                ok = true;
                return raw;
            }
            err = $"Invalid JSON token '{raw}'";
            return null;
        }
    }

    internal sealed partial class BridgeController
    {
        internal static readonly BridgeController Instance = new BridgeController();

        private const int MaxActionsPerFrame = 256;
        private const int SettleDebounceMs = 30;
        private const int EmptyCallbackSettleMs = 45;
        private const int SectionsSettleDebounceMs = 70;
        private const int EntityLoadWatchdogMs = 22000;
        private const int MaxActiveSessions = 8;
        private const int MaxEntityCacheSize = 2500;
        private const int MaxFieldMapSize = 20000;
        private const int MaxTableMapSize = 2000;
        private const int MaxRowMapSize = 10000;
        private const int MaxTableRows = 120;
        private const int MaxLeavesPerSection = 250;
        private const int MaxRequestBodyBytes = 4 * 1024 * 1024;
        private const int MaxFieldMetaOptions = 500;
        private const int NationScanCount = 256;
        private const int NationScanBatchSize = 64;

        private readonly ConcurrentQueue<Action> _mainQueue = new ConcurrentQueue<Action>();
        private readonly List<DelayedTask> _delayed = new List<DelayedTask>();
        private readonly object _delayedLock = new object();

        private HttpListener _http;
        private Thread _httpThread;
        private volatile bool _running = true;

        private BindingSubsystem _bindings;
        private GameInteropSubsystem _interop;
        private Il2CppSystem.Object _ownerToken;

        private readonly object _sessionLock = new object();
        private readonly LinkedList<EntitySession> _sessionLru = new LinkedList<EntitySession>();
        private readonly Dictionary<string, LinkedListNode<EntitySession>> _sessionByKey = new Dictionary<string, LinkedListNode<EntitySession>>(StringComparer.Ordinal);
        private readonly SessionEvictionTracker _evictionTracker = new SessionEvictionTracker(256);

        private BindingScope _pinned = new BindingScope();
        private readonly ConcurrentDictionary<string, InteropReference> _entityCache = new ConcurrentDictionary<string, InteropReference>();
        private readonly ConcurrentQueue<string> _entityCacheOrder = new ConcurrentQueue<string>();
        private readonly ConcurrentDictionary<string, FieldRecord> _fieldMap = new ConcurrentDictionary<string, FieldRecord>();
        private readonly ConcurrentDictionary<string, TableRecord> _tableMap = new ConcurrentDictionary<string, TableRecord>();
        private readonly ConcurrentDictionary<string, RowRecord> _rowMap = new ConcurrentDictionary<string, RowRecord>();
        private readonly ConcurrentDictionary<string, uint> _propIdCache = new ConcurrentDictionary<string, uint>(StringComparer.Ordinal);
        private readonly ConcurrentDictionary<int, InteropReference> _clubTeamsCache = new ConcurrentDictionary<int, InteropReference>();

        private readonly Queue<Action> _entityLoadQueue = new Queue<Action>();
        private bool _entityLoadBusy = false;

        private readonly Queue<Action> _searchQueue = new Queue<Action>();
        private bool _searchBusy = false;

        private readonly Queue<Action> _shortlistQueue = new Queue<Action>();
        private bool _shortlistBusy = false;

        private readonly Queue<Action> _writeQueue = new Queue<Action>();
        private bool _writeBusy = false;

        private int _tempCounter = 0;
        private long _entitySessionCounter = 0;
        private long _fieldCounter = 0;
        private long _tableCounter = 0;
        private long _rowCounter = 0;
        private int _saveGuid = 0;
        private int _saveGeneration = 0;
        private bool _wasInSave = false;

        private long _cachedClubUid = 0;
        private long _cachedManagerUid = 0;
        private long _cachedCaptainUid = 0;
        private InteropReference _cachedMgrRef = null;
        private InteropReference _cachedTeamRef = null;
        private InteropReference _cachedClubRef = null;
        private string _cachedGameDateIso = "";
        private static long _cachedGameDateTickMs = 0L;

        private static long GetGameDateTickMs()
        {
            long t = Environment.TickCount64;
            return t > 0L ? t : 1L;
        }

        private void SetCachedGameDateIso(string iso)
        {
            if (!string.IsNullOrEmpty(iso))
            {
                _cachedGameDateIso = iso;
                _cachedGameDateTickMs = GetGameDateTickMs();
            }
            else
            {
                _cachedGameDateIso = "";
                _cachedGameDateTickMs = 0L;
            }
        }

        private void ClearCachedGameDateIso()
        {
            _cachedGameDateIso = "";
            _cachedGameDateTickMs = 0L;
        }

        private string _nationsCacheJson = null;
        private int _nationsCacheSaveGuid = 0;
        private List<Action<string>> _nationsInFlight = null;
        private int _clubTeamsCacheSaveGuid = 0;
        private readonly HybridRamEngine _ramEngine = new HybridRamEngine();
        private readonly Dictionary<long, DelayedTask> _ramUiRefreshTimers = new Dictionary<long, DelayedTask>();
        private readonly ConcurrentDictionary<string, long> _cancelledReqIds = new ConcurrentDictionary<string, long>(StringComparer.Ordinal);
        private volatile bool _readOnlyMode;

        private const string ReadOnlyModeErrorJson =
            "{\"ok\":false,\"code\":\"read_only_mode\",\"error\":\"Chế độ Chỉ Đọc đang bật — mọi thao tác ghi đã bị khóa an toàn.\"}";
        private const string SaveChangedErrorJson =
            "{\"ok\":false,\"code\":\"save_changed\",\"error\":\"File save FM27 vừa thay đổi hoặc chưa nạp xong — đã hủy ghi an toàn (0 byte).\"}";

        private static bool IsMutatingEndpointPath(string path)
        {
            switch (path)
            {
                case "/api/field/set":
                case "/api/field/set-record":
                case "/api/field/optional":
                case "/api/fields/batch":
                case "/api/action":
                case "/api/event":
                case "/api/move":
                case "/api/swap":
                case "/api/table/row":
                    return true;
                default:
                    return false;
            }
        }

        private bool TryCheckWriteSaveGuid(string body, out string errJson)
        {
            errJson = null;
            if (WriteSafetyGuard.TryExtractExpectedSaveGuid(body, out int expectedGuid)
                && WriteSafetyGuard.IsSaveGuidMismatch(expectedGuid, _saveGuid))
            {
                errJson = SaveChangedErrorJson;
                return false;
            }
            return true;
        }

        private string BuildSafetyFragmentJson()
        {
            return $"{{\"readOnlyMode\":{(_readOnlyMode ? "true" : "false")},\"ramWritesDisabled\":{(_ramEngine.RamWritesDisabled ? "true" : "false")}}}";
        }

        private string BuildSafetyJson()
        {
            return $"{{\"ok\":true,\"readOnlyMode\":{(_readOnlyMode ? "true" : "false")},\"ramWritesDisabled\":{(_ramEngine.RamWritesDisabled ? "true" : "false")}}}";
        }

        private string HandlePostSafety(string body)
        {
            if (!string.IsNullOrWhiteSpace(body))
            {
                if (!MiniJson.TryParseFlatObject(body, out var dict, out string parseErr))
                    return $"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}";

                if (dict.TryGetValue("readOnlyMode", out string roRaw) && !string.IsNullOrWhiteSpace(roRaw))
                {
                    if (!MoveValidationHelper.TryParseOptionalBool(roRaw, "readOnlyMode", out bool? roVal, out string roErr))
                        return $"{{\"ok\":false,\"error\":{MiniJson.Esc(roErr)}}}";
                    if (roVal.HasValue)
                        _readOnlyMode = roVal.Value;
                }

                if (dict.TryGetValue("ramWritesDisabled", out string rwdRaw) && !string.IsNullOrWhiteSpace(rwdRaw))
                {
                    if (!MoveValidationHelper.TryParseOptionalBool(rwdRaw, "ramWritesDisabled", out bool? rwdVal, out string rwdErr))
                        return $"{{\"ok\":false,\"error\":{MiniJson.Esc(rwdErr)}}}";
                    if (rwdVal.HasValue)
                        _ramEngine.RamWritesDisabled = rwdVal.Value;
                }

                Plugin.WriteLog($"[Safety] Updated locks -> readOnlyMode={_readOnlyMode}, ramWritesDisabled={_ramEngine.RamWritesDisabled}");
            }

            return BuildSafetyJson();
        }

        public void OnStart()
        {
            Plugin.WriteLog($"BridgeController.OnStart() v{Plugin.BridgeVersion}");
            try
            {
                _ownerToken = new Il2CppSystem.Object();
                StartHttpServer();
                _ramEngine.WarmupInBackground();
            }
            catch (Exception ex) { Plugin.WriteLog("OnStart error: " + ex); }
        }

        private void ScheduleDebouncedRamUiRefresh(EntitySession session)
        {
            if (session == null || session.IsDisposed || session.EditorRef == null || _interop == null)
                return;
            long sid = session.SessionId;
            if (_ramUiRefreshTimers.TryGetValue(sid, out var prev) && prev != null)
            {
                prev.Cancelled = true;
            }
            _ramUiRefreshTimers[sid] = RunDelayed(140, () =>
            {
                _ramUiRefreshTimers.Remove(sid);
                if (session.IsDisposed || session.EditorRef == null || _interop == null) return;
                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, session.EditorRef, TypedValue.Create((uint)EditorMode.AllSections));
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("Debounced RAM UI refresh warning: " + ex.Message);
                }
            });
        }

        private void EnsureRamEngineReady()
        {
            if (!_ramEngine.IsReady)
                _ramEngine.InitializeSync();
        }

        private void HandleRamDiag(Action<string> onDone)
        {
            EntitySession latest = null;
            lock (_sessionLock)
            {
                if (_sessionLru.First != null)
                    latest = _sessionLru.First.Value;
            }
            onDone(_ramEngine.BuildDiagnosticsJson(latest));
        }

        // ==================== POST /api/ram/reset (v6.3.0 Circuit Breaker & Quarantine Reset) ====================
        private void HandleRamReset(Action<string> onDone)
        {
            _ramEngine.ResetCircuitAndQuarantine();
            EnsureRamEngineReady();
            HandleRamDiag(onDone);
        }

        // ==================== GET /api/logs (v6.3.0 Tail Bridge Log) ====================
        private static string BuildBridgeLogsJson(int tailRaw)
        {
            int tail = tailRaw <= 0 ? 60 : Math.Min(tailRaw, 200);
            string logPath = Plugin.LogFilePath ?? "";
            var lines = new List<string>();
            try
            {
                if (!string.IsNullOrEmpty(logPath) && File.Exists(logPath))
                {
                    using (var fs = new FileStream(logPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    using (var sr = new StreamReader(fs, Encoding.UTF8))
                    {
                        var ring = new Queue<string>(tail + 1);
                        string line;
                        while ((line = sr.ReadLine()) != null)
                        {
                            if (ring.Count >= tail) ring.Dequeue();
                            ring.Enqueue(line);
                        }
                        lines.AddRange(ring);
                    }
                }
            }
            catch (Exception ex)
            {
                return $"{{\"ok\":false,\"count\":0,\"logPath\":{MiniJson.Esc(logPath)},\"lines\":[],\"error\":{MiniJson.Esc(ex.Message)}}}";
            }

            var sb = new StringBuilder(256 + lines.Count * 96);
            sb.Append("{\"ok\":true,\"count\":");
            sb.Append(MiniJson.Num(lines.Count));
            sb.Append(",\"logPath\":");
            sb.Append(MiniJson.Esc(logPath));
            sb.Append(",\"lines\":[");
            for (int i = 0; i < lines.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(lines[i]));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        // ==================== POST /api/cancel (v6.3.0 Cooperative Request Cancellation) ====================
        private string RegisterCooperativeCancel(string reqId)
        {
            string id = (reqId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
                return "{\"ok\":false,\"error\":\"Missing 'id' parameter\"}";

            long now = Environment.TickCount64;
            _cancelledReqIds[id] = now;
            if (_cancelledReqIds.Count > 256)
            {
                foreach (var kv in _cancelledReqIds)
                {
                    if (now - kv.Value > 60000L)
                        _cancelledReqIds.TryRemove(kv.Key, out _);
                }
            }
            return $"{{\"ok\":true,\"cancelled\":true,\"id\":{MiniJson.Esc(id)}}}";
        }

        // ==================== POST /api/ram/batch (v6.2.0 Direct Multi-Person RAM Batch) ====================
        private void HandleRamBatch(string body, Action<string> onDone)
        {
            if (onDone == null) return;
            if (!HybridRamEngine.TryParseDirectBatchRequest(body, out var items, out string parseErr))
            {
                onDone($"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(parseErr ?? "Invalid batch request JSON")},\"applied\":0,\"skipped\":0,\"fallbackNeeded\":0,\"total\":0,\"elapsedMs\":0,\"writtenUids\":[],\"results\":[]}}");
                return;
            }

            bool hasMutatingItem = false;
            if (items != null)
            {
                for (int i = 0; i < items.Count; i++)
                {
                    var it = items[i];
                    string m = string.IsNullOrWhiteSpace(it?.Mode) ? "set" : it.Mode.Trim().ToLowerInvariant();
                    if (m != "read")
                    {
                        hasMutatingItem = true;
                        break;
                    }
                }
            }

            if (hasMutatingItem)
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
                if (hasMutatingItem)
                {
                    if (_readOnlyMode)
                    {
                        releaseWrite();
                        onDone(ReadOnlyModeErrorJson);
                        return;
                    }
                    if (!TryCheckWriteSaveGuid(body, out string queuedSaveErr))
                    {
                        releaseWrite();
                        onDone(queuedSaveErr);
                        return;
                    }
                }

                string json;
                try
                {
                    var summary = _ramEngine.ExecuteDirectBatch(items);
                    if (summary.WrittenUids != null && summary.WrittenUids.Count > 0)
                    {
                        var updatesByUid = new Dictionary<long, Dictionary<string, (string val, string disp)>>();
                        if (summary.Results != null)
                        {
                            for (int i = 0; i < summary.Results.Count; i++)
                            {
                                var r = summary.Results[i];
                                if (r == null || !r.Ok || !r.Written || r.Uid <= 0 || string.IsNullOrEmpty(r.SpecKey))
                                    continue;
                                if (!updatesByUid.TryGetValue(r.Uid, out var specMap))
                                {
                                    specMap = new Dictionary<string, (string val, string disp)>(StringComparer.Ordinal);
                                    updatesByUid[r.Uid] = specMap;
                                }
                                specMap[r.SpecKey] = (r.Value ?? "", r.DisplayValue ?? r.Value ?? "");
                            }
                        }

                        var sessionsToRefresh = new List<EntitySession>();
                        lock (_sessionLock)
                        {
                            for (var node = _sessionLru.First; node != null; node = node.Next)
                            {
                                var s = node.Value;
                                if (s != null && !s.IsDisposed && s.Category == EntityCategory.Person && s.Uid > 0 && summary.WrittenUids.Contains(s.Uid))
                                    sessionsToRefresh.Add(s);
                            }
                        }

                        for (int si = 0; si < sessionsToRefresh.Count; si++)
                        {
                            var s = sessionsToRefresh[si];
                            if (s.IsDisposed) continue;
                            if (updatesByUid.TryGetValue(s.Uid, out var specMap)
                                && s.SnapshotFields != null
                                && s.DbIndex >= 0
                                && _ramEngine.TryResolvePerson(s.DbIndex, s.Uid, out var resolvedPerson, out _))
                            {
                                for (int fi = 0; fi < s.SnapshotFields.Count; fi++)
                                {
                                    var f = s.SnapshotFields[fi];
                                    if (f == null || f.IsTableCell || f.Kind != "number") continue;
                                    var spec = RamFieldRegistry.Resolve(f.SectionGroup, f.PathLabel, f.Name, resolvedPerson.RamClass);
                                    if (spec != null && specMap.TryGetValue(spec.CanonicalKey, out var upd))
                                    {
                                        f.Value = upd.val;
                                        f.DisplayValue = upd.disp;
                                    }
                                }
                            }
                            s.NeedsWriteRefresh = true;
                            ScheduleDebouncedRamUiRefresh(s);
                        }
                    }

                    json = HybridRamEngine.SerializeDirectBatchJson(summary);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleRamBatch error: " + ex.Message);
                    json = $"{{\"ok\":false,\"engine\":\"ram\",\"error\":{MiniJson.Esc(ex.Message)},\"applied\":0,\"skipped\":0,\"fallbackNeeded\":0,\"total\":0,\"elapsedMs\":0,\"writtenUids\":[],\"results\":[]}}";
                }
                finally
                {
                    releaseWrite();
                }
                onDone(json);
            });
        }

        public void OnDestroy()
        {
            _running = false;
            try { _http?.Stop(); } catch { }
            try { _http?.Close(); } catch { }
            DisposeAllSessions();
            try { _pinned.Dispose(_bindings); } catch { }
            _entityCache.Clear();
            _clubTeamsCache.Clear();
            _fieldMap.Clear();
            _tableMap.Clear();
            _rowMap.Clear();
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            ClearCachedGameDateIso();
            _nationsCacheJson = null;
            _nationsCacheSaveGuid = 0;
            _ramUiRefreshTimers.Clear();
            lock (_delayedLock) { _delayed.Clear(); }
        }

        public void OnUpdate()
        {
            long now = System.DateTime.UtcNow.Ticks;
            List<DelayedTask> dueTasks = null;
            lock (_delayedLock)
            {
                if (_delayed.Count > 0)
                {
                    for (int i = _delayed.Count - 1; i >= 0; i--)
                    {
                        var item = _delayed[i];
                        if (item.Cancelled)
                        {
                            _delayed.RemoveAt(i);
                        }
                        else if (item.DueTicks <= now)
                        {
                            if (dueTasks == null) dueTasks = new List<DelayedTask>();
                            dueTasks.Add(item);
                            _delayed.RemoveAt(i);
                        }
                    }
                }
            }

            if (dueTasks != null)
            {
                for (int i = dueTasks.Count - 1; i >= 0; i--)
                {
                    var task = dueTasks[i];
                    _mainQueue.Enqueue(() =>
                    {
                        if (!task.Cancelled)
                            task.Callback();
                    });
                }
            }

            int n = 0;
            while (n < MaxActionsPerFrame && _mainQueue.TryDequeue(out var act))
            {
                n++;
                try { act(); }
                catch (Exception ex) { Plugin.WriteLog("MainQueue error: " + ex); }
            }
        }

        private DelayedTask RunDelayed(int ms, Action act)
        {
            long due = System.DateTime.UtcNow.Ticks + Math.Max(0, ms) * TimeSpan.TicksPerMillisecond;
            var task = new DelayedTask { DueTicks = due, Callback = act, Cancelled = false };
            lock (_delayedLock)
            {
                _delayed.Add(task);
            }
            return task;
        }

        private bool EnsureSubsystems(out string error)
        {
            error = null;
            if (_bindings != null && _interop != null) return true;
            try
            {
                var list = GameSubsystems.s_subsystems;
                if (list == null) { error = "GameSubsystems.s_subsystems is null"; return false; }
                for (int i = 0; i < list.Count; i++)
                {
                    var obj = list[i]?.TryCast<Il2CppSystem.Object>();
                    if (obj == null) continue;
                    if (_bindings == null) _bindings = obj.TryCast<BindingSubsystem>();
                    if (_interop == null) _interop = obj.TryCast<GameInteropSubsystem>();
                }
                if (_bindings == null) { error = "BindingSubsystem not ready"; return false; }
                if (_interop == null) { error = "GameInteropSubsystem not ready"; return false; }
                return true;
            }
            catch (Exception ex) { error = ex.Message; return false; }
        }

        private uint GetCachedPropertyId(string propName)
        {
            if (string.IsNullOrEmpty(propName)) return 0;
            if (_propIdCache.TryGetValue(propName, out uint cached) && cached != 0)
                return cached;

            try
            {
                var set = SI.Bindable.Reference.Core.PropertyIdentifierSet.Instance;
                if (set != null)
                {
                    var span = Il2CppSystem.MemoryExtensions.AsSpan(propName);
                    if (set.HasID(span))
                    {
                        uint id = set.GetID(span).ID;
                        if (id != 0)
                        {
                            _propIdCache[propName] = id;
                            return id;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"GetCachedPropertyId('{propName}') error: {ex.Message}");
            }
            return 0;
        }

        private void RegisterSession(EntitySession session)
        {
            List<EntitySession> toDispose = null;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var existingNode))
                {
                    _sessionLru.Remove(existingNode);
                    _sessionByKey.Remove(session.CanonicalId);
                    toDispose = new List<EntitySession> { existingNode.Value };
                }

                var newNode = _sessionLru.AddFirst(session);
                _sessionByKey[session.CanonicalId] = newNode;

                while (_sessionLru.Count > MaxActiveSessions)
                {
                    var oldest = _sessionLru.Last;
                    if (oldest == null) break;
                    _sessionLru.RemoveLast();
                    _sessionByKey.Remove(oldest.Value.CanonicalId);
                    if (toDispose == null) toDispose = new List<EntitySession>();
                    toDispose.Add(oldest.Value);
                }
            }

            if (toDispose != null)
            {
                for (int i = 0; i < toDispose.Count; i++)
                {
                    _evictionTracker.RecordEvicted(toDispose[i].SessionId);
                    toDispose[i].Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
                }
            }
        }

        private void TouchSession(EntitySession session)
        {
            if (session == null || session.IsDisposed) return;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var node) && ReferenceEquals(node.Value, session))
                {
                    if (!ReferenceEquals(_sessionLru.First, node))
                    {
                        _sessionLru.Remove(node);
                        _sessionLru.AddFirst(node);
                    }
                }
            }
        }

        private void RemoveAndDisposeSession(EntitySession session)
        {
            if (session == null) return;
            lock (_sessionLock)
            {
                if (_sessionByKey.TryGetValue(session.CanonicalId, out var node) && ReferenceEquals(node.Value, session))
                {
                    _sessionLru.Remove(node);
                    _sessionByKey.Remove(session.CanonicalId);
                }
            }
            _evictionTracker.RecordEvicted(session.SessionId);
            session.Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
        }

        private void DisposeAllSessions()
        {
            List<EntitySession> all;
            lock (_sessionLock)
            {
                all = new List<EntitySession>(_sessionLru);
                _sessionLru.Clear();
                _sessionByKey.Clear();
            }
            for (int i = 0; i < all.Count; i++)
            {
                _evictionTracker.RecordEvicted(all[i].SessionId);
                all[i].Dispose(_bindings, _fieldMap, _tableMap, _rowMap);
            }
        }

        private bool IsEvictedFieldId(string fieldId)
        {
            return SessionEvictionTracker.TryParseFieldSessionId(fieldId, out long sid)
                && _evictionTracker.IsEvicted(sid);
        }

        private bool IsEvictedTableOrRowId(string id)
        {
            return SessionEvictionTracker.TryParseAnySessionId(id, out long sid)
                && _evictionTracker.IsEvicted(sid);
        }

        private void ResetSaveState()
        {
            Interlocked.Increment(ref _saveGeneration);
            DisposeAllSessions();
            var prevPinned = _pinned;
            _pinned = new BindingScope();
            try { prevPinned?.Dispose(_bindings); } catch { }
            _entityCache.Clear();
            while (_entityCacheOrder.TryDequeue(out _)) { }
            _clubTeamsCache.Clear();
            _clubTeamsCacheSaveGuid = 0;
            _nationsCacheJson = null;
            _nationsCacheSaveGuid = 0;
            _fieldMap.Clear();
            _tableMap.Clear();
            _rowMap.Clear();
            _cachedClubUid = 0;
            _cachedManagerUid = 0;
            _cachedCaptainUid = 0;
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            ClearCachedGameDateIso();
            // NEVER reset _fieldCounter, _tableCounter, _rowCounter or _entitySessionCounter so stale IDs never collide!
        }

        private void CaptureSaveGuid(InteropReference iref)
        {
            if (iref == null) return;
            try
            {
                if (iref.TryGetValue(1198877028u, out int g) && g != 0)
                {
                    if (_saveGuid != 0 && _saveGuid != g)
                    {
                        Plugin.WriteLog($"Save GUID changed ({_saveGuid} -> {g}); disposing all active sessions and clearing caches.");
                        ResetSaveState();
                    }
                    _saveGuid = g;
                }
            }
            catch { }
        }

        private void CacheEntity(string key, InteropReference iref)
        {
            if (string.IsNullOrEmpty(key) || iref == null) return;
            bool added = _entityCache.TryAdd(key, iref);
            if (!added)
            {
                _entityCache[key] = iref;
                return;
            }

            _entityCacheOrder.Enqueue(key);
            while (_entityCache.Count > MaxEntityCacheSize && _entityCacheOrder.TryDequeue(out var oldest))
            {
                if (oldest == "club" || oldest == "manager" || oldest == "captain") continue;
                _entityCache.TryRemove(oldest, out _);
            }
        }

        private static string SafePersistentId(InteropReference iref)
        {
            if (iref == null) return "";
            try { return iref.GetPersistentIdentity() ?? ""; }
            catch { return ""; }
        }

        internal static bool TryExtractDbIndex(InteropReference r, out int tableType, out int dbIdx)
        {
            tableType = 0;
            dbIdx = -1;
            if (r == null) return false;
            try
            {
                if (r.TryGetValue(1685218662u, out int dref))
                {
                    if (dref != 0)
                    {
                        tableType = (int)(((uint)dref >> 24) & 0xFFu);
                        dbIdx = dref & 0x00FFFFFF;
                        bool validTt = tableType > 0 || r.TryCast<AwardReference>() != null;
                        return validTt && dbIdx >= 0 && dbIdx <= RefKeyHelper.MaxDbIndex;
                    }
                    if (r.TryCast<AwardReference>() != null)
                    {
                        tableType = (int)DatabaseTableType.Award;
                        dbIdx = 0;
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static int ExtractCategoryDbIndex(InteropReference iref, EntityCategory cat)
        {
            if (!TryExtractDbIndex(iref, out int tableType, out int dbIdx)) return -1;
            switch (cat)
            {
                case EntityCategory.Person: return tableType == (int)DatabaseTableType.Person ? dbIdx : -1;
                case EntityCategory.Club: return tableType == (int)DatabaseTableType.Club ? dbIdx : -1;
                case EntityCategory.Competition: return tableType == (int)DatabaseTableType.Comp ? dbIdx : -1;
                case EntityCategory.Nation: return tableType == (int)DatabaseTableType.Nation ? dbIdx : -1;
                case EntityCategory.NationalTeam: return tableType == (int)DatabaseTableType.NationalTeamContainer ? dbIdx : -1;
                default: return -1;
            }
        }

        private static bool IsTeamReference(InteropReference iref)
        {
            if (iref == null) return false;
            try
            {
                string typeName = iref.GetIl2CppType()?.Name ?? "";
                if (typeName.Equals("TeamReference", StringComparison.OrdinalIgnoreCase)) return true;
                if (iref.TryCast<TeamReference>() != null) return true;
            }
            catch { }
            return false;
        }

        private static EntityCategory DetectEntityCategory(InteropReference iref)
        {
            if (iref == null) return EntityCategory.Other;
            string typeName = "";
            try { typeName = iref.GetIl2CppType()?.Name ?? ""; } catch { }

            // Classify NationalTeamContainerReference BEFORE checking "Nation"!
            if (typeName.Equals("NationalTeamContainerReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.NationalTeam;
            if (typeName.Equals("ClubReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Club;
            if (typeName.Equals("CompReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Competition;
            if (typeName.Equals("NationReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Nation;
            if (typeName.Equals("PersonReference", StringComparison.OrdinalIgnoreCase)) return EntityCategory.Person;

            if (typeName.IndexOf("NationalTeamContainer", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("NationalTeam", StringComparison.OrdinalIgnoreCase) >= 0)
                return EntityCategory.NationalTeam;
            if (typeName.IndexOf("Comp", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Competition;
            if (typeName.IndexOf("Nation", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Nation;
            if (typeName.IndexOf("Club", StringComparison.OrdinalIgnoreCase) >= 0) return EntityCategory.Club;
            if (typeName.IndexOf("Person", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Player", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Manager", StringComparison.OrdinalIgnoreCase) >= 0
                || typeName.IndexOf("Staff", StringComparison.OrdinalIgnoreCase) >= 0)
                return EntityCategory.Person;

            if (TryExtractDbIndex(iref, out int tableType, out _))
            {
                if (tableType == (int)DatabaseTableType.Person) return EntityCategory.Person;
                if (tableType == (int)DatabaseTableType.Club) return EntityCategory.Club;
                if (tableType == (int)DatabaseTableType.NationalTeamContainer) return EntityCategory.NationalTeam;
                if (tableType == (int)DatabaseTableType.Nation) return EntityCategory.Nation;
                if (tableType == (int)DatabaseTableType.Comp) return EntityCategory.Competition;
            }

            return EntityCategory.Other;
        }

        private static EntityCategory ParseScanCategory(string kind)
        {
            switch ((kind ?? "person").Trim().ToLowerInvariant())
            {
                case "club":
                case "clubs":
                    return EntityCategory.Club;
                case "competition":
                case "competitions":
                case "comp":
                case "league":
                case "leagues":
                    return EntityCategory.Competition;
                case "national_team":
                case "nationalteam":
                case "national_teams":
                case "ntc":
                    return EntityCategory.NationalTeam;
                case "nation":
                case "nations":
                case "country":
                case "countries":
                    return EntityCategory.Nation;
                default:
                    return EntityCategory.Person;
            }
        }

        private static bool IsPlayerAbilities(long pca, long ppa) => pca > 0 || ppa != 0;

        private static string NormalizeBoolStr(string s)
        {
            if (string.IsNullOrEmpty(s)) return "false";
            string t = s.Trim();
            return (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") ? "true" : "false";
        }

        private static bool TvToBool(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.DataType != null && tv.DataType.Name == "Boolean" && tv.TryGet<bool>(out bool bv))
                    return bv;
            }
            catch { }
            return NormalizeBoolStr(TvToStr(tv)) == "true";
        }

        private static bool TryTranslateSiCoreDateTime(SI.Core.DateTime siDt, out string cleanDate)
        {
            cleanDate = null;
            if (siDt == null || !siDt.IsValid) return false;
            try
            {
                if (!SI.Translation.TranslationManager.IsAvailable) return false;
                var tokens = new[] { GameDateFormatHelper.PreferredDateFormatToken, GameDateFormatHelper.FallbackDateFormatToken };
                for (int i = 0; i < tokens.Length; i++)
                {
                    var tr = SI.Translation.TranslationManager.Format(tokens[i]);
                    if (tr == null) continue;
                    if (tr.m_variables == null)
                        tr.m_variables = new Il2CppSystem.Collections.Generic.List<SI.Translation.Translation.VariableData>();
                    tr.m_variables.Add(new SI.Translation.Translation.VariableData(
                        (SI.Translation.Translation.TranslationIndex)1u,
                        siDt.Data1,
                        0L,
                        siDt.Type,
                        SI.Translation.EmbeddedDataFlags.DontAddEmbeddedData));
                    string rendered = tr;
                    if (GameDateFormatHelper.TryNormalizeDateString(rendered, out string clean))
                    {
                        cleanDate = clean;
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static bool TryReadGameDate(TypedValue tv, out string isoDate)
        {
            isoDate = null;
            if (tv == null || tv.IsNull) return false;

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; }
            catch { return false; }

            if (dtName == "GameDate")
            {
                try
                {
                    if (tv.TryGet<FM.GamePlugin.GameDate>(out var gd))
                    {
                        var dt = FM.GamePlugin.GameDate.ToDateTime(gd);
                        if (dt.Year >= 1 && dt.Year <= 9999 && dt.Month >= 1 && dt.Month <= 12 && dt.Day >= 1 && dt.Day <= 31)
                        {
                            isoDate = DateWriteHelper.FormatIsoDate(dt.Year, dt.Month, dt.Day);
                            return true;
                        }
                    }
                }
                catch { }
                return false;
            }

            if (dtName == "DateTime")
            {
                // [HIGH-4] Isolate TryGet<Il2CppSystem.DateTime> in its own try/catch so cast failures never skip SI.Core.DateTime!
                try
                {
                    if (tv.TryGet<Il2CppSystem.DateTime>(out var idt))
                    {
                        if (idt.Year >= DateWriteHelper.MinYear && idt.Year <= DateWriteHelper.MaxYear
                            && idt.Month >= 1 && idt.Month <= 12
                            && idt.Day >= 1 && idt.Day <= 31)
                        {
                            isoDate = DateWriteHelper.FormatIsoDate(idt.Year, idt.Month, idt.Day);
                            return true;
                        }
                    }
                }
                catch { }

                try
                {
                    var siDt = tv.Get()?.TryCast<SI.Core.DateTime>();
                    if (siDt != null && siDt.IsValid)
                    {
                        if (TryTranslateSiCoreDateTime(siDt, out string trDate)
                            && GameDateFormatHelper.TryParseToIsoDate(trDate, out isoDate))
                        {
                            return true;
                        }

                        string raw = siDt.ToString();
                        if (!GameDateFormatHelper.IsRawRecordDump(raw)
                            && GameDateFormatHelper.TryParseToIsoDate(raw, out isoDate))
                        {
                            return true;
                        }
                    }
                }
                catch { }
            }

            return false;
        }

        private static bool TryReadColor32(TypedValue tv, out string hexColor)
        {
            hexColor = null;
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.DataType != null && tv.DataType.Name == "Color32" && tv.TryGet<UnityEngine.Color32>(out var c))
                {
                    hexColor = ColorWriteHelper.FormatHexColor(c.r, c.g, c.b);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static string FormatDateOrStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            if (TryReadGameDate(tv, out string iso)) return iso;
            try
            {
                var siDt = tv.Get()?.TryCast<SI.Core.DateTime>();
                if (siDt != null && siDt.IsValid && TryTranslateSiCoreDateTime(siDt, out string translated))
                    return translated;
            }
            catch { }
            string raw = TvToStr(tv);
            if (GameDateFormatHelper.IsRawRecordDump(raw)) return "";
            return raw;
        }

        private static string FormatFieldValue(string kind, TypedValue tv, string fallback)
        {
            if (tv == null || tv.IsNull)
            {
                return kind == "boolean" ? NormalizeBoolStr(fallback) : (fallback ?? "");
            }
            if (kind == "date" && TryReadGameDate(tv, out string iso))
                return iso;
            if (kind == "color" && TryReadColor32(tv, out string hex))
                return hex;
            string raw = TvToStr(tv);
            if (kind == "boolean" || (tv.DataType != null && tv.DataType.Name == "Boolean"))
                return NormalizeBoolStr(raw);
            return raw;
        }

        // Locale-invariant TypedValue -> string (C-3: reads DynamicNumber natively before AsString)
        private static string TvToStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate).ToString(CultureInfo.InvariantCulture);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate).ToString(CultureInfo.InvariantCulture);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            if (double.IsNaN(dv) || double.IsInfinity(dv)) return "0";
                            return dv.ToString("R", CultureInfo.InvariantCulture);
                        default:
                            return "";
                    }
                }
            }
            catch { }

            try
            {
                if (TryReadGameDate(tv, out string iso)) return iso;
                if (TryReadColor32(tv, out string hex)) return hex;
            }
            catch { }

            try { return DynamicValueHelper.SanitizeText(tv.AsString()); }
            catch { return ""; }
        }

        private static long? TvToLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            ulong ul = dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                            return ul <= (ulong)long.MaxValue ? (long)ul : long.MaxValue;
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            if (!double.IsNaN(dv) && !double.IsInfinity(dv)
                                && dv >= -9223372036854775808.0 && dv < 9223372036854775808.0)
                                return (long)Math.Round(dv);
                            return null;
                        default:
                            return null;
                    }
                }
            }
            catch { }

            try
            {
                string s = tv.AsString();
                if (string.IsNullOrWhiteSpace(s)) return null;
                s = MiniJson.CleanRichText(s);
                if (long.TryParse(s, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long v)) return v;
                if (double.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double dv)
                    && !double.IsNaN(dv) && !double.IsInfinity(dv)
                    && dv >= -9223372036854775808.0 && dv < 9223372036854775808.0)
                    return (long)Math.Round(dv);
            }
            catch { }
            return null;
        }

        private long? TvToLongOrDyn(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    if (pvId != 0 && dynRef.TryGetValue(pvId, out var innerPv) && innerPv != null && !innerPv.IsNull)
                        return TvToLong(innerPv);
                }
            }
            catch { }
            return null;
        }

        private string TvToStrOrDyn(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keysToTry = new[] { "DisplayValue", "PropertyValue", "TransferValueRangeString", "TransferValueRangeSimpleTitle", "InjuryDescription" };
                    for (int i = 0; i < keysToTry.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keysToTry[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                            if (!string.IsNullOrEmpty(s)) return s;
                        }
                    }
                    // Never fall through to tv.AsString() on DynamicReference (would leak "SI.Bindable.DynamicReference")
                    return "";
                }
            }
            catch { }
            return DynamicValueHelper.SanitizeText(TvToStr(tv));
        }

        private string TvToTransferValueRange(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keysToTry = new[]
                    {
                        "TransferValueRangeString",
                        "TransferValueRangeSimpleTitle",
                        "DisplayValue",
                        "PropertyValue",
                        "TransferValueRangeMaxValue"
                    };
                    for (int i = 0; i < keysToTry.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keysToTry[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                            if (!string.IsNullOrEmpty(s)) return s;
                        }
                    }
                    return "";
                }
            }
            catch { }
            return DynamicValueHelper.SanitizeText(TvToStr(tv));
        }

        private long TvToMoneyLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return 0;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value > 0 ? direct.Value : 0;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "SortValue", "PropertyValue", "Value", "DisplayValue" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue) return lv.Value > 0 ? lv.Value : 0;
                            long parsed = ClubAuditHelper.ParseMoneyValue(TvToStr(inner));
                            if (parsed > 0) return parsed;
                        }
                    }
                    return 0;
                }
            }
            catch { }
            return ClubAuditHelper.ParseMoneyValue(TvToStr(tv));
        }

        private long TvToTransferValueMax(TypedValue tv, string fallbackRangeText)
        {
            if (tv != null && !tv.IsNull)
            {
                try
                {
                    var dynRef = tv.Get()?.TryCast<DynamicReference>();
                    if (dynRef != null)
                    {
                        uint maxId = GetCachedPropertyId("TransferValueRangeMaxValue");
                        if (maxId != 0 && dynRef.TryGetValue(maxId, out var maxTv) && maxTv != null && !maxTv.IsNull)
                        {
                            long parsedMax = TvToMoneyLong(maxTv);
                            if (parsedMax > 0) return parsedMax;
                        }
                    }
                }
                catch { }
            }
            return ClubAuditHelper.ParseTransferValueMax(fallbackRangeText);
        }

        private string ExtractSyncInjuryText(TypedValue injTv, out InteropReference asyncInjuryRef)
        {
            asyncInjuryRef = null;
            if (injTv == null || injTv.IsNull) return "";
            try
            {
                var injDyn = injTv.Get()?.TryCast<DynamicReference>();
                if (injDyn != null)
                {
                    uint injDescId = GetCachedPropertyId("InjuryDescription");
                    string text = "";
                    if (injDescId != 0 && injDyn.TryGetValue(injDescId, out var descTv) && descTv != null && !descTv.IsNull)
                        text = TvToStrOrDyn(descTv);
                    if (string.IsNullOrEmpty(text))
                        text = TvToStrOrDyn(injTv);
                    return text;
                }
                asyncInjuryRef = injTv.Get()?.TryCast<InteropReference>();
            }
            catch { }
            return "";
        }

        private long? TvToAttrInt(TypedValue tv)
        {
            return DynamicValueHelper.SanitizeAttrNullable(TvToAttrIntRaw(tv));
        }

        private long? TvToAttrIntRaw(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    if (pvId != 0 && dynRef.TryGetValue(pvId, out var pvTv) && pvTv != null && !pvTv.IsNull)
                    {
                        var directPv = TvToLong(pvTv);
                        if (directPv.HasValue) return directPv.Value;
                        var parsedPv = DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(pvTv));
                        if (parsedPv.HasValue) return parsedPv.Value;
                    }

                    long? minVal = null;
                    long? maxVal = null;
                    uint minId = GetCachedPropertyId("AttributeMinValue");
                    if (minId != 0 && dynRef.TryGetValue(minId, out var minTv) && minTv != null && !minTv.IsNull)
                        minVal = TvToLong(minTv) ?? DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(minTv));

                    uint maxId = GetCachedPropertyId("AttributeMaxValue");
                    if (maxId != 0 && dynRef.TryGetValue(maxId, out var maxTv) && maxTv != null && !maxTv.IsNull)
                        maxVal = TvToLong(maxTv) ?? DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(maxTv));

                    var combined = DynamicValueHelper.CombineAttrBounds(minVal, maxVal);
                    if (combined.HasValue) return combined.Value;

                    uint dvId = GetCachedPropertyId("DisplayValue");
                    if (dvId != 0 && dynRef.TryGetValue(dvId, out var dvTv) && dvTv != null && !dvTv.IsNull)
                    {
                        var parsedDv = DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(dvTv));
                        if (parsedDv.HasValue) return parsedDv.Value;
                    }

                    return null;
                }
            }
            catch { }

            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value;
            return DynamicValueHelper.ParseAttributeRangeOrNumber(TvToStr(tv));
        }

        private static int TvToDbTableType(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return KitTableExclusionHelper.DbTableTypeCount;
            var num = TvToLong(tv);
            if (num.HasValue && num.Value >= 0 && num.Value <= 255) return (int)num.Value;
            try
            {
                if (tv.TryGet<DatabaseTableType>(out var dbt))
                    return (int)dbt;
            }
            catch { }
            string s = TvToStr(tv);
            if (!string.IsNullOrEmpty(s))
            {
                if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv) && iv >= 0 && iv <= 255)
                    return iv;
                if (Enum.TryParse<DatabaseTableType>(s, true, out var parsed))
                    return (int)parsed;
            }
            return KitTableExclusionHelper.DbTableTypeCount;
        }

        private static int? TvToEditorMode(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var num = TvToLong(tv);
            if (num.HasValue && num.Value >= 0 && num.Value <= 255) return (int)num.Value;
            try
            {
                if (tv.TryGet<EditorMode>(out var em))
                    return (int)em;
            }
            catch { }
            string s = TvToStr(tv);
            if (!string.IsNullOrEmpty(s))
            {
                if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int iv))
                    return iv;
                if (Enum.TryParse<EditorMode>(s, true, out var parsed))
                    return (int)parsed;
            }
            return null;
        }

        private static double? TvToDouble(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.SignedWhole:
                            return dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            double dv = dn.GetDouble();
                            return (!double.IsNaN(dv) && !double.IsInfinity(dv)) ? dv : (double?)null;
                        default:
                            return null;
                    }
                }
            }
            catch { }

            string s = TvToStr(tv);
            return ParseFlexibleDouble(s);
        }

        internal static double? ParseFlexibleDouble(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            string s = MiniJson.CleanRichText(raw).Trim();
            if (s.Length == 0 || s == "-" || s == "--" || s.Equals("N/A", StringComparison.OrdinalIgnoreCase))
                return null;
            if (s.EndsWith("%", StringComparison.Ordinal))
                s = s.Substring(0, s.Length - 1).Trim();
            if (s.EndsWith("km", StringComparison.OrdinalIgnoreCase))
                s = s.Substring(0, s.Length - 2).Trim();
            // Remove thousand-separator commas (e.g. "1,240" or "1,240.5") when comma is followed by 3 digits
            if (s.IndexOf(',') >= 0)
            {
                if (s.IndexOf('.') >= 0)
                    s = s.Replace(",", "");
                else
                {
                    int commaIdx = s.LastIndexOf(',');
                    int afterLen = s.Length - commaIdx - 1;
                    if (afterLen == 3) s = s.Replace(",", "");
                    else if (afterLen == 1 || afterLen == 2) s = s.Replace(',', '.');
                    else s = s.Replace(",", "");
                }
            }
            if (double.TryParse(s, NumberStyles.Float | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out double d)
                && !double.IsNaN(d) && !double.IsInfinity(d))
            {
                return d;
            }
            return null;
        }

        private long? TvToStatLong(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToLong(tv);
            if (direct.HasValue) return direct.Value;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "Count", "SortValue", "PropertyValue", "DisplayValue" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue) return lv.Value;
                            var dv = ParseFlexibleDouble(TvToStr(inner));
                            if (dv.HasValue) return (long)Math.Round(dv.Value);
                        }
                    }
                    return null;
                }
            }
            catch { }
            var fallbackD = ParseFlexibleDouble(TvToStr(tv));
            return fallbackD.HasValue ? (long)Math.Round(fallbackD.Value) : (long?)null;
        }

        private double? TvToStatDouble(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return null;
            var direct = TvToDouble(tv);
            if (direct.HasValue) return direct.Value;
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var keys = new[] { "PropertyValue", "SortValue", "DisplayValue", "Count" };
                    for (int i = 0; i < keys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(keys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var dv = TvToDouble(inner);
                            if (dv.HasValue) return dv.Value;
                        }
                    }
                    return null;
                }
            }
            catch { }
            return ParseFlexibleDouble(TvToStr(tv));
        }

        private TypedValue ReadDynamicProp(DynamicReference dynRef, string propName, uint fallbackPropId = 0)
        {
            if (dynRef == null) return null;
            try
            {
                uint pid = GetCachedPropertyId(propName);
                if (pid == 0) pid = fallbackPropId;
                if (pid != 0 && dynRef.TryGetValue(pid, out var val) && val != null && !val.IsNull)
                    return val;
            }
            catch { }
            return null;
        }

        private void ReadDynamicOrInteropProps(
            TypedValue containerTv,
            List<string> propNames,
            int waitMs,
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
                    string p = propNames[i];
                    var v = ReadDynamicProp(dynRef, p);
                    if (v != null && !v.IsNull) dict[p] = v;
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

            BindObjProps(obj, propNames, waitMs, false, (vals, _) => onDone(vals));
        }

        private static bool IsSettledValue(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return false;
            try
            {
                if (tv.TryCast<NumericTypedValue>() != null) return true;
            }
            catch { }

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; } catch { }
            if (dtName == "Boolean" || dtName == "GameDate" || dtName == "Color32" || dtName == "DateTime") return true;
            if (dtName == "String")
            {
                try { return !string.IsNullOrEmpty(tv.AsString()); }
                catch { return false; }
            }

            try
            {
                var list = tv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                if (list != null) return list.Count > 0;
            }
            catch { }

            return true;
        }

        private bool IsLikelyLeafPlaceholder(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return true;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    if (dn.Kind == DynamicNumber.NumberKind.FloatingPoint)
                        return LeafSettleHelper.IsPlaceholderDouble(dn.GetDouble());
                    var l = TvToLong(tv);
                    return !l.HasValue || LeafSettleHelper.IsPlaceholderNumber(l.Value);
                }
            }
            catch { }

            string dtName = "";
            try { dtName = tv.DataType != null ? (tv.DataType.Name ?? "") : ""; } catch { }

            if (dtName == "Boolean")
                return LeafSettleHelper.IsPlaceholderBool(TvToBool(tv));

            if (dtName == "String")
                return LeafSettleHelper.IsPlaceholderString(TvToStr(tv));

            if (dtName == "GameDate" || dtName == "DateTime")
            {
                if (TryReadGameDate(tv, out string iso))
                    return LeafSettleHelper.IsPlaceholderDateIso(iso);
                return true;
            }

            if (dtName == "Color32")
            {
                if (TryReadColor32(tv, out string hex))
                    return string.Equals(hex, "#000000", StringComparison.OrdinalIgnoreCase);
                return true;
            }

            if (dtName == "DynamicReference")
            {
                try
                {
                    var dynRef = tv.Get()?.TryCast<DynamicReference>();
                    if (dynRef == null) return true;
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    uint dvId = GetCachedPropertyId("DisplayValue");
                    TypedValue pvTv = null;
                    TypedValue dvTv = null;
                    bool hasPv = pvId != 0 && dynRef.TryGetValue(pvId, out pvTv) && pvTv != null && !pvTv.IsNull;
                    bool hasDv = dvId != 0 && dynRef.TryGetValue(dvId, out dvTv) && dvTv != null && !dvTv.IsNull;
                    if (!hasPv && !hasDv) return true;
                    if (hasPv && !IsLikelyLeafPlaceholder(pvTv)) return false;
                    if (hasDv && !IsLikelyLeafPlaceholder(dvTv)) return false;
                    return true;
                }
                catch { return true; }
            }

            return false;
        }

        private void BindPathAsync(
            string fullPath,
            int waitMs,
            bool pin,
            Action<Bindings.Key, TypedValue> onDone,
            BindingScope scope = null,
            int settleDebounceMs = SettleDebounceMs)
        {
            if (string.IsNullOrEmpty(fullPath) || !EnsureSubsystems(out _))
            {
                onDone(default, null);
                return;
            }

            BindingScope targetScope = pin ? (scope ?? _pinned) : null;
            if (pin && targetScope.IsDisposed)
            {
                onDone(default, null);
                return;
            }

            TypedValue latest = null;
            int finished = 0;
            bool bound = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Bindings.Key key = default;
            Bindings.ValueChangedCallback cb = null;
            Action<Bindings.Key, TypedValue> doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                if (bound && !IsSettledValue(latest))
                {
                    try
                    {
                        var polled = _bindings.Get(ref key);
                        if (polled != null && !polled.IsNull && (latest == null || latest.IsNull || IsSettledValue(polled)))
                            latest = polled;
                    }
                    catch { }
                }
                if (bound && !pin)
                {
                    try { var k2 = key; _bindings.Unbind(ref k2, cb); } catch { }
                }
                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                var resultVal = latest;
                latest = null;
                if (!pin) cb = null;
                cbToInvoke?.Invoke(key, resultVal);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, waitMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                if (v != null && !v.IsNull)
                {
                    latest = v;
                    scheduleSettle(IsSettledValue(v) ? settleDebounceMs : Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                }
                else
                {
                    scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                }
            });

            try
            {
                var span = Il2CppSystem.MemoryExtensions.AsSpan(fullPath);
                key = _bindings.Bind(ref span, _ownerToken, cb);
                bound = true;
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindPathAsync.Bind('{fullPath}') error: {ex.Message}");
                finish();
                return;
            }

            if (pin && !targetScope.AddHandle(key, cb))
            {
                try { var k2 = key; _bindings.Unbind(ref k2, cb); } catch { }
                bound = false;
                finish();
                return;
            }

            try
            {
                var imm = _bindings.Get(ref key);
                if (imm != null && !imm.IsNull)
                {
                    latest = imm;
                    if (IsSettledValue(imm))
                        scheduleSettle(settleDebounceMs);
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindPathAsync.Get('{fullPath}') error: {ex.Message}");
            }

            maxTimer = RunDelayed(waitMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        private void BindObjProps(
            Il2CppSystem.Object obj,
            List<string> props,
            int waitMs,
            bool pin,
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>> onDone,
            BindingScope scope = null,
            int settleDebounceMs = SettleDebounceMs)
        {
            if (obj == null || props == null || props.Count == 0 || !EnsureSubsystems(out _))
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            BindingScope targetScope = pin ? (scope ?? _pinned) : null;
            if (pin && targetScope.IsDisposed)
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            var distinctProps = new List<string>(props.Count);
            var propSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in props)
            {
                if (!string.IsNullOrEmpty(p) && propSet.Add(p))
                    distinctProps.Add(p);
            }
            if (distinctProps.Count == 0)
            {
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            int expectedCount = distinctProps.Count;
            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(obj), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindObjProps.Set('{rootName}') error: {ex.Message}");
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            if (pin && !targetScope.AddRoot(rootKey))
            {
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
                onDone(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>());
                return;
            }

            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(expectedCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            var keys = new Dictionary<string, Bindings.Key>(expectedCount);
            var cbs = new List<(Bindings.Key k, Bindings.ValueChangedCallback cb)>(expectedCount);

            int finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>> doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                Dictionary<string, TypedValue> snapshot;
                Dictionary<string, Bindings.Key> keySnapshot;
                lock (sync)
                {
                    foreach (var p in distinctProps)
                    {
                        if (!settled.Contains(p) && keys.TryGetValue(p, out var k))
                        {
                            try
                            {
                                var v = _bindings.Get(ref k);
                                if (v != null && !v.IsNull && (!vals.ContainsKey(p) || IsSettledValue(v)))
                                    vals[p] = v;
                            }
                            catch { }
                        }
                    }
                    snapshot = new Dictionary<string, TypedValue>(vals);
                    keySnapshot = new Dictionary<string, Bindings.Key>(keys);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                    keys.Clear();
                }

                if (!pin)
                {
                    for (int i = 0; i < cbs.Count; i++)
                    {
                        try { var k2 = cbs[i].k; _bindings.Unbind(ref k2, cbs[i].cb); } catch { }
                    }
                    try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
                }
                cbs.Clear();

                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                cbToInvoke?.Invoke(snapshot, keySnapshot);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, waitMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            bool scopeAborted = false;
            foreach (var prop in distinctProps)
            {
                string p = prop;
                Bindings.ValueChangedCallback cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref finished) != 0) return;
                    bool allStrict = false;
                    bool allDelivered = false;
                    lock (sync)
                    {
                        if (Volatile.Read(ref finished) != 0) return;
                        delivered.Add(p);
                        if (v != null && !v.IsNull)
                        {
                            vals[p] = v;
                            if (IsSettledValue(v)) settled.Add(p);
                            else settled.Remove(p);
                        }
                        if (setupDone)
                        {
                            allStrict = (settled.Count + failedCount >= expectedCount);
                            if (!allStrict)
                            {
                                int resolvedCount = settled.Count;
                                foreach (var dp in delivered)
                                {
                                    if (!settled.Contains(dp)) resolvedCount++;
                                }
                                allDelivered = (resolvedCount + failedCount >= expectedCount);
                            }
                        }
                    }
                    if (allStrict) scheduleSettle(settleDebounceMs);
                    else if (allDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                });

                Bindings.Key ck;
                try
                {
                    var rel = Il2CppSystem.MemoryExtensions.AsSpan(p);
                    ck = _bindings.Bind(ref rootKey, ref rel, _ownerToken, cb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjProps.Bind('{p}') error: {ex.Message}");
                    lock (sync) { failedCount++; }
                    continue;
                }

                if (pin && !targetScope.AddHandle(ck, cb))
                {
                    try { var k2 = ck; _bindings.Unbind(ref k2, cb); } catch { }
                    scopeAborted = true;
                    break;
                }

                lock (sync)
                {
                    keys[p] = ck;
                    cbs.Add((ck, cb));
                }

                try
                {
                    var imm = _bindings.Get(ref ck);
                    if (imm != null && !imm.IsNull)
                    {
                        lock (sync)
                        {
                            vals[p] = imm;
                            if (IsSettledValue(imm)) settled.Add(p);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjProps.Get('{p}') error: {ex.Message}");
                }
            }

            if (scopeAborted)
            {
                finish();
                return;
            }

            bool readyStrict;
            bool readyDelivered = false;
            bool allFailed;
            lock (sync)
            {
                setupDone = true;
                allFailed = failedCount >= expectedCount;
                readyStrict = settled.Count + failedCount >= expectedCount;
                if (!readyStrict && !allFailed)
                {
                    int resolvedCount = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) resolvedCount++;
                    }
                    readyDelivered = (resolvedCount + failedCount >= expectedCount);
                }
            }

            if (allFailed)
            {
                finish();
                return;
            }

            if (readyStrict) scheduleSettle(settleDebounceMs);
            else if (readyDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));

            maxTimer = RunDelayed(waitMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        // [CRITICAL-3] Mount sibling contexts ([human, team, club, ...]) on a container root so Bindings::FindContext succeeds!
        private void BindObjPropsWithContext(
            Il2CppSystem.Object obj,
            List<string> props,
            int maxMs,
            bool pin,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Action<Dictionary<string, TypedValue>, BindingScope> onDone,
            BindingScope existingScope = null)
        {
            BindObjPropsWithContextCore(
                obj,
                props,
                maxMs,
                pin,
                humanCtx,
                teamCtx,
                clubCtx,
                null,
                existingScope,
                SettleDebounceMs,
                (vals, _, scopeUsed) => onDone?.Invoke(vals, scopeUsed));
        }

        private void BindObjPropsWithContextCore(
            Il2CppSystem.Object obj,
            List<string> props,
            int maxMs,
            bool pin,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Dictionary<string, TypedValue> extraContexts,
            BindingScope existingScope,
            int settleDebounceMs,
            Action<Dictionary<string, TypedValue>, Dictionary<string, Bindings.Key>, BindingScope> onDone)
        {
            if (obj == null || props == null || props.Count == 0 || !EnsureSubsystems(out _))
            {
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), existingScope);
                return;
            }

            BindingScope targetScope = pin ? (existingScope ?? new BindingScope()) : null;
            if (pin && targetScope.IsDisposed)
            {
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            var distinctProps = new List<string>(props.Count);
            var propSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var p in props)
            {
                if (!string.IsNullOrEmpty(p) && propSet.Add(p))
                    distinctProps.Add(p);
            }
            if (distinctProps.Count == 0)
            {
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            int expectedCount = distinctProps.Count;
            string rootName = $"fm27s_ctx_{Interlocked.Increment(ref _tempCounter)}";
            var createdNodes = new List<Bindings.Key>(6);
            Bindings.Key rootKey;
            Bindings.Key targetKey;

            Action removeCreatedNodes = () =>
            {
                for (int i = createdNodes.Count - 1; i >= 0; i--)
                {
                    try { var nk = createdNodes[i]; _bindings.Remove(ref nk); } catch { }
                }
                createdNodes.Clear();
            };

            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                createdNodes.Add(rootKey);

                if (humanCtx != null)
                {
                    var hSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref hSpan, TypedValue.Create(humanCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (teamCtx != null)
                {
                    var tSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref tSpan, TypedValue.Create(teamCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (clubCtx != null)
                {
                    var cSpan = Il2CppSystem.MemoryExtensions.AsSpan("club");
                    createdNodes.Add(_bindings.Set(ref rootKey, ref cSpan, TypedValue.Create(clubCtx), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                }
                if (extraContexts != null)
                {
                    foreach (var kv in extraContexts)
                    {
                        if (string.IsNullOrEmpty(kv.Key) || kv.Value == null) continue;
                        var eSpan = Il2CppSystem.MemoryExtensions.AsSpan(kv.Key);
                        createdNodes.Add(_bindings.Set(ref rootKey, ref eSpan, kv.Value, Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                }

                var targetSpan = Il2CppSystem.MemoryExtensions.AsSpan("target");
                targetKey = _bindings.Set(ref rootKey, ref targetSpan, TypedValue.Create(obj), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                createdNodes.Add(targetKey);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindObjPropsWithContext.Setup('{rootName}') error: {ex.Message}");
                removeCreatedNodes();
                onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                return;
            }

            if (pin)
            {
                for (int i = 0; i < createdNodes.Count; i++)
                {
                    if (!targetScope.AddRoot(createdNodes[i]))
                    {
                        removeCreatedNodes();
                        onDone?.Invoke(new Dictionary<string, TypedValue>(), new Dictionary<string, Bindings.Key>(), targetScope);
                        return;
                    }
                }
            }

            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(expectedCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            var keys = new Dictionary<string, Bindings.Key>(expectedCount);
            var cbs = new List<(Bindings.Key k, Bindings.ValueChangedCallback cb)>(expectedCount);

            int finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            var doneCb = onDone;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                Dictionary<string, TypedValue> snapshot;
                Dictionary<string, Bindings.Key> keySnapshot;
                lock (sync)
                {
                    foreach (var p in distinctProps)
                    {
                        if (!settled.Contains(p) && keys.TryGetValue(p, out var k))
                        {
                            try
                            {
                                var v = _bindings.Get(ref k);
                                if (v != null && !v.IsNull && (!vals.ContainsKey(p) || IsSettledValue(v)))
                                    vals[p] = v;
                            }
                            catch { }
                        }
                    }
                    snapshot = new Dictionary<string, TypedValue>(vals);
                    keySnapshot = new Dictionary<string, Bindings.Key>(keys);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                    keys.Clear();
                }

                if (!pin)
                {
                    for (int i = 0; i < cbs.Count; i++)
                    {
                        try { var k2 = cbs[i].k; _bindings.Unbind(ref k2, cbs[i].cb); } catch { }
                    }
                    removeCreatedNodes();
                }
                cbs.Clear();

                var cbToInvoke = Interlocked.Exchange(ref doneCb, null);
                cbToInvoke?.Invoke(snapshot, keySnapshot, targetScope);
            };

            Action<int> scheduleSettle = debounceMs =>
            {
                if (Volatile.Read(ref finished) != 0) return;
                int debounce = Math.Min(Math.Max(0, debounceMs), Math.Max(0, maxMs));
                var next = RunDelayed(debounce, finish);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref finished) != 0) next.Cancelled = true;
            };

            bool scopeAborted = false;
            foreach (var prop in distinctProps)
            {
                string p = prop;
                Bindings.ValueChangedCallback cb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref finished) != 0) return;
                    bool allStrict = false;
                    bool allDelivered = false;
                    lock (sync)
                    {
                        if (Volatile.Read(ref finished) != 0) return;
                        delivered.Add(p);
                        if (v != null && !v.IsNull)
                        {
                            vals[p] = v;
                            if (IsSettledValue(v)) settled.Add(p);
                            else settled.Remove(p);
                        }
                        if (setupDone)
                        {
                            allStrict = (settled.Count + failedCount >= expectedCount);
                            if (!allStrict)
                            {
                                int resolvedCount = settled.Count;
                                foreach (var dp in delivered)
                                {
                                    if (!settled.Contains(dp)) resolvedCount++;
                                }
                                allDelivered = (resolvedCount + failedCount >= expectedCount);
                            }
                        }
                    }
                    if (allStrict) scheduleSettle(settleDebounceMs);
                    else if (allDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));
                });

                Bindings.Key ck;
                try
                {
                    var rel = Il2CppSystem.MemoryExtensions.AsSpan(p);
                    ck = _bindings.Bind(ref targetKey, ref rel, _ownerToken, cb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjPropsWithContext.Bind('{p}') error: {ex.Message}");
                    lock (sync) { failedCount++; }
                    continue;
                }

                if (pin && !targetScope.AddHandle(ck, cb))
                {
                    try { var k2 = ck; _bindings.Unbind(ref k2, cb); } catch { }
                    scopeAborted = true;
                    break;
                }

                lock (sync)
                {
                    keys[p] = ck;
                    cbs.Add((ck, cb));
                }

                try
                {
                    var imm = _bindings.Get(ref ck);
                    if (imm != null && !imm.IsNull)
                    {
                        lock (sync)
                        {
                            vals[p] = imm;
                            if (IsSettledValue(imm)) settled.Add(p);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"BindObjPropsWithContext.Get('{p}') error: {ex.Message}");
                }
            }

            if (scopeAborted)
            {
                finish();
                return;
            }

            bool readyStrict;
            bool readyDelivered = false;
            bool allFailed;
            lock (sync)
            {
                setupDone = true;
                allFailed = failedCount >= expectedCount;
                readyStrict = settled.Count + failedCount >= expectedCount;
                if (!readyStrict && !allFailed)
                {
                    int resolvedCount = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) resolvedCount++;
                    }
                    readyDelivered = (resolvedCount + failedCount >= expectedCount);
                }
            }

            if (allFailed)
            {
                finish();
                return;
            }

            if (readyStrict) scheduleSettle(settleDebounceMs);
            else if (readyDelivered) scheduleSettle(Math.Max(settleDebounceMs, EmptyCallbackSettleMs));

            maxTimer = RunDelayed(maxMs, finish);
            if (Volatile.Read(ref finished) != 0) maxTimer.Cancelled = true;
        }

        private void EnsureContextRefsThen(Action onReady)
        {
            if (_cachedMgrRef != null && _cachedTeamRef != null && _cachedClubRef != null)
            {
                onReady();
                return;
            }

            var toFetch = new List<(string slot, string path)>(3);
            if (_cachedMgrRef == null) toFetch.Add(("mgr", "game.GameCurrentManager"));
            if (_cachedTeamRef == null) toFetch.Add(("team", "game.GameCurrentManager.Team"));
            if (_cachedClubRef == null) toFetch.Add(("club", "game.GameCurrentManager.ManagedClubTeam.Club"));

            int rem = toFetch.Count;
            if (rem == 0)
            {
                onReady();
                return;
            }

            for (int i = 0; i < toFetch.Count; i++)
            {
                var item = toFetch[i];
                BindPathAsync(item.path, 400, false, (_, tv) =>
                {
                    try
                    {
                        var iref = tv?.Get()?.TryCast<InteropReference>();
                        if (iref != null)
                        {
                            CaptureSaveGuid(iref);
                            if (item.slot == "mgr") { _cachedMgrRef = iref; CacheEntity("manager", iref); }
                            else if (item.slot == "team") { _cachedTeamRef = iref; }
                            else if (item.slot == "club") { _cachedClubRef = iref; CacheEntity("club", iref); }
                        }
                    }
                    catch { }
                    finally
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                            onReady();
                    }
                });
            }
        }

        // ==================== /api/status ====================
        private void HandleStatus(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"safety\":{BuildSafetyFragmentJson()},\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            var paths = new Dictionary<string, string>
            {
                ["gameRef"] = "game",
                ["club"] = "game.GameCurrentManager.ManagedClubTeam.Club",
                ["clubName"] = "game.GameCurrentManager.ManagedClubTeam.Club.Name",
                ["clubUid"] = "game.GameCurrentManager.ManagedClubTeam.Club.UniqueId",
                ["clubRep"] = "game.GameCurrentManager.ManagedClubTeam.Club.Reputation",
                ["clubBalance"] = "game.GameCurrentManager.ManagedClubTeam.Club.OverallBalance",
                ["clubTransfer"] = "game.GameCurrentManager.ManagedClubTeam.Club.TransferBudget",
                ["clubWage"] = "game.GameCurrentManager.ManagedClubTeam.Club.WageBudget",
                ["clubRemWage"] = "game.GameCurrentManager.ManagedClubTeam.Club.RemainingWageBudgetWithText",
                ["mgr"] = "game.GameCurrentManager",
                ["mgrName"] = "game.GameCurrentManager.Name",
                ["mgrUid"] = "game.GameCurrentManager.UniqueId",
                ["mgrCa"] = "game.GameCurrentManager.NonPlayerCurrentAbility",
                ["mgrPa"] = "game.GameCurrentManager.NonPlayerPotentialAbility",
                ["team"] = "game.GameCurrentManager.Team",
                ["cap"] = "game.GameCurrentManager.Team.Captain",
                ["capUid"] = "game.GameCurrentManager.Team.Captain.UniqueId",
                ["capName"] = "game.GameCurrentManager.Team.Captain.Name",
                ["igeAvail"] = "game.InGameEditorAvailable",
                ["igeUsed"] = "game.GameInGameEditorUsed",
                ["lastSave"] = "game.LastSaveDate",
                ["gameStart"] = "game.GameStartDate",
                ["gameDate"] = "game.CurrentGameDate",
                ["viewed"] = "IGE.IGEObject"
            };

            var res = new ConcurrentDictionary<string, TypedValue>();
            int rem = paths.Count;
            foreach (var kv in paths)
            {
                string k = kv.Key;
                BindPathAsync(kv.Value, 450, false, (_, tv) =>
                {
                    try
                    {
                        if (tv != null && !tv.IsNull) res[k] = tv;
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleStatus prop '{k}' error: {ex.Message}");
                    }
                    finally
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                        {
                            try
                            {
                                FinalizeStatusWithContexts(res, onDone);
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleStatus finalize error: " + ex);
                                onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        }
                    }
                });
            }
        }

        private void FinalizeStatusWithContexts(ConcurrentDictionary<string, TypedValue> res, Action<string> onDone)
        {
            var clubRef = res.TryGetValue("club", out var ctv) ? ctv?.Get()?.TryCast<InteropReference>() : null;
            var mgrRef = res.TryGetValue("mgr", out var mtv) ? mtv?.Get()?.TryCast<InteropReference>() : null;
            var teamRef = res.TryGetValue("team", out var ttv) ? ttv?.Get()?.TryCast<InteropReference>() : null;
            var gameRef = res.TryGetValue("gameRef", out var gtv) ? gtv?.Get()?.TryCast<InteropReference>() : null;
            if (gameRef == null)
            {
                try { gameRef = GameReference.Instance; } catch { }
            }

            long clubUid = TvToLong(res.GetValueOrDefault("clubUid")) ?? 0;
            long mgrUid = TvToLong(res.GetValueOrDefault("mgrUid")) ?? 0;
            bool clubUidPresent = clubRef != null && (clubUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("clubUid"))));
            bool mgrUidPresent = mgrRef != null && (mgrUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("mgrUid"))));
            bool inSave = clubUidPresent || mgrUidPresent;

            if (!inSave)
            {
                EmitStatusJson(res, 0, "", onDone);
                return;
            }

            bool needPlayers = teamRef != null && mgrRef != null;
            bool needGameDateStr = gameRef != null;
            int pending = (needPlayers ? 1 : 0) + (needGameDateStr ? 1 : 0);
            if (pending == 0)
            {
                EmitStatusJson(res, 0, "", onDone);
                return;
            }

            int squadCount = 0;
            string formattedGameDate = "";
            Action subDone = () =>
            {
                if (Interlocked.Decrement(ref pending) == 0)
                {
                    try { EmitStatusJson(res, squadCount, formattedGameDate, onDone); }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleStatus emit error: " + ex);
                        onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                }
            };

            if (needPlayers)
            {
                // [CRITICAL-3] TeamReference.Players requires [human] sibling context!
                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 450, false, mgrRef, teamRef, clubRef, (pVals, _) =>
                {
                    try
                    {
                        var pl = pVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (pl != null) squadCount = pl.Count;
                    }
                    catch { }
                    finally { subDone(); }
                });
            }

            if (needGameDateStr)
            {
                // [HIGH-4] Bind game.CurrentGameDateString with sibling format context (verified FM27 token)
                var fmtCtx = new Dictionary<string, TypedValue>
                {
                    ["format"] = TypedValue.Create(GameDateFormatHelper.PreferredDateFormatToken)
                };
                BindObjPropsWithContextCore(
                    gameRef,
                    new List<string> { "CurrentGameDateString" },
                    400,
                    false,
                    mgrRef,
                    teamRef,
                    clubRef,
                    fmtCtx,
                    null,
                    SettleDebounceMs,
                    (dVals, _, __) =>
                    {
                        try
                        {
                            string rawDate = TvToStr(dVals.GetValueOrDefault("CurrentGameDateString"));
                            if (GameDateFormatHelper.TryNormalizeDateString(rawDate, out string clean))
                                formattedGameDate = clean;
                        }
                        catch { }
                        finally { subDone(); }
                    });
            }
        }

        private void EmitStatusJson(ConcurrentDictionary<string, TypedValue> res, int squadCount, string formattedGameDate, Action<string> onDone)
        {
            var clubRef = res.TryGetValue("club", out var ctv) ? ctv?.Get()?.TryCast<InteropReference>() : null;
            var mgrRef = res.TryGetValue("mgr", out var mtv) ? mtv?.Get()?.TryCast<InteropReference>() : null;
            var teamRef = res.TryGetValue("team", out var ttv) ? ttv?.Get()?.TryCast<InteropReference>() : null;
            var capRef = res.TryGetValue("cap", out var captv) ? captv?.Get()?.TryCast<InteropReference>() : null;
            var viewedRef = res.TryGetValue("viewed", out var vtv) ? vtv?.Get()?.TryCast<InteropReference>() : null;

            long clubUid = TvToLong(res.GetValueOrDefault("clubUid")) ?? 0;
            long mgrUid = TvToLong(res.GetValueOrDefault("mgrUid")) ?? 0;
            long capUid = TvToLong(res.GetValueOrDefault("capUid")) ?? 0;

            bool clubUidPresent = clubRef != null && (clubUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("clubUid"))));
            bool mgrUidPresent = mgrRef != null && (mgrUid > 0 || !string.IsNullOrEmpty(TvToStr(res.GetValueOrDefault("mgrUid"))));
            bool inSave = clubUidPresent || mgrUidPresent;

            // [H-3] Reset save state & saveGuid when returning to main menu so reloading the SAME save resets cleanly
            if (_wasInSave && !inSave)
            {
                Plugin.WriteLog("Detected exit from active save (main menu); resetting save state and saveGuid.");
                ResetSaveState();
                _saveGuid = 0;
                _wasInSave = false;
            }
            else if (inSave)
            {
                _wasInSave = true;
                CaptureSaveGuid(clubRef ?? mgrRef ?? viewedRef);
                if (_saveGuid == 0 && mgrRef != null) CaptureSaveGuid(mgrRef);
                if (_saveGuid == 0 && viewedRef != null) CaptureSaveGuid(viewedRef);

                if (clubRef != null)
                {
                    _cachedClubRef = clubRef;
                    CacheEntity("club", clubRef);
                    if (clubUid > 0)
                    {
                        _cachedClubUid = clubUid;
                        CacheEntity($"c_{MiniJson.Num(clubUid)}", clubRef);
                        int cDbIdx = ExtractCategoryDbIndex(clubRef, EntityCategory.Club);
                        if (cDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, cDbIdx), clubRef);
                    }
                }
                if (mgrRef != null)
                {
                    _cachedMgrRef = mgrRef;
                    CacheEntity("manager", mgrRef);
                    if (mgrUid > 0)
                    {
                        _cachedManagerUid = mgrUid;
                        CacheEntity($"p_{MiniJson.Num(mgrUid)}", mgrRef);
                        int mDbIdx = ExtractCategoryDbIndex(mgrRef, EntityCategory.Person);
                        if (mDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, mgrUid, mDbIdx), mgrRef);
                    }
                }
                if (teamRef != null)
                {
                    _cachedTeamRef = teamRef;
                }
                if (capRef != null)
                {
                    CacheEntity("captain", capRef);
                    if (capUid > 0)
                    {
                        _cachedCaptainUid = capUid;
                        CacheEntity($"p_{MiniJson.Num(capUid)}", capRef);
                        int capDbIdx = ExtractCategoryDbIndex(capRef, EntityCategory.Person);
                        if (capDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, capUid, capDbIdx), capRef);
                    }
                }
            }

            string finalGameDate = !string.IsNullOrEmpty(formattedGameDate)
                ? formattedGameDate
                : FormatDateOrStr(res.GetValueOrDefault("gameDate"));
            if (GameDateFormatHelper.IsRawRecordDump(finalGameDate))
                finalGameDate = "";
            if (!string.IsNullOrEmpty(finalGameDate) && GameDateFormatHelper.TryParseToIsoDate(finalGameDate, out string gdIso))
                SetCachedGameDateIso(gdIso);

            string viewedType = "";
            if (viewedRef != null)
            {
                try { viewedType = viewedRef.GetIl2CppType()?.Name ?? ""; } catch { }
            }
            string viewedId = SafePersistentId(viewedRef);

            var sb = new StringBuilder();
            sb.Append("{");
            sb.Append("\"connected\":true,");
            sb.Append($"\"ready\":{(inSave ? "true" : "false")},");
            sb.Append($"\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},");
            sb.Append($"\"saveGuid\":{MiniJson.Num(_saveGuid)},");
            sb.Append($"\"igeAvailable\":{(TvToBool(res.GetValueOrDefault("igeAvail")) ? "true" : "false")},");
            sb.Append($"\"igeUsed\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("igeUsed")))},");
            sb.Append($"\"lastSaveDate\":{MiniJson.Esc(FormatDateOrStr(res.GetValueOrDefault("lastSave")))},");
            sb.Append($"\"gameStartDate\":{MiniJson.Esc(FormatDateOrStr(res.GetValueOrDefault("gameStart")))},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(finalGameDate)},");
            sb.Append($"\"squadCount\":{MiniJson.Num(squadCount)},");
            if (inSave && !_ramEngine.IsReady)
            {
                _ramEngine.WarmupInBackground();
            }

            sb.Append("\"capabilities\":[");
            for (int ci = 0; ci < Plugin.BridgeCapabilities.Length; ci++)
            {
                if (ci > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(Plugin.BridgeCapabilities[ci]));
            }
            sb.Append("],");
            sb.Append($"\"ramTurbo\":{_ramEngine.BuildStatusFragmentJson()},");
            sb.Append($"\"safety\":{BuildSafetyFragmentJson()},");
            sb.Append("\"club\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("clubName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(clubUid)},");
            sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubRep")) ?? 0)},");
            sb.Append($"\"balance\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubBalance")) ?? 0)},");
            sb.Append($"\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubTransfer")) ?? 0)},");
            sb.Append($"\"wageBudget\":{MiniJson.Num(TvToLongOrDyn(res.GetValueOrDefault("clubWage")) ?? 0)},");
            sb.Append($"\"remainingWageText\":{MiniJson.Esc(TvToStrOrDyn(res.GetValueOrDefault("clubRemWage")))}");
            sb.Append("},");
            sb.Append("\"manager\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("mgrName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(mgrUid)},");
            sb.Append($"\"ca\":{MiniJson.Num(TvToLong(res.GetValueOrDefault("mgrCa")) ?? 0)},");
            sb.Append($"\"pa\":{MiniJson.Num(TvToLong(res.GetValueOrDefault("mgrPa")) ?? 0)}");
            sb.Append("},");
            sb.Append("\"captain\":{");
            sb.Append($"\"name\":{MiniJson.Esc(TvToStr(res.GetValueOrDefault("capName")))},");
            sb.Append($"\"uid\":{MiniJson.Num(capUid)}");
            sb.Append("},");
            sb.Append("\"viewed\":{");
            sb.Append($"\"type\":{MiniJson.Esc(viewedType)},");
            sb.Append($"\"id\":{MiniJson.Esc(viewedId)}");
            sb.Append("}}");
            onDone(sb.ToString());
        }

        // ==================== /api/teams ====================
        private void HandleTeams(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }
                    CaptureSaveGuid(clubRef);

                    bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                    if (isManagedClub) _cachedClubRef = clubRef;

                    var clubProps = new List<string> { "Name", "UniqueId", "Teams", "PlayersOutOnLoan", "AllYouthCandidates" };
                    // [CRITICAL-3] AllYouthCandidates requires [team, human] sibling contexts!
                    BindObjPropsWithContext(clubRef, clubProps, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                    {
                        try
                        {
                            string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                            long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;

                            int loanedOutCount = 0;
                            var loanList = cVals.GetValueOrDefault("PlayersOutOnLoan")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (loanList != null) loanedOutCount = loanList.Count;

                            int youthCount = 0;
                            var youthList = cVals.GetValueOrDefault("AllYouthCandidates")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (youthList != null) youthCount = youthList.Count;

                            var teamList = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (isManagedClub)
                            {
                                _clubTeamsCache.Clear();
                                _clubTeamsCacheSaveGuid = _saveGuid;
                            }

                            if (teamList == null || teamList.Count == 0)
                            {
                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"clubUid\":{MiniJson.Num(clubUid)},\"teams\":[],\"loanedOutCount\":{MiniJson.Num(loanedOutCount)},\"youthCandidatesCount\":{MiniJson.Num(youthCount)}}}");
                                return;
                            }

                            int count = teamList.Count;
                            var teamJsons = new string[count];
                            int rem = count;
                            var teamProps = new List<string> { "Name", "UniqueId", "Players" };

                            Action emitTeams = () =>
                            {
                                var valid = teamJsons.Where(x => x != null).ToList();
                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"clubUid\":{MiniJson.Num(clubUid)},\"teams\":[{string.Join(",", valid)}],\"loanedOutCount\":{MiniJson.Num(loanedOutCount)},\"youthCandidatesCount\":{MiniJson.Num(youthCount)}}}");
                            };

                            for (int i = 0; i < count; i++)
                            {
                                int idx = i;
                                InteropReference tref = null;
                                try { tref = teamList[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                if (tref == null)
                                {
                                    if (Interlocked.Decrement(ref rem) == 0) emitTeams();
                                    continue;
                                }

                                if (isManagedClub) _clubTeamsCache[idx] = tref;

                                // [CRITICAL-3] TeamReference.Players requires [human] sibling context!
                                BindObjPropsWithContext(tref, teamProps, 450, false, _cachedMgrRef, tref, clubRef, (tVals, __) =>
                                {
                                    try
                                    {
                                        string tName = TvToStr(tVals.GetValueOrDefault("Name"));
                                        long tUid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                        int pCount = 0;
                                        var pl = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                        if (pl != null) pCount = pl.Count;
                                        if (tUid > 0) CacheEntity($"team_{MiniJson.Num(tUid)}", tref);
                                        teamJsons[idx] = $"{{\"index\":{MiniJson.Num(idx)},\"name\":{MiniJson.Esc(tName)},\"uid\":{MiniJson.Num(tUid)},\"playerCount\":{MiniJson.Num(pCount)}}}";
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleTeams team[{idx}] error: {ex.Message}");
                                    }
                                    finally
                                    {
                                        if (Interlocked.Decrement(ref rem) == 0) emitTeams();
                                    }
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleTeams error: " + ex);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    });
                });
            });
        }

        // ==================== /api/squad ====================
        private void HandleSquad(int? teamIndex, string scope, string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"players\":[]}}"); return; }

            string normScope = (scope ?? "first").Trim().ToLowerInvariant();

            EnsureContextRefsThen(() =>
            {
                if (normScope == "loaned" || normScope == "youth")
                {
                    string propName = normScope == "loaned" ? "PlayersOutOnLoan" : "AllYouthCandidates";
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club")},\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);
                        InteropReference effTeamCtx = _cachedTeamRef;
                        // [CRITICAL-3] AllYouthCandidates requires [team, human]; PlayersOutOnLoan uses club context
                        BindObjPropsWithContext(clubRef, new List<string> { propName }, 550, false, _cachedMgrRef, effTeamCtx, clubRef, (vals, _) =>
                        {
                            var list = vals.GetValueOrDefault(propName)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            LoadRichSquadFromList(list, _cachedMgrRef, effTeamCtx, clubRef, onDone);
                        });
                    });
                    return;
                }

                if (teamIndex.HasValue && teamIndex.Value >= 0)
                {
                    int wantedIdx = teamIndex.Value;
                    if (string.IsNullOrWhiteSpace(clubRefKey)
                        && _clubTeamsCacheSaveGuid == _saveGuid
                        && _clubTeamsCache.TryGetValue(wantedIdx, out var cachedTeam)
                        && cachedTeam != null)
                    {
                        BindObjPropsWithContext(cachedTeam, new List<string> { "Players" }, 550, false, _cachedMgrRef, cachedTeam, _cachedClubRef, (vals, _) =>
                        {
                            var list = vals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            LoadRichSquadFromList(list, _cachedMgrRef, cachedTeam, _cachedClubRef, onDone);
                        });
                        return;
                    }

                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club")},\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);
                        BindObjPropsWithContext(clubRef, new List<string> { "Teams" }, 550, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teams = vals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (teams == null || wantedIdx < 0 || wantedIdx >= teams.Count)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Team index {wantedIdx} out of range")},\"players\":[]}}");
                                return;
                            }
                            if (string.IsNullOrWhiteSpace(clubRefKey))
                            {
                                _clubTeamsCache.Clear();
                                _clubTeamsCacheSaveGuid = _saveGuid;
                                for (int i = 0; i < teams.Count; i++)
                                {
                                    var tr = teams[i]?.Get()?.TryCast<InteropReference>();
                                    if (tr != null) _clubTeamsCache[i] = tr;
                                }
                            }
                            var targetTeam = teams[wantedIdx]?.Get()?.TryCast<InteropReference>();
                            if (targetTeam == null)
                            {
                                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                                return;
                            }
                            BindObjPropsWithContext(targetTeam, new List<string> { "Players" }, 550, false, _cachedMgrRef, targetTeam, clubRef, (tVals, __) =>
                            {
                                var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                LoadRichSquadFromList(list, _cachedMgrRef, targetTeam, clubRef, onDone);
                            });
                        });
                    });
                    return;
                }

                if (!string.IsNullOrWhiteSpace(clubRefKey))
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"players\":[]}}");
                            return;
                        }
                        BindObjPropsWithContext(clubRef, new List<string> { "MainTeam", "Teams" }, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teamRef = vals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            if (teamRef == null)
                            {
                                var teams = vals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (teams != null && teams.Count > 0)
                                    teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                            }
                            if (teamRef == null)
                            {
                                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                                return;
                            }
                            BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                            {
                                var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                LoadRichSquadFromList(list, _cachedMgrRef, teamRef, clubRef, onDone);
                            });
                        });
                    });
                    return;
                }

                if (_cachedTeamRef == null)
                {
                    onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                    return;
                }

                // [CRITICAL-3] Bind Team.Players with [human, team, club] sibling contexts!
                BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tVals, _) =>
                {
                    try
                    {
                        var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        LoadRichSquadFromList(list, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, onDone);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleSquad error: " + ex);
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"players\":[]}}");
                    }
                });
            });
        }

        private void LoadRichSquadFromList(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            InteropReference humanCtx,
            InteropReference teamCtx,
            InteropReference clubCtx,
            Action<string> onDone)
        {
            if (list == null || list.Count == 0)
            {
                onDone("{\"ok\":true,\"count\":0,\"players\":[]}");
                return;
            }

            int count = list.Count;
            var items = new string[count];
            int rem = count;
            var props = new List<string>
            {
                "UniqueId", "Name", "NameSortOrder",
                "PlayerCurrentAbility", "PlayerPotentialAbility",
                "PositionCombinedString", "NaturalPositionShortString",
                "SquadNumber", "PreferredSquadNumber", "Height",
                "Age", "NationalityText",
                "Condition", "Sharpness", "Fatigue",
                "Morale", "MoraleString",
                "IsInjured", "SuspensionsCount",
                "ContextContractWeeklyWage", "TransferValueRange",
                "IsLoanIn", "PlayerWorldReputation", "IsGoalkeeper",
                "FullContract", "CurrentInjury"
            };

            Action finishIfDone = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0)
                {
                    var valid = items.Where(x => x != null).ToList();
                    onDone($"{{\"ok\":true,\"count\":{MiniJson.Num(valid.Count)},\"players\":[{string.Join(",", valid)}]}}");
                }
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                InteropReference pref = null;
                try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                if (pref == null)
                {
                    finishIfDone();
                    continue;
                }
                CaptureSaveGuid(pref);

                // [CRITICAL-3] Mount [human, team, club] so Morale/MoraleString, IsLoanIn, TransferValueRange, FullContract all open channels!
                BindObjPropsWithContext(pref, props, 550, false, humanCtx, teamCtx, clubCtx, (vals, __) =>
                {
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                        string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"idx_{MiniJson.Num(idx)}");
                        CacheEntity(refKey, pref);
                        if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        string sortName = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                        if (string.IsNullOrEmpty(name)) name = sortName;

                        long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                        long pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                        long height = TvToLongOrDyn(vals.GetValueOrDefault("Height")) ?? 0;
                        long sqNum = TvToLong(vals.GetValueOrDefault("SquadNumber")) ?? 0;
                        if (sqNum <= 0)
                        {
                            long prefNum = TvToLong(vals.GetValueOrDefault("PreferredSquadNumber")) ?? 0;
                            if (prefNum > 0) sqNum = prefNum;
                        }
                        string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                        if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));

                        long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                        string nationality = TvToStr(vals.GetValueOrDefault("NationalityText"));
                        long condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                        long sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                        long fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                        long morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;
                        string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                        if (string.IsNullOrEmpty(moraleText)) moraleText = TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                        bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                        long suspensions = TvToLong(vals.GetValueOrDefault("SuspensionsCount")) ?? 0;
                        long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                        // [HIGH-6] TransferValueRange is a DynamicReference keyed by TransferValueRangeString
                        string valueRange = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                        bool isLoanIn = TvToBool(vals.GetValueOrDefault("IsLoanIn"));
                        long reputation = TvToLongOrDyn(vals.GetValueOrDefault("PlayerWorldReputation")) ?? 0;
                        bool isGoalkeeper = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                        var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();

                        // [HIGH-6] CurrentInjury (PlayerInjuryReference) is a DynamicReference! Read InjuryDescription synchronously first.
                        string syncInjuryText = "";
                        InteropReference injuryRef = null;
                        if (isInjured)
                        {
                            var injTv = vals.GetValueOrDefault("CurrentInjury");
                            if (injTv != null && !injTv.IsNull)
                            {
                                try
                                {
                                    var injDyn = injTv.Get()?.TryCast<DynamicReference>();
                                    if (injDyn != null)
                                    {
                                        uint injDescId = GetCachedPropertyId("InjuryDescription");
                                        if (injDescId != 0 && injDyn.TryGetValue(injDescId, out var descTv) && descTv != null && !descTv.IsNull)
                                            syncInjuryText = TvToStrOrDyn(descTv);
                                        if (string.IsNullOrEmpty(syncInjuryText))
                                            syncInjuryText = TvToStrOrDyn(injTv);
                                    }
                                    else
                                    {
                                        injuryRef = injTv.Get()?.TryCast<InteropReference>();
                                    }
                                }
                                catch { }
                            }
                        }

                        Action<string, string> emitPlayer = (contractExpiry, injuryText) =>
                        {
                            var sb = new StringBuilder(384);
                            sb.Append("{");
                            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"sortName\":{MiniJson.Esc(sortName)},");
                            sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                            sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                            sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                            sb.Append($"\"squadNumber\":{MiniJson.Num(sqNum)},");
                            sb.Append($"\"height\":{MiniJson.Num(height)},");
                            sb.Append($"\"age\":{MiniJson.Num(age)},");
                            sb.Append($"\"nationality\":{MiniJson.Esc(nationality)},");
                            sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                            sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                            sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                            sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                            sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                            sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                            sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                            sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                            sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                            sb.Append($"\"value\":{MiniJson.Esc(valueRange)},");
                            sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                            sb.Append($"\"isLoanIn\":{(isLoanIn ? "true" : "false")},");
                            sb.Append($"\"reputation\":{MiniJson.Num(reputation)},");
                            sb.Append($"\"isGoalkeeper\":{(isGoalkeeper ? "true" : "false")}");
                            sb.Append("}");
                            items[idx] = sb.ToString();
                            finishIfDone();
                        };

                        int subPending = (contractRef != null ? 1 : 0) + (injuryRef != null ? 1 : 0);
                        if (subPending == 0)
                        {
                            emitPlayer("", syncInjuryText);
                            return;
                        }

                        string expiryStr = "";
                        string injStr = syncInjuryText;
                        Action subDone = () =>
                        {
                            if (Interlocked.Decrement(ref subPending) == 0)
                                emitPlayer(expiryStr, injStr);
                        };

                        if (contractRef != null)
                        {
                            BindObjPropsWithContext(contractRef, new List<string> { "EndDateShortText" }, 220, false, humanCtx, teamCtx, clubCtx, (cv, ___) =>
                            {
                                try { expiryStr = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText")); } catch { }
                                subDone();
                            });
                        }
                        if (injuryRef != null)
                        {
                            BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, humanCtx, teamCtx, clubCtx, (iv, ___) =>
                            {
                                try { injStr = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                subDone();
                            });
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"LoadRichSquadFromList player[{idx}] error: {ex.Message}");
                        items[idx] = null;
                        finishIfDone();
                    }
                });
            }
        }

        // [v6.3.2] 8 Native metadata props when RAM Turbo reads CA/PA/Rep + all 13 coaching attributes (16/24 props cut)
        private static readonly string[] StaffLiteMetaProps = new[]
        {
            "UniqueId", "Name", "NameSortOrder", "Age", "NationalityText",
            "JobString", "ContextContractWeeklyWage", "IsNonPlayer"
        };

        private static List<string> BuildStaffFullPropList()
        {
            var props = new List<string>
            {
                "UniqueId", "Name", "NameSortOrder", "Age", "NationalityText",
                "JobString", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                "NonPlayerWorldReputation", "ContextContractWeeklyWage", "IsNonPlayer"
            };
            props.AddRange(CoachingAttrHelper.StaffCoachingProps);
            return props;
        }

        private (long uid, string json, bool isBoard) BuildStaffParsedEntry(
            int idx,
            InteropReference pref,
            bool isBoard,
            Dictionary<string, TypedValue> vals,
            RamStaffCoachingSnapshot ramSnap)
        {
            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"staff_{MiniJson.Num(idx)}");
            CacheEntity(refKey, pref);
            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

            string name = TvToStr(vals.GetValueOrDefault("Name"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
            string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
            string job = TvToStr(vals.GetValueOrDefault("JobString"));
            long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

            long ca;
            long pa;
            long rep;
            int cAttacking, cDefending, cFitness, cGoalkeeping;
            int cTactical, cTechnical, cPossession, cSetPieces;
            int cDetermination, cDiscipline, cMotivating, cPeopleMgmt, cYoungsters;

            if (ramSnap != null)
            {
                ca = ramSnap.Ca;
                pa = ramSnap.Pa;
                rep = ramSnap.WorldReputation;
                cAttacking = ramSnap.Attacking;
                cDefending = ramSnap.Defending;
                cFitness = ramSnap.Fitness;
                cGoalkeeping = ramSnap.Goalkeeping;
                cTactical = ramSnap.Tactical;
                cTechnical = ramSnap.Technical;
                cPossession = ramSnap.Possession;
                cSetPieces = ramSnap.SetPieces;
                cDetermination = ramSnap.Determination;
                cDiscipline = ramSnap.Discipline;
                cMotivating = ramSnap.Motivating;
                cPeopleMgmt = ramSnap.PeopleManagement;
                cYoungsters = ramSnap.WorkingWithYoungsters;
            }
            else
            {
                ca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                pa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                rep = TvToLongOrDyn(vals.GetValueOrDefault("NonPlayerWorldReputation")) ?? 0;

                cAttacking = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Attacking")));
                cDefending = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Defending")));
                cFitness = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("CoachingFitness")));
                cGoalkeeping = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("GoalkeepingCoaching")));
                cTactical = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Tactical")));
                cTechnical = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Technical")));
                cPossession = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Possession")));
                cSetPieces = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("SetPieces")));
                cDetermination = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Determination")));
                cDiscipline = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Authority")));
                cMotivating = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Motivating")));
                cPeopleMgmt = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("PeopleManagement")));
                cYoungsters = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("WorkingWithYoungster")));
            }

            string coachingJson = CoachingAttrHelper.BuildCoachingJson(
                cAttacking, cDefending, cFitness, cGoalkeeping,
                cTactical, cTechnical, cPossession, cSetPieces,
                cDetermination, cDiscipline, cMotivating,
                cPeopleMgmt, cYoungsters);

            if (uid > 0 || !string.IsNullOrEmpty(name))
            {
                string json = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"age\":{MiniJson.Num(age)},\"nationality\":{MiniJson.Esc(nat)},\"job\":{MiniJson.Esc(job)},\"ca\":{MiniJson.Num(ca)},\"pa\":{MiniJson.Num(pa)},\"reputation\":{MiniJson.Num(rep)},\"wage\":{MiniJson.Num(wage)},\"isBoard\":{(isBoard ? "true" : "false")},\"coaching\":{coachingJson}}}";
                return (uid, json, isBoard);
            }
            return (0, null, isBoard);
        }

        // ==================== /api/staff ====================
        private void HandleStaff(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"staff\":[]}}"); return; }

            var sw = Stopwatch.StartNew();
            EnsureContextRefsThen(() =>
            {
                Action<InteropReference, InteropReference> loadStaffAndBoard = (teamRef, clubRef) =>
                {
                    var staffListRefs = new List<(InteropReference pref, bool isBoard)>();
                    int pendingSources = (teamRef != null ? 1 : 0) + (clubRef != null ? 1 : 0);
                    if (pendingSources == 0)
                    {
                        onDone("{\"ok\":true,\"count\":0,\"staff\":[]}");
                        return;
                    }

                    InteropReference effTeamCtx = teamRef ?? _cachedTeamRef;
                    InteropReference effClubCtx = clubRef ?? _cachedClubRef;

                    var listLock = new object();
                    Action sourceDone = () =>
                    {
                        if (Interlocked.Decrement(ref pendingSources) != 0) return;

                        List<(InteropReference pref, bool isBoard)> snapshot;
                        lock (listLock) snapshot = new List<(InteropReference, bool)>(staffListRefs);
                        if (snapshot.Count == 0)
                        {
                            onDone("{\"ok\":true,\"count\":0,\"staff\":[]}");
                            return;
                        }

                        bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                        var liteProps = useRamTurbo ? new List<string>(StaffLiteMetaProps) : null;
                        List<string> fullProps = useRamTurbo ? null : BuildStaffFullPropList();
                        int ramHits = 0;

                        var parsed = new (long uid, string json, bool isBoard)[snapshot.Count];
                        int rem = snapshot.Count;

                        Action finishStaffItem = () =>
                        {
                            if (Interlocked.Decrement(ref rem) == 0)
                            {
                                sw.Stop();
                                var seenUids = new HashSet<long>();
                                var deduped = new List<string>(parsed.Length);
                                // Prefer board flag if same person appears in both StaffAllList and BoardMembers
                                var boardUids = new HashSet<long>();
                                for (int j = 0; j < parsed.Length; j++)
                                {
                                    if (parsed[j].json != null && parsed[j].isBoard && parsed[j].uid > 0)
                                        boardUids.Add(parsed[j].uid);
                                }
                                for (int j = 0; j < parsed.Length; j++)
                                {
                                    var p = parsed[j];
                                    if (p.json == null) continue;
                                    if (p.uid > 0)
                                    {
                                        if (boardUids.Contains(p.uid) && !p.isBoard) continue;
                                        if (!seenUids.Add(p.uid)) continue;
                                    }
                                    deduped.Add(p.json);
                                }
                                int finalRamHits = Volatile.Read(ref ramHits);
                                string ramJson = $"{{\"used\":{(finalRamHits > 0 ? "true" : "false")},\"ramHits\":{MiniJson.Num(finalRamHits)},\"total\":{MiniJson.Num(deduped.Count)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)}}}";
                                onDone($"{{\"ok\":true,\"count\":{MiniJson.Num(deduped.Count)},\"ramTurbo\":{ramJson},\"staff\":[{string.Join(",", deduped)}]}}");
                            }
                        };

                        for (int i = 0; i < snapshot.Count; i++)
                        {
                            int idx = i;
                            var item = snapshot[i];
                            int itemDone = 0;
                            Action completeItem = () =>
                            {
                                if (Interlocked.Exchange(ref itemDone, 1) == 0)
                                    finishStaffItem();
                            };

                            CaptureSaveGuid(item.pref);
                            if (useRamTurbo)
                            {
                                // [CRITICAL-3] JobString requires [team, human] sibling contexts!
                                BindObjPropsWithContext(item.pref, liteProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                                {
                                    bool handedOffToFallback = false;
                                    try
                                    {
                                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                        int dbIdx = ExtractCategoryDbIndex(item.pref, EntityCategory.Person);
                                        if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                            && _ramEngine.TryReadStaffCoachingRam(dbIdx, uid, out var ramSnap))
                                        {
                                            Interlocked.Increment(ref ramHits);
                                            parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, vals, ramSnap);
                                        }
                                        else
                                        {
                                            var fallbackProps = fullProps ?? (fullProps = BuildStaffFullPropList());
                                            handedOffToFallback = true;
                                            BindObjPropsWithContext(item.pref, fallbackProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (fVals, __) =>
                                            {
                                                try
                                                {
                                                    parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, fVals, null);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"HandleStaff fallback person[{idx}] error: {ex.Message}");
                                                }
                                                finally
                                                {
                                                    completeItem();
                                                }
                                            });
                                        }
                                    }
                                    catch (Exception ex)
                                    {
                                        handedOffToFallback = false;
                                        Plugin.WriteLog($"HandleStaff person[{idx}] error: {ex.Message}");
                                    }
                                    finally
                                    {
                                        if (!handedOffToFallback)
                                            completeItem();
                                    }
                                });
                            }
                            else
                            {
                                // [CRITICAL-3] JobString requires [team, human] sibling contexts!
                                BindObjPropsWithContext(item.pref, fullProps, 550, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                                {
                                    try
                                    {
                                        parsed[idx] = BuildStaffParsedEntry(idx, item.pref, item.isBoard, vals, null);
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleStaff person[{idx}] error: {ex.Message}");
                                    }
                                    finally
                                    {
                                        completeItem();
                                    }
                                });
                            }
                        }
                    };

                    if (teamRef != null)
                    {
                        BindObjPropsWithContext(teamRef, new List<string> { "StaffAllList" }, 500, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                        {
                            try
                            {
                                var list = vals.GetValueOrDefault("StaffAllList")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list != null)
                                {
                                    lock (listLock)
                                    {
                                        for (int i = 0; i < list.Count; i++)
                                        {
                                            var pr = list[i]?.Get()?.TryCast<InteropReference>();
                                            if (pr != null) staffListRefs.Add((pr, false));
                                        }
                                    }
                                }
                            }
                            catch (Exception ex) { Plugin.WriteLog("HandleStaff StaffAllList error: " + ex.Message); }
                            finally { sourceDone(); }
                        });
                    }

                    if (clubRef != null)
                    {
                        BindObjPropsWithContext(clubRef, new List<string> { "BoardMembers" }, 500, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                        {
                            try
                            {
                                var list = vals.GetValueOrDefault("BoardMembers")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list != null)
                                {
                                    lock (listLock)
                                    {
                                        for (int i = 0; i < list.Count; i++)
                                        {
                                            var pr = list[i]?.Get()?.TryCast<InteropReference>();
                                            if (pr != null) staffListRefs.Add((pr, true));
                                        }
                                    }
                                }
                            }
                            catch (Exception ex) { Plugin.WriteLog("HandleStaff BoardMembers error: " + ex.Message); }
                            finally { sourceDone(); }
                        });
                    }
                };

                if (!string.IsNullOrWhiteSpace(clubRefKey))
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"count\":0,\"staff\":[]}}");
                            return;
                        }
                        BindObjPropsWithContext(clubRef, new List<string> { "MainTeam" }, 450, false, _cachedMgrRef, _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            var teamRef = vals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            loadStaffAndBoard(teamRef, clubRef);
                        });
                    });
                    return;
                }

                loadStaffAndBoard(_cachedTeamRef, _cachedClubRef);
            });
        }

        // ==================== /api/nations ====================
        private void HandleNations(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"nations\":[]}}"); return; }

            EnsureSaveGuidThen(() =>
            {
                if (_nationsCacheJson != null && _nationsCacheSaveGuid == _saveGuid)
                {
                    onDone(_nationsCacheJson);
                    return;
                }

                if (_nationsInFlight != null)
                {
                    _nationsInFlight.Add(onDone);
                    return;
                }
                _nationsInFlight = new List<Action<string>> { onDone };

                Action<string> completeAllNations = json =>
                {
                    var waiters = _nationsInFlight;
                    _nationsInFlight = null;
                    if (waiters != null)
                    {
                        for (int w = 0; w < waiters.Count; w++)
                        {
                            try { waiters[w](json); } catch { }
                        }
                    }
                };

                int targetSaveGuid = _saveGuid;
                int targetSaveGen = Volatile.Read(ref _saveGeneration);
                var results = new string[NationScanCount];
                // [HIGH-5] NationReference does NOT accept "Reputation" (omitting eliminates 420ms timeout stall per nation!)
                var props = new List<string> { "UniqueId", "Name", "ShortName", "ThreeLetterName" };

                Action<int> runWave = null;
                runWave = waveStart =>
                {
                    if (Volatile.Read(ref _saveGeneration) != targetSaveGen)
                    {
                        completeAllNations("{\"ok\":false,\"error\":\"Save changed during nations scan\",\"count\":0,\"nations\":[]}");
                        return;
                    }

                    if (waveStart >= NationScanCount)
                    {
                        var valid = results.Where(x => x != null).ToList();
                        string json = $"{{\"ok\":true,\"saveGuid\":{MiniJson.Num(targetSaveGuid)},\"count\":{MiniJson.Num(valid.Count)},\"nations\":[{string.Join(",", valid)}]}}";
                        if (Volatile.Read(ref _saveGeneration) == targetSaveGen && _saveGuid == targetSaveGuid)
                        {
                            _nationsCacheJson = json;
                            _nationsCacheSaveGuid = targetSaveGuid;
                        }
                        completeAllNations(json);
                        return;
                    }

                    int waveEnd = Math.Min(NationScanCount, waveStart + NationScanBatchSize);
                    int waveRem = waveEnd - waveStart;

                    Action itemDone = () =>
                    {
                        if (Interlocked.Decrement(ref waveRem) == 0)
                            runWave(waveEnd);
                    };

                    for (int idx = waveStart; idx < waveEnd; idx++)
                    {
                        int dbIdx = idx;
                        InteropReference nRef;
                        try { nRef = CreateDbRef(EntityCategory.Nation, dbIdx); }
                        catch
                        {
                            itemDone();
                            continue;
                        }

                        BindObjProps(nRef, props, 420, false, (vals, _) =>
                        {
                            try
                            {
                                long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                string name = TvToStr(vals.GetValueOrDefault("Name"));
                                if (uid > 0 && !string.IsNullOrEmpty(name))
                                {
                                    string shortName = TvToStr(vals.GetValueOrDefault("ShortName"));
                                    if (string.IsNullOrEmpty(shortName)) shortName = name;
                                    string threeLetter = TvToStr(vals.GetValueOrDefault("ThreeLetterName"));
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Nation, uid, dbIdx);
                                    results[dbIdx] = $"{{\"dbIndex\":{MiniJson.Num(dbIdx)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"shortName\":{MiniJson.Esc(shortName)},\"threeLetter\":{MiniJson.Esc(threeLetter)},\"reputation\":0,\"refKey\":{MiniJson.Esc(refKey)}}}";
                                }
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleNations[{dbIdx}] error: {ex.Message}");
                            }
                            finally
                            {
                                itemDone();
                            }
                        });
                    }
                };

                runWave(0);
            }, guidErr =>
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"count\":0,\"nations\":[]}}");
            });
        }

        // ==================== TeamReference Auto-Unwrap ====================
        private void UnwrapTeamRefIfNeeded(InteropReference iref, Action<InteropReference> onUnwrapped)
        {
            if (iref == null || !IsTeamReference(iref))
            {
                onUnwrapped(iref);
                return;
            }

            BindObjProps(iref, new List<string> { "Club", "Nation" }, 400, false, (vals, _) =>
            {
                InteropReference unwrapped = null;
                try
                {
                    unwrapped = vals.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();
                    if (unwrapped == null)
                        unwrapped = vals.GetValueOrDefault("Nation")?.Get()?.TryCast<InteropReference>();
                }
                catch { }
                onUnwrapped(unwrapped ?? iref);
            });
        }

        // ==================== /api/viewed ====================
        private void HandleViewed(Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }
            BindPathAsync("IGE.IGEObject", 450, false, (_, tv) =>
            {
                try
                {
                    var rawRef = tv?.Get()?.TryCast<InteropReference>();
                    if (rawRef == null) { onDone("{\"found\":false}"); return; }
                    CaptureSaveGuid(rawRef);

                    UnwrapTeamRefIfNeeded(rawRef, iref =>
                    {
                        try
                        {
                            CaptureSaveGuid(iref);
                            EntityCategory cat = DetectEntityCategory(iref);
                            List<string> props;
                            switch (cat)
                            {
                                case EntityCategory.Club:
                                    props = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget" };
                                    break;
                                case EntityCategory.Competition:
                                case EntityCategory.NationalTeam:
                                    props = new List<string> { "UniqueId", "Name", "Reputation" };
                                    break;
                                case EntityCategory.Nation:
                                    // [HIGH-5] NationReference does NOT accept "Reputation"
                                    props = new List<string> { "UniqueId", "Name" };
                                    break;
                                case EntityCategory.Person:
                                    props = new List<string> { "UniqueId", "Name", "NameSortOrder", "PlayerCurrentAbility", "PlayerPotentialAbility", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility" };
                                    break;
                                default:
                                    props = new List<string> { "UniqueId", "Name" };
                                    break;
                            }

                            BindObjProps(iref, props, 450, false, (vals, __) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int dbIdx = ExtractCategoryDbIndex(iref, cat);
                                    string refKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                    CacheEntity(refKey, iref);
                                    if (uid > 0) CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", iref);

                                    string name = TvToStr(vals.GetValueOrDefault("Name"));
                                    if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));

                                    if (cat == EntityCategory.Club)
                                    {
                                        onDone($"{{\"found\":true,\"kind\":\"club\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0)},\"balance\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("OverallBalance")) ?? 0)},\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("TransferBudget")) ?? 0)}}}");
                                    }
                                    else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
                                    {
                                        string kindStr = RefKeyHelper.CategoryKindString(cat);
                                        onDone($"{{\"found\":true,\"kind\":{MiniJson.Esc(kindStr)},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0)}}}");
                                    }
                                    else if (cat == EntityCategory.Person)
                                    {
                                        long pca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                        long ppa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                        long nca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                        long npa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                        bool isPlayer = IsPlayerAbilities(pca, ppa);
                                        onDone($"{{\"found\":true,\"kind\":{(isPlayer ? "\"player\"" : "\"staff\"")},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"ca\":{MiniJson.Num(isPlayer ? pca : nca)},\"pa\":{MiniJson.Num(isPlayer ? ppa : npa)}}}");
                                    }
                                    else
                                    {
                                        onDone($"{{\"found\":true,\"kind\":\"other\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)}}}");
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleViewed props error: " + ex.Message);
                                    onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleViewed unwrapped error: " + ex.Message);
                            onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    });
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleViewed error: " + ex.Message);
                    onDone($"{{\"found\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== /api/scan (Database Search & Scout Filters) ====================
        private void EnsureSaveGuidThen(Action onReady, Action<string> onError)
        {
            if (_saveGuid != 0)
            {
                onReady();
                return;
            }
            BindPathAsync("game.GameCurrentManager.ManagedClubTeam.Club", 400, false, (_, ctv) =>
            {
                try { CaptureSaveGuid(ctv?.Get()?.TryCast<InteropReference>()); } catch { }
                if (_saveGuid != 0) { onReady(); return; }

                BindPathAsync("game.GameCurrentManager", 400, false, (_, mtv) =>
                {
                    try { CaptureSaveGuid(mtv?.Get()?.TryCast<InteropReference>()); } catch { }
                    if (_saveGuid != 0) { onReady(); return; }

                    BindPathAsync("IGE.IGEObject", 400, false, (_, vtv) =>
                    {
                        try { CaptureSaveGuid(vtv?.Get()?.TryCast<InteropReference>()); } catch { }
                        if (_saveGuid != 0)
                            onReady();
                        else
                            onError("No active save loaded");
                    });
                });
            });
        }

        private InteropReference CreateDbRef(EntityCategory cat, int index)
        {
            if (index < 0 || index > RefKeyHelper.MaxDbIndex)
                throw new ArgumentOutOfRangeException(nameof(index), $"Database index {index} out of valid range [0..{RefKeyHelper.MaxDbIndex}]");

            InteropReference r;
            int tableType;
            switch (cat)
            {
                case EntityCategory.Club:
                    r = new ClubReference(index);
                    tableType = (int)DatabaseTableType.Club;
                    break;
                case EntityCategory.Competition:
                    r = new CompReference(index);
                    tableType = (int)DatabaseTableType.Comp;
                    break;
                case EntityCategory.Nation:
                    r = new NationReference(index);
                    tableType = (int)DatabaseTableType.Nation;
                    break;
                case EntityCategory.NationalTeam:
                    r = new NationalTeamContainerReference(index);
                    tableType = (int)DatabaseTableType.NationalTeamContainer;
                    break;
                case EntityCategory.Person:
                    r = new PersonReference(index);
                    tableType = (int)DatabaseTableType.Person;
                    break;
                default:
                    throw new ArgumentException($"Unsupported database entity category: {cat}");
            }
            if (_saveGuid != 0) r.SetValue(1198877028u, _saveGuid);
            r.SetValue(1685218662u, (tableType << 24) | (index & 0x00FFFFFF));
            return r;
        }

        private InteropReference CreateDbRecordRef(int tableType, int index)
        {
            if (!DbTableTypeHelper.IsValidDbTableType(tableType))
                throw new ArgumentException($"Unsupported DatabaseTableType: {tableType}");
            if (index < 0 || index > RefKeyHelper.MaxDbIndex)
                throw new ArgumentOutOfRangeException(nameof(index), $"Database index {index} out of valid range [0..{RefKeyHelper.MaxDbIndex}]");

            InteropReference r;
            switch ((DatabaseTableType)tableType)
            {
                case DatabaseTableType.Award: r = new AwardReference(index); break;
                case DatabaseTableType.Person: r = new PersonReference(index); break;
                case DatabaseTableType.City: r = new CityReference(index); break;
                case DatabaseTableType.Club: r = new ClubReference(index); break;
                case DatabaseTableType.Continent: r = new ContinentReference(index); break;
                case DatabaseTableType.MediaSource: r = new MediaSourceReference(index); break;
                case DatabaseTableType.Language: r = new LanguageReference(index); break;
                case DatabaseTableType.NationalTeamContainer: r = new NationalTeamContainerReference(index); break;
                case DatabaseTableType.Nation: r = new NationReference(index); break;
                case DatabaseTableType.Derby: r = new DerbyReference(index); break;
                case DatabaseTableType.Region: r = new RegionReference(index); break;
                case DatabaseTableType.Stadium: r = new StadiumReference(index); break;
                case DatabaseTableType.StageName: r = new StageNameReference(index); break;
                case DatabaseTableType.Team: r = new TeamReference(index); break;
                case DatabaseTableType.Comp: r = new CompReference(index); break;
                case DatabaseTableType.LocalRegion: r = new LocalRegionReference(index); break;
                case DatabaseTableType.Agreement: r = new AgreementReference(index); break;
                case DatabaseTableType.FixtureName: r = new FixtureNameReference(index); break;
                default:
                    r = new DatabaseRecordReference((DatabaseTableType)tableType, index);
                    break;
            }
            if (_saveGuid != 0) r.SetValue(1198877028u, _saveGuid);
            r.SetValue(1685218662u, (tableType << 24) | (index & 0x00FFFFFF));
            return r;
        }

        private void ResolveGenericDbRecordRef(
            string recordRefKey,
            int? explicitTableType,
            int? explicitDbIndex,
            Action<InteropReference, string> onResolved)
        {
            if (!string.IsNullOrWhiteSpace(recordRefKey))
            {
                string key = recordRefKey.Trim();
                if (_entityCache.TryGetValue(key, out var cached) && cached != null)
                {
                    onResolved(cached, null);
                    return;
                }
                if (DbTableTypeHelper.TryParseGenericDbRefKey(key, out int parsedTt, out int parsedIdx))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        try
                        {
                            var r = CreateDbRecordRef(parsedTt, parsedIdx);
                            CacheEntity(key, r);
                            onResolved(r, null);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct record '{key}': {ex.Message}");
                        }
                    }, guidErr => onResolved(null, guidErr));
                    return;
                }
            }

            if (explicitTableType.HasValue && explicitDbIndex.HasValue)
            {
                int tt = explicitTableType.Value;
                int idx = explicitDbIndex.Value;
                EnsureSaveGuidThen(() =>
                {
                    try
                    {
                        var r = CreateDbRecordRef(tt, idx);
                        string key = DbTableTypeHelper.BuildDbRecordRefKey(tt, 0, idx);
                        CacheEntity(key, r);
                        onResolved(r, null);
                    }
                    catch (Exception ex)
                    {
                        onResolved(null, $"Failed to create record ({tt}, {idx}): {ex.Message}");
                    }
                }, guidErr => onResolved(null, guidErr));
                return;
            }

            if (!string.IsNullOrWhiteSpace(recordRefKey))
            {
                ResolveEntity("", recordRefKey, onResolved);
                return;
            }

            onResolved(null, "Missing database record reference ('recordRefKey' or 'dbTableType' + 'dbIndex')");
        }

        private void EnsureGameDateIsoThen(Action<string> onReady)
        {
            if (GameDateFormatHelper.IsCachedGameDateFresh(_cachedGameDateIso, _cachedGameDateTickMs, GetGameDateTickMs()))
            {
                onReady(_cachedGameDateIso);
                return;
            }
            BindPathAsync("game.CurrentGameDate", 350, false, (_, tv) =>
            {
                string iso = "";
                try
                {
                    string raw = FormatDateOrStr(tv);
                    if (GameDateFormatHelper.TryParseToIsoDate(raw, out string parsed))
                    {
                        iso = parsed;
                        SetCachedGameDateIso(parsed);
                    }
                }
                catch { }
                if (!string.IsNullOrEmpty(iso))
                {
                    onReady(iso);
                    return;
                }

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }
                if (gameRef == null)
                {
                    onReady(_cachedGameDateIso ?? "");
                    return;
                }
                var fmtCtx = new Dictionary<string, TypedValue>
                {
                    ["format"] = TypedValue.Create(GameDateFormatHelper.PreferredDateFormatToken)
                };
                BindObjPropsWithContextCore(
                    gameRef,
                    new List<string> { "CurrentGameDateString" },
                    350,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    fmtCtx,
                    null,
                    SettleDebounceMs,
                    (dVals, __, ___) =>
                    {
                        string parsed2 = "";
                        try
                        {
                            string raw = TvToStr(dVals.GetValueOrDefault("CurrentGameDateString"));
                            if (GameDateFormatHelper.TryNormalizeDateString(raw, out string clean)
                                && GameDateFormatHelper.TryParseToIsoDate(clean, out string iso2))
                            {
                                parsed2 = iso2;
                                SetCachedGameDateIso(iso2);
                            }
                        }
                        catch { }
                        onReady(!string.IsNullOrEmpty(parsed2) ? parsed2 : (_cachedGameDateIso ?? ""));
                    });
            });
        }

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
            "IsPlayer", "IsNonPlayer", "IsUnemployed", "IsInjured", "IsGoalkeeper", "IsPersonFemale",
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

                        long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                        // FM27 returns sentinel 108 (>20) on non-player Consistency/ImportantMatches/InjuryProneness.
                        long consistency = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("Consistency")), isPlayer);
                        long impMatches = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")), isPlayer);
                        long injProne = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")), isPlayer);
                        long prof = DynamicValueHelper.SanitizeAttrOrZero(TvToAttrInt(vals.GetValueOrDefault("AttributeProfessionalism")));

                        if (!ScoutFilterHelper.MatchesPersonExtended(
                            filter, dbIdx, uid, name, effCa, effPa, age, pos, nat, natsAll,
                            isPlayer, isNonPlayer, isUnemployed, isGk, isFemale,
                            wage, consistency, impMatches, prof, injProne))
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
                    props = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget" };
                    break;
                case EntityCategory.Competition:
                case EntityCategory.NationalTeam:
                    props = new List<string> { "UniqueId", "Name", "Reputation" };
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
                                bool match = string.IsNullOrEmpty(q)
                                    || name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                    || uid.ToString(CultureInfo.InvariantCulture).Contains(q)
                                    || dbIdx.ToString(CultureInfo.InvariantCulture) == q;
                                if (match)
                                {
                                    long rep = TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0;
                                    long bal = TvToLongOrDyn(vals.GetValueOrDefault("OverallBalance")) ?? 0;
                                    long tb = TvToLongOrDyn(vals.GetValueOrDefault("TransferBudget")) ?? 0;
                                    results[slot] = $"{{\"index\":{MiniJson.Num(dbIdx)},\"kind\":\"club\",\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(rep)},\"balance\":{MiniJson.Num(bal)},\"transferBudget\":{MiniJson.Num(tb)}}}";
                                }
                            }
                            else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
                            {
                                bool match = string.IsNullOrEmpty(q)
                                    || name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                    || uid.ToString(CultureInfo.InvariantCulture).Contains(q)
                                    || dbIdx.ToString(CultureInfo.InvariantCulture) == q;
                                if (match)
                                {
                                    long rep = cat == EntityCategory.Nation ? 0 : (TvToLongOrDyn(vals.GetValueOrDefault("Reputation")) ?? 0);
                                    string kindStr = RefKeyHelper.CategoryKindString(cat);
                                    results[slot] = $"{{\"index\":{MiniJson.Num(dbIdx)},\"kind\":{MiniJson.Esc(kindStr)},\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"reputation\":{MiniJson.Num(rep)}}}";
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

        // ==================== /api/search (Native Instant Global Search) ====================
        private void HandleSearch(string query, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"results\":[]}}"); return; }

            string q = (query ?? "").Trim();
            limit = Math.Max(1, Math.Min(limit, 150));
            if (string.IsNullOrEmpty(q))
            {
                onDone("{\"ok\":true,\"query\":\"\",\"count\":0,\"results\":[]}");
                return;
            }

            Action run = () =>
            {
                int doneFlag = 0;
                Action<string> finishSearch = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    try { onDone(json); } catch { }
                    if (_searchQueue.Count > 0)
                    {
                        var next = _searchQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _searchBusy = false;
                    }
                };

                if (isCancelled != null && isCancelled())
                {
                    finishSearch("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                    return;
                }

                RunNativeSearchInternal(q, limit, isCancelled, finishSearch);
            };

            if (_searchBusy)
            {
                _searchQueue.Enqueue(run);
            }
            else
            {
                _searchBusy = true;
                run();
            }
        }

        private void RunNativeSearchInternal(string q, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            BindPathAsync("game.Search", 450, true, (_, stv) =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                    return;
                }

                var searchRef = stv?.Get()?.TryCast<InteropReference>();
                if (searchRef == null)
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"count\":0,\"results\":[]}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action<List<(InteropReference srRef, EntityCategory fallbackCat)>> resolveSearchItems = rawItems =>
                {
                    if (rawItems == null || rawItems.Count == 0)
                    {
                        completeWithCleanup($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    var resultJsons = new string[rawItems.Count];
                    int rem = rawItems.Count;
                    // [CRITICAL-1] RowData (0x526F7744) is the actual matched database record; LinkedRecord is only a related secondary entity!
                    var srProps = new List<string> { "Name", "DatabaseRecordType", "RowData" };

                    Action emitSearchIfDone = () =>
                    {
                        if (Interlocked.Decrement(ref rem) == 0)
                        {
                            var valid = resultJsons.Where(x => x != null).ToList();
                            completeWithCleanup($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                        }
                    };

                    for (int i = 0; i < rawItems.Count; i++)
                    {
                        int idx = i;
                        var entry = rawItems[i];
                        BindObjProps(entry.srRef, srProps, 400, false, (srVals, ___) =>
                        {
                            bool delegatedUid = false;
                            try
                            {
                                string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                string dbTypeStr = TvToStr(srVals.GetValueOrDefault("DatabaseRecordType"));
                                var rowRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                if (rowRef != null)
                                {
                                    CaptureSaveGuid(rowRef);
                                    EntityCategory cat = DetectEntityCategory(rowRef);
                                    if (cat == EntityCategory.Other) cat = entry.fallbackCat;
                                    int dbIdx = ExtractCategoryDbIndex(rowRef, cat);

                                    delegatedUid = true;
                                    BindObjProps(rowRef, new List<string> { "UniqueId", "Name" }, 250, false, (rv, ____) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(rv.GetValueOrDefault("UniqueId")) ?? 0;
                                            string finalName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(rv.GetValueOrDefault("Name"));
                                            string refKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, $"sr_{MiniJson.Num(Interlocked.Increment(ref _tempCounter))}");
                                            CacheEntity(refKey, rowRef);
                                            if (uid > 0) CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", rowRef);

                                            string kindStr = RefKeyHelper.CategoryKindString(cat);
                                            if (string.IsNullOrEmpty(dbTypeStr)) dbTypeStr = kindStr;
                                            resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(finalName)},\"kind\":{MiniJson.Esc(kindStr)},\"category\":{MiniJson.Esc(kindStr)},\"dbType\":{MiniJson.Esc(dbTypeStr)}}}";
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleSearch rowData[{idx}] error: {ex.Message}");
                                        }
                                        finally
                                        {
                                            emitSearchIfDone();
                                        }
                                    });
                                }
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleSearch item[{idx}] error: {ex.Message}");
                            }
                            finally
                            {
                                if (!delegatedUid) emitSearchIfDone();
                            }
                        });
                    }
                };

                Action readSearchResults = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading buckets and resolving SearchResultReference rows!
                    var bucketProps = new List<string> { "Clubs", "PersonList", "Competitions", "Nations", "NationalTeamContainers" };
                    BindObjProps(searchRef, bucketProps, 500, false, (bVals, __) =>
                    {
                        try
                        {
                            var rawItems = new List<(InteropReference srRef, EntityCategory fallbackCat)>();
                            var buckets = new (string prop, EntityCategory cat)[]
                            {
                                ("Clubs", EntityCategory.Club),
                                ("PersonList", EntityCategory.Person),
                                ("Competitions", EntityCategory.Competition),
                                ("Nations", EntityCategory.Nation),
                                ("NationalTeamContainers", EntityCategory.NationalTeam)
                            };

                            foreach (var b in buckets)
                            {
                                var list = bVals.GetValueOrDefault(b.prop)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (list == null) continue;
                                int take = Math.Min(list.Count, limit - rawItems.Count);
                                for (int i = 0; i < take; i++)
                                {
                                    var sr = list[i]?.Get()?.TryCast<InteropReference>();
                                    if (sr != null) rawItems.Add((sr, b.cat));
                                }
                                if (rawItems.Count >= limit) break;
                            }

                            if (rawItems.Count > 0)
                            {
                                resolveSearchItems(rawItems);
                                return;
                            }

                            // Fallback to unified Results list if all 5 typed buckets are empty
                            BindObjProps(searchRef, new List<string> { "Results" }, 400, false, (rVals, ___) =>
                            {
                                try
                                {
                                    var fallbackItems = new List<(InteropReference srRef, EntityCategory fallbackCat)>();
                                    var resList = rVals.GetValueOrDefault("Results")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (resList != null)
                                    {
                                        int take = Math.Min(resList.Count, limit);
                                        for (int i = 0; i < take; i++)
                                        {
                                            var sr = resList[i]?.Get()?.TryCast<InteropReference>();
                                            if (sr != null) fallbackItems.Add((sr, EntityCategory.Other));
                                        }
                                    }
                                    resolveSearchItems(fallbackItems);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleSearch Results fallback error: " + ex);
                                    completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleSearch buckets error: " + ex);
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        }
                    });
                };

                // Mount searchRef and bind writable Name (0x6E616D65) + SearchIsFinished inside searchScope
                try
                {
                    string rootName = $"fm27s_srch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(rootKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref rootKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 180 : 80);
                        var next = RunDelayed(waitAfter, readSearchResults);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });

                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref rootKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("EventFmxSearchReset warning: " + ex.Message);
                }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"game.Search Name property could not be bound\",\"count\":0,\"results\":[]}");
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleSearch Set Name error: " + ex.Message);
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Bounded timeout 2500ms
                    maxTimer = RunDelayed(2500, readSearchResults);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            }, searchScope);
        }

        // ==================== /api/db-search (Database Record Picker Search) ====================
        private void HandleDbSearch(int tableType, string query, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}"); return; }

            if (!DbTableTypeHelper.IsValidDbTableType(tableType))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Invalid or unsupported DatabaseTableType: {tableType}")},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                return;
            }

            string q = (query ?? "").Trim();
            limit = Math.Max(1, Math.Min(limit, 100));

            EnsureSaveGuidThen(() =>
            {
                // Empty query: fast bounded wave scan so picker opens pre-populated immediately!
                if (string.IsNullOrEmpty(q))
                {
                    RunBoundedDbTableWaveScan(tableType, "", limit, 128, isCancelled, onDone);
                    return;
                }

                // 12 native-search tableTypes use serialized game.Search + DatabaseTableTypeSearchResult
                if (DbTableTypeHelper.IsNativeSearchSupported(tableType) || tableType == (int)DatabaseTableType.Team)
                {
                    Action run = () =>
                    {
                        int doneFlag = 0;
                        Action<string> finishSearch = json =>
                        {
                            if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                            try { onDone(json); } catch { }
                            if (_searchQueue.Count > 0)
                            {
                                var next = _searchQueue.Dequeue();
                                _mainQueue.Enqueue(next);
                            }
                            else
                            {
                                _searchBusy = false;
                            }
                        };

                        if (isCancelled != null && isCancelled())
                        {
                            finishSearch($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                            return;
                        }

                        if (tableType == (int)DatabaseTableType.Team)
                            RunNativeTeamSearchInternal(q, limit, isCancelled, finishSearch);
                        else
                            RunNativeDbTableSearchInternal(tableType, q, limit, isCancelled, finishSearch);
                    };

                    if (_searchBusy)
                        _searchQueue.Enqueue(run);
                    else
                    {
                        _searchBusy = true;
                        run();
                    }
                    return;
                }

                // Unmapped types (City=2, Injury=6, Derby=18, etc.): bounded wave scan
                int maxScan = (tableType == (int)DatabaseTableType.City || tableType == (int)DatabaseTableType.Derby) ? 768 : 256;
                RunBoundedDbTableWaveScan(tableType, q, limit, maxScan, isCancelled, onDone);
            }, guidErr =>
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(guidErr)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
            });
        }

        private void RunNativeDbTableSearchInternal(int tableType, string q, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            BindPathAsync("game.Search", 450, true, (_, stv) =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                    return;
                }

                var searchRef = stv?.Get()?.TryCast<InteropReference>();
                if (searchRef == null)
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action readResults = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading DatabaseTableTypeSearchResult (and direct bucket fallback)!
                    var extraCtx = new Dictionary<string, TypedValue>
                    {
                        ["DatabaseTableType"] = TypedValue.Create((int)tableType)
                    };
                    var readProps = new List<string> { "DatabaseTableTypeSearchResult" };
                    string directBucketProp = null;
                    if (DbTableTypeHelper.TryGetDirectSearchBucketProp(tableType, out directBucketProp))
                        readProps.Add(directBucketProp);

                    BindObjPropsWithContextCore(
                        searchRef,
                        readProps,
                        500,
                        false,
                        _cachedMgrRef,
                        _cachedTeamRef,
                        _cachedClubRef,
                        extraCtx,
                        null,
                        SettleDebounceMs,
                        (bVals, __, ___) =>
                        {
                            try
                            {
                                var list = bVals.GetValueOrDefault("DatabaseTableTypeSearchResult")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if ((list == null || list.Count == 0) && !string.IsNullOrEmpty(directBucketProp))
                                {
                                    list = bVals.GetValueOrDefault(directBucketProp)?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                }

                                if (list == null || list.Count == 0)
                                {
                                    if (!string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fallbackMaxScan))
                                    {
                                        try { searchScope.Dispose(_bindings); } catch { }
                                        RunBoundedDbTableWaveScan(tableType, q, limit, fallbackMaxScan, isCancelled, onDone);
                                        return;
                                    }
                                    completeWithCleanup($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
                                    return;
                                }

                                int take = Math.Min(list.Count, limit);
                                var resultJsons = new string[take];
                                int rem = take;
                                var srProps = new List<string> { "Name", "DatabaseRecordType", "RowData" };

                                Action emitIfDone = () =>
                                {
                                    if (Interlocked.Decrement(ref rem) == 0)
                                    {
                                        var valid = resultJsons.Where(x => x != null).ToList();
                                        if (valid.Count == 0 && !string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fbMax))
                                        {
                                            try { searchScope.Dispose(_bindings); } catch { }
                                            RunBoundedDbTableWaveScan(tableType, q, limit, fbMax, isCancelled, onDone);
                                            return;
                                        }
                                        completeWithCleanup($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                                    }
                                };

                                for (int i = 0; i < take; i++)
                                {
                                    int idx = i;
                                    var srRef = list[i]?.Get()?.TryCast<InteropReference>();
                                    if (srRef == null) { emitIfDone(); continue; }

                                    BindObjProps(srRef, srProps, 400, false, (srVals, ____) =>
                                    {
                                        bool delegatedUid = false;
                                        try
                                        {
                                            string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                            var rowRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                            if (rowRef != null)
                                            {
                                                CaptureSaveGuid(rowRef);
                                                bool gotIdx = TryExtractDbIndex(rowRef, out int extractedTt, out int extractedIdx);
                                                int dbIdx = gotIdx ? extractedIdx : -1;
                                                int effectiveTt = (gotIdx && extractedTt >= 0 && extractedTt != KitTableExclusionHelper.DbTableTypeCount) ? extractedTt : tableType;

                                                delegatedUid = true;
                                                BindObjProps(rowRef, new List<string> { "UniqueId", "Name" }, 250, false, (rv, _____) =>
                                                {
                                                    try
                                                    {
                                                        long uid = TvToLong(rv.GetValueOrDefault("UniqueId")) ?? 0;
                                                        string finalName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(rv.GetValueOrDefault("Name"));
                                                        string refKey = DbTableTypeHelper.BuildDbRecordRefKey(effectiveTt, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                                        CacheEntity(refKey, rowRef);
                                                        resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(finalName)},\"tableType\":{MiniJson.Num(effectiveTt)},\"dbIndex\":{MiniJson.Num(dbIdx)}}}";
                                                    }
                                                    catch (Exception ex) { Plugin.WriteLog($"HandleDbSearch row[{idx}] error: {ex.Message}"); }
                                                    finally { emitIfDone(); }
                                                });
                                            }
                                        }
                                        catch (Exception ex) { Plugin.WriteLog($"HandleDbSearch sr[{idx}] error: {ex.Message}"); }
                                        finally { if (!delegatedUid) emitIfDone(); }
                                    });
                                }
                            }
                            catch (Exception ex)
                            {
                                completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                            }
                        });
                };

                try
                {
                    string rootName = $"fm27s_dbsrch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var containerKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                    searchScope.AddRoot(containerKey);

                    var dbttSpan = Il2CppSystem.MemoryExtensions.AsSpan("DatabaseTableType");
                    searchScope.AddRoot(_bindings.Set(ref containerKey, ref dbttSpan, TypedValue.Create((int)tableType), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    if (_cachedMgrRef != null)
                    {
                        var hSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref hSpan, TypedValue.Create(_cachedMgrRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                    if (_cachedTeamRef != null)
                    {
                        var tSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref tSpan, TypedValue.Create(_cachedTeamRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }
                    if (_cachedClubRef != null)
                    {
                        var cSpan = Il2CppSystem.MemoryExtensions.AsSpan("club");
                        searchScope.AddRoot(_bindings.Set(ref containerKey, ref cSpan, TypedValue.Create(_cachedClubRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default));
                    }

                    var targetSpan = Il2CppSystem.MemoryExtensions.AsSpan("target");
                    var targetKey = _bindings.Set(ref containerKey, ref targetSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(targetKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref targetKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 180 : 80);
                        var next = RunDelayed(waitAfter, readResults);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });

                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref targetKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleDbSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null); } catch { }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                        {
                            if (!string.IsNullOrEmpty(q) && DbTableTypeHelper.TryGetFallbackWaveScanLimit(tableType, out int fbMax))
                            {
                                try { searchScope.Dispose(_bindings); } catch { }
                                RunBoundedDbTableWaveScan(tableType, q, limit, fbMax, isCancelled, onDone);
                                return;
                            }
                            completeWithCleanup($"{{\"ok\":false,\"error\":\"game.Search Name property could not be bound\",\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        }
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":{MiniJson.Num(tableType)},\"count\":0,\"results\":[]}}");
                        return;
                    }

                    maxTimer = RunDelayed(2500, readResults);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            }, searchScope);
        }

        private void RunNativeTeamSearchInternal(string q, int limit, Func<bool> isCancelled, Action<string> onDone)
        {
            var searchScope = new BindingScope();
            Action<string> completeWithCleanup = json =>
            {
                try { searchScope.Dispose(_bindings); } catch { }
                onDone(json);
            };

            BindPathAsync("game.Search", 450, true, (_, stv) =>
            {
                if (isCancelled != null && isCancelled())
                {
                    completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}}");
                    return;
                }

                var searchRef = stv?.Get()?.TryCast<InteropReference>();
                if (searchRef == null)
                {
                    completeWithCleanup("{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"tableType\":24,\"count\":0,\"results\":[]}");
                    return;
                }

                int phaseDone = 0;
                int sawSearchingFalse = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;
                Bindings.Key nameKey = default;
                bool hasNameKey = false;

                Action readClubs = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    if (isCancelled != null && isCancelled())
                    {
                        completeWithCleanup($"{{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}}");
                        return;
                    }

                    // Keep searchScope ALIVE while reading Clubs and resolving team rows!
                    BindObjProps(searchRef, new List<string> { "Clubs" }, 500, false, (bVals, __) =>
                    {
                        try
                        {
                            var list = bVals.GetValueOrDefault("Clubs")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            if (list == null || list.Count == 0)
                            {
                                if (!string.IsNullOrEmpty(q))
                                {
                                    try { searchScope.Dispose(_bindings); } catch { }
                                    RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                                    return;
                                }
                                completeWithCleanup($"{{\"ok\":true,\"tableType\":24,\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
                                return;
                            }

                            int take = Math.Min(list.Count, limit);
                            var resultJsons = new string[take];
                            int rem = take;

                            Action emitIfDone = () =>
                            {
                                if (Interlocked.Decrement(ref rem) == 0)
                                {
                                    var valid = resultJsons.Where(x => x != null).ToList();
                                    if (valid.Count == 0 && !string.IsNullOrEmpty(q))
                                    {
                                        try { searchScope.Dispose(_bindings); } catch { }
                                        RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                                        return;
                                    }
                                    completeWithCleanup($"{{\"ok\":true,\"tableType\":24,\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
                                }
                            };

                            for (int i = 0; i < take; i++)
                            {
                                int idx = i;
                                var srRef = list[i]?.Get()?.TryCast<InteropReference>();
                                if (srRef == null) { emitIfDone(); continue; }

                                BindObjProps(srRef, new List<string> { "Name", "RowData" }, 350, false, (srVals, ___) =>
                                {
                                    var clubRef = srVals.GetValueOrDefault("RowData")?.Get()?.TryCast<InteropReference>();
                                    string srName = TvToStr(srVals.GetValueOrDefault("Name"));
                                    if (clubRef == null) { emitIfDone(); return; }

                                    BindObjProps(clubRef, new List<string> { "MainTeam", "Name" }, 300, false, (cVals, ____) =>
                                    {
                                        var teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                        if (teamRef == null) { emitIfDone(); return; }

                                        CaptureSaveGuid(teamRef);
                                        int dbIdx = TryExtractDbIndex(teamRef, out int _, out int extractedIdx) ? extractedIdx : -1;
                                        BindObjProps(teamRef, new List<string> { "UniqueId", "Name" }, 250, false, (tVals, _____) =>
                                        {
                                            try
                                            {
                                                long uid = TvToLong(tVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                string tName = TvToStr(tVals.GetValueOrDefault("Name"));
                                                if (string.IsNullOrEmpty(tName)) tName = !string.IsNullOrEmpty(srName) ? srName : TvToStr(cVals.GetValueOrDefault("Name"));
                                                string refKey = DbTableTypeHelper.BuildDbRecordRefKey((int)DatabaseTableType.Team, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                                CacheEntity(refKey, teamRef);
                                                resultJsons[idx] = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(tName)},\"tableType\":24,\"dbIndex\":{MiniJson.Num(dbIdx)}}}";
                                            }
                                            catch { }
                                            finally { emitIfDone(); }
                                        });
                                    });
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":24,\"count\":0,\"results\":[]}}");
                        }
                    });
                };

                try
                {
                    string rootName = $"fm27s_tsrch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(rootKey);

                    Bindings.ValueChangedCallback nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                    var relName = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                    nameKey = _bindings.Bind(ref rootKey, ref relName, _ownerToken, nameCb);
                    hasNameKey = true;
                    searchScope.AddHandle(nameKey, nameCb);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (!TvToBool(v))
                        {
                            Volatile.Write(ref sawSearchingFalse, 1);
                            var prevF = Interlocked.Exchange(ref settleTimer, null);
                            if (prevF != null) prevF.Cancelled = true;
                            return;
                        }
                        long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                        int waitAfter = Volatile.Read(ref sawSearchingFalse) != 0
                            ? 60
                            : (elapsedMs < 80 ? 180 : 80);
                        var next = RunDelayed(waitAfter, readClubs);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                    });
                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref rootKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleTeamSearch bind Name/SearchIsFinished warning: " + ex.Message);
                }

                try { _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null); } catch { }
                if (hasNameKey)
                {
                    try
                    {
                        var resetKey = nameKey;
                        _bindings.Set(ref resetKey, TypedValue.Create(""), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch { }
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    if (isCancelled != null && isCancelled())
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup("{\"ok\":false,\"error\":\"Search cancelled\",\"tableType\":24,\"count\":0,\"results\":[]}");
                        return;
                    }
                    if (!hasNameKey)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                        {
                            try { searchScope.Dispose(_bindings); } catch { }
                            RunBoundedDbTableWaveScan((int)DatabaseTableType.Team, q, limit, 1200, isCancelled, onDone);
                        }
                        return;
                    }
                    try
                    {
                        Volatile.Write(ref sawSearchingFalse, 0);
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        var qk = nameKey;
                        _bindings.Set(ref qk, TypedValue.Create(q), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    }
                    catch (Exception ex)
                    {
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                            completeWithCleanup($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"tableType\":24,\"count\":0,\"results\":[]}}");
                        return;
                    }
                    maxTimer = RunDelayed(2500, readClubs);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            }, searchScope);
        }

        private void RunBoundedDbTableWaveScan(int tableType, string q, int limit, int maxScan, Func<bool> isCancelled, Action<string> onDone)
        {
            const int WaveSize = 64;
            int targetSaveGen = Volatile.Read(ref _saveGeneration);
            var matched = new List<string>(limit);
            int emptyWavesInARow = 0;
            var props = new List<string> { "UniqueId", "Name" };

            Action finish = () =>
            {
                onDone($"{{\"ok\":true,\"tableType\":{MiniJson.Num(tableType)},\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(matched.Count)},\"results\":[{string.Join(",", matched)}]}}");
            };

            Action<int> runWave = null;
            runWave = waveStart =>
            {
                if (Volatile.Read(ref _saveGeneration) != targetSaveGen
                    || (isCancelled != null && isCancelled())
                    || matched.Count >= limit
                    || waveStart >= maxScan
                    || emptyWavesInARow >= 2)
                {
                    finish();
                    return;
                }

                int waveEnd = Math.Min(maxScan, waveStart + WaveSize);
                int waveCount = waveEnd - waveStart;
                var waveEntries = new (int dbIdx, long uid, string name, InteropReference iref)[waveCount];
                int waveRem = waveCount;
                int validInWave = 0;

                Action waveItemDone = () =>
                {
                    if (Interlocked.Decrement(ref waveRem) == 0)
                    {
                        if (Volatile.Read(ref validInWave) == 0)
                            emptyWavesInARow++;
                        else
                            emptyWavesInARow = 0;

                        for (int k = 0; k < waveEntries.Length && matched.Count < limit; k++)
                        {
                            var e = waveEntries[k];
                            if (e.iref == null || string.IsNullOrEmpty(e.name)) continue;
                            bool ok = string.IsNullOrEmpty(q)
                                || e.name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0
                                || (e.uid > 0 && e.uid.ToString(CultureInfo.InvariantCulture).Contains(q))
                                || e.dbIdx.ToString(CultureInfo.InvariantCulture) == q;
                            if (!ok) continue;

                            string refKey = DbTableTypeHelper.BuildDbRecordRefKey(tableType, e.uid, e.dbIdx);
                            CacheEntity(refKey, e.iref);
                            matched.Add($"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(e.uid)},\"name\":{MiniJson.Esc(e.name)},\"tableType\":{MiniJson.Num(tableType)},\"dbIndex\":{MiniJson.Num(e.dbIdx)}}}");
                        }

                        runWave(waveEnd);
                    }
                };

                for (int i = 0; i < waveCount; i++)
                {
                    int slot = i;
                    int dbIdx = waveStart + i;
                    InteropReference r;
                    try { r = CreateDbRecordRef(tableType, dbIdx); }
                    catch { waveItemDone(); continue; }

                    BindObjProps(r, props, 320, false, (vals, _) =>
                    {
                        try
                        {
                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                            if (!string.IsNullOrEmpty(name))
                            {
                                Interlocked.Increment(ref validInWave);
                                waveEntries[slot] = (dbIdx, uid, name, r);
                            }
                        }
                        catch { }
                        finally { waveItemDone(); }
                    });
                }
            };

            runWave(0);
        }

        // ==================== Entity Resolution ====================
        private void ResolveEntity(string target, string refKey, Action<InteropReference, string> onResolved)
        {
            if (!string.IsNullOrWhiteSpace(refKey))
            {
                string key = refKey.Trim();
                if (_entityCache.TryGetValue(key, out var cached) && cached != null)
                {
                    onResolved(cached, null);
                    return;
                }

                if (RefKeyHelper.TryParseDbRefKey(key, out var dbCat, out int dbIdx, out long expectedUid))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        InteropReference reconstructed;
                        try
                        {
                            reconstructed = CreateDbRef(dbCat, dbIdx);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct entity '{key}': {ex.Message}");
                            return;
                        }

                        if (expectedUid > 0)
                        {
                            BindObjProps(reconstructed, new List<string> { "UniqueId" }, 400, false, (vals, _) =>
                            {
                                try
                                {
                                    long actualUid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    if (actualUid != expectedUid)
                                    {
                                        onResolved(null, $"Entity UID mismatch for '{key}': expected {MiniJson.Num(expectedUid)}, got {MiniJson.Num(actualUid)}");
                                        return;
                                    }
                                    CacheEntity(key, reconstructed);
                                    onResolved(reconstructed, null);
                                }
                                catch (Exception ex)
                                {
                                    onResolved(null, $"Failed to verify entity '{key}': {ex.Message}");
                                }
                            });
                            return;
                        }

                        CacheEntity(key, reconstructed);
                        onResolved(reconstructed, null);
                    }, guidErr =>
                    {
                        onResolved(null, guidErr);
                    });
                    return;
                }

                // Legacy c_<uid> / p_<uid> fallback (cached OR cold-start on-demand resolution!)
                if (RefKeyHelper.TryParseLegacyUidRefKey(key, out var legacyCat, out long legacyUid))
                {
                    ResolveLegacyUidEntity(key, legacyCat, legacyUid, onResolved);
                    return;
                }

                // Generic dbr_<tableType>_<dbIdx> reconstruction
                if (DbTableTypeHelper.TryParseGenericDbRefKey(key, out int genTt, out int genIdx))
                {
                    EnsureSaveGuidThen(() =>
                    {
                        try
                        {
                            var r = CreateDbRecordRef(genTt, genIdx);
                            CacheEntity(key, r);
                            onResolved(r, null);
                        }
                        catch (Exception ex)
                        {
                            onResolved(null, $"Failed to reconstruct record '{key}': {ex.Message}");
                        }
                    }, guidErr => onResolved(null, guidErr));
                    return;
                }

                onResolved(null, $"Entity refKey not found in cache: '{key}'");
                return;
            }

            string t = (target ?? "club").Trim().ToLowerInvariant();
            string path;
            switch (t)
            {
                case "game": path = "game"; break;
                case "application": path = "application"; break;
                case "manager": path = "game.GameCurrentManager"; break;
                case "captain": path = "game.GameCurrentManager.Team.Captain"; break;
                case "viewed": path = "IGE.IGEObject"; break;
                case "team": path = "game.GameCurrentManager.Team"; break;
                case "club":
                case "":
                    path = "game.GameCurrentManager.ManagedClubTeam.Club";
                    break;
                default:
                    onResolved(null, $"Unknown target '{target}' (and no refKey provided)");
                    return;
            }

            BindPathAsync(path, 450, false, (_, tv) =>
            {
                try
                {
                    var iref = tv?.Get()?.TryCast<InteropReference>();
                    if (iref == null) { onResolved(null, $"Could not resolve entity '{target}'"); return; }
                    CaptureSaveGuid(iref);
                    if (t == "club" || t == "") { _cachedClubRef = iref; CacheEntity("club", iref); }
                    else if (t == "manager") { _cachedMgrRef = iref; CacheEntity("manager", iref); }
                    else if (t == "team") { _cachedTeamRef = iref; }
                    else if (t == "captain") CacheEntity("captain", iref);
                    onResolved(iref, null);
                }
                catch (Exception ex)
                {
                    onResolved(null, $"Failed to resolve entity '{target}': {ex.Message}");
                }
            });
        }

        private void ResolveLegacyUidEntity(string key, EntityCategory legacyCat, long legacyUid, Action<InteropReference, string> onResolved)
        {
            if (legacyCat == EntityCategory.Club)
            {
                if (_cachedClubUid == legacyUid && _entityCache.TryGetValue("club", out var cRef) && cRef != null)
                {
                    CacheEntity(key, cRef);
                    onResolved(cRef, null);
                    return;
                }

                // Cold-start on-demand lookup of ManagedClubTeam.Club
                BindPathAsync("game.GameCurrentManager.ManagedClubTeam.Club", 450, false, (_, ctv) =>
                {
                    var clubRef = ctv?.Get()?.TryCast<InteropReference>();
                    if (clubRef == null)
                    {
                        onResolved(null, $"Entity refKey not found in cache: '{key}'");
                        return;
                    }
                    CaptureSaveGuid(clubRef);
                    CacheEntity("club", clubRef);
                    BindObjProps(clubRef, new List<string> { "UniqueId" }, 350, false, (vals, __) =>
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        if (uid > 0) _cachedClubUid = uid;
                        if (uid == legacyUid)
                        {
                            CacheEntity(key, clubRef);
                            onResolved(clubRef, null);
                        }
                        else
                        {
                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                        }
                    });
                });
                return;
            }

            if (legacyCat == EntityCategory.Person)
            {
                if (_cachedManagerUid == legacyUid && _entityCache.TryGetValue("manager", out var mRef) && mRef != null)
                {
                    CacheEntity(key, mRef);
                    onResolved(mRef, null);
                    return;
                }
                if (_cachedCaptainUid == legacyUid && _entityCache.TryGetValue("captain", out var capRef) && capRef != null)
                {
                    CacheEntity(key, capRef);
                    onResolved(capRef, null);
                    return;
                }

                // Cold-start on-demand lookup: GameCurrentManager + Team.Players (with [human] context!)
                EnsureContextRefsThen(() =>
                {
                    InteropReference mgrObj = _cachedMgrRef;
                    Action<Il2CppSystem.Collections.Generic.List<TypedValue>> probeCandidates = playersList =>
                    {
                        var candidates = new List<(string alias, InteropReference iref)>();
                        if (mgrObj != null) candidates.Add(("manager", mgrObj));
                        if (playersList != null)
                        {
                            for (int i = 0; i < playersList.Count; i++)
                            {
                                var pr = playersList[i]?.Get()?.TryCast<InteropReference>();
                                if (pr != null) candidates.Add((null, pr));
                            }
                        }

                        if (candidates.Count == 0)
                        {
                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                            return;
                        }

                        int probeRem = candidates.Count;
                        InteropReference matched = null;
                        for (int i = 0; i < candidates.Count; i++)
                        {
                            var pair = candidates[i];
                            CaptureSaveGuid(pair.iref);
                            BindObjProps(pair.iref, new List<string> { "UniqueId" }, 350, false, (vals, _) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    if (uid > 0)
                                    {
                                        if (pair.alias == "manager")
                                        {
                                            _cachedManagerUid = uid;
                                            CacheEntity("manager", pair.iref);
                                        }
                                        CacheEntity($"p_{MiniJson.Num(uid)}", pair.iref);
                                        int dbIdx = ExtractCategoryDbIndex(pair.iref, EntityCategory.Person);
                                        if (dbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx), pair.iref);
                                    }
                                    if (uid == legacyUid)
                                        Interlocked.CompareExchange(ref matched, pair.iref, null);
                                }
                                finally
                                {
                                    if (Interlocked.Decrement(ref probeRem) == 0)
                                    {
                                        if (matched != null)
                                        {
                                            CacheEntity(key, matched);
                                            onResolved(matched, null);
                                        }
                                        else
                                        {
                                            onResolved(null, $"Entity refKey not found in cache: '{key}'");
                                        }
                                    }
                                }
                            });
                        }
                    };

                    if (_cachedTeamRef != null)
                    {
                        BindObjPropsWithContext(_cachedTeamRef, new List<string> { "Players" }, 450, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (tVals, _) =>
                        {
                            Il2CppSystem.Collections.Generic.List<TypedValue> playersList = null;
                            try { playersList = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                            probeCandidates(playersList);
                        });
                    }
                    else
                    {
                        probeCandidates(null);
                    }
                });
                return;
            }

            onResolved(null, $"Entity refKey not found in cache: '{key}'");
        }

        private List<EditorFieldReference> ExtractRefList(TypedValue tv)
        {
            var result = new List<EditorFieldReference>();
            var list = tv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
            if (list == null) return result;
            for (int i = 0; i < list.Count; i++)
            {
                try
                {
                    var r = list[i]?.Get()?.TryCast<EditorFieldReference>();
                    if (r != null) result.Add(r);
                }
                catch { }
            }
            return result;
        }

        // ==================== /api/entity (Atomic Session + Minimal Pinning) ====================
        private void HandleLoadEntity(string target, string refKey, string sectionFilter, Func<bool> isCallerCancelled, Action<string> onDone)
        {
            Action run = () =>
            {
                int completed = 0;
                DelayedTask watchdog = null;
                EntitySession inFlightSession = null;

                Action<string> finishOnce = res =>
                {
                    if (Interlocked.Exchange(ref completed, 1) != 0) return;
                    var wd = Interlocked.Exchange(ref watchdog, null);
                    if (wd != null) wd.Cancelled = true;

                    // If session was NOT committed (failed/aborted/timed out), dispose it cleanly without touching active sessions
                    var uncommitted = Interlocked.Exchange(ref inFlightSession, null);
                    if (uncommitted != null)
                        uncommitted.Dispose(_bindings, _fieldMap, _tableMap, _rowMap);

                    try { onDone(res); }
                    catch (Exception ex) { Plugin.WriteLog("HandleLoadEntity onDone error: " + ex); }

                    if (_entityLoadQueue.Count > 0)
                    {
                        var next = _entityLoadQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _entityLoadBusy = false;
                    }
                };

                // Skip immediately if caller already timed out while waiting in queue!
                if (isCallerCancelled != null && isCallerCancelled())
                {
                    finishOnce("{\"error\":\"Request cancelled\"}");
                    return;
                }

                Func<bool> isAborted = () => Volatile.Read(ref completed) != 0 || (isCallerCancelled != null && isCallerCancelled());

                watchdog = RunDelayed(EntityLoadWatchdogMs, () =>
                {
                    if (Volatile.Read(ref completed) != 0) return;
                    Plugin.WriteLog($"HandleLoadEntity watchdog timeout ({EntityLoadWatchdogMs}ms) for target='{target}' refKey='{refKey}'");
                    finishOnce("{\"error\":\"Entity load timed out\"}");
                });

                try
                {
                    HandleLoadEntityInternal(
                        target,
                        refKey,
                        sectionFilter,
                        isAborted,
                        sess => Interlocked.Exchange(ref inFlightSession, sess),
                        committedSess => Interlocked.CompareExchange(ref inFlightSession, null, committedSess),
                        res => finishOnce(res));
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleLoadEntityInternal exception: " + ex);
                    finishOnce($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            };

            if (_entityLoadBusy)
            {
                _entityLoadQueue.Enqueue(run);
            }
            else
            {
                _entityLoadBusy = true;
                run();
            }
        }

        private void HandleLoadEntityInternal(
            string target,
            string refKey,
            string sectionFilter,
            Func<bool> isAborted,
            Action<EntitySession> onSessionCreated,
            Action<EntitySession> onSessionCommitted,
            Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }

            int loadSaveGen = Volatile.Read(ref _saveGeneration);
            long expectedUid = 0;
            if (!string.IsNullOrWhiteSpace(refKey))
                RefKeyHelper.TryParseDbRefKey(refKey.Trim(), out _, out _, out expectedUid);

            ResolveEntity(target, refKey, (rawOwnerRef, rErr) =>
            {
                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                if (rawOwnerRef == null) { onDone($"{{\"error\":{MiniJson.Esc(rErr)}}}"); return; }
                if (Volatile.Read(ref _saveGeneration) != loadSaveGen)
                {
                    onDone("{\"error\":\"Save changed during entity load\"}");
                    return;
                }

                // [H-5] Auto-unwrap TeamReference -> Club (or Nation) before accessing .Editor!
                UnwrapTeamRefIfNeeded(rawOwnerRef, ownerRef =>
                {
                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                    if (ownerRef == null) { onDone("{\"error\":\"Could not resolve entity reference\"}"); return; }

                    EntityCategory cat = DetectEntityCategory(ownerRef);
                    List<string> metaProps;
                    switch (cat)
                    {
                        case EntityCategory.Club:
                            metaProps = new List<string> { "UniqueId", "Name", "Reputation", "OverallBalance", "TransferBudget", "WageBudget", "Editor" };
                            break;
                        case EntityCategory.Competition:
                        case EntityCategory.NationalTeam:
                            metaProps = new List<string> { "UniqueId", "Name", "Reputation", "Editor" };
                            break;
                        case EntityCategory.Nation:
                            // [HIGH-5] NationReference does NOT accept "Reputation"
                            metaProps = new List<string> { "UniqueId", "Name", "Editor" };
                            break;
                        case EntityCategory.Person:
                            metaProps = new List<string> { "UniqueId", "Name", "NameSortOrder", "PlayerCurrentAbility", "PlayerPotentialAbility", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility", "Height", "SquadNumber", "Editor" };
                            break;
                        default:
                            metaProps = new List<string> { "UniqueId", "Name", "Editor" };
                            break;
                    }

                    // [v5.1.0] Create session & BindingScope BEFORE binding ownerRef.Editor so
                    // ownerRef.Editor -> editorRef.*Sections -> secRef.Fields stay continuously pinned
                    // in session.Scope (preventing FM27's C++ reactive IGE engine from tearing down
                    // EditorObject and resetting leaf fields to 0/1/1946-05-14/null) with ZERO leaks!
                    long sessionId = Interlocked.Increment(ref _entitySessionCounter);
                    string pid = SafePersistentId(ownerRef);
                    string initialCanonicalId = !string.IsNullOrEmpty(pid) ? $"pid:{pid}" : $"session:{MiniJson.Num(sessionId)}";
                    var scope = new BindingScope();
                    var session = new EntitySession(sessionId, initialCanonicalId, scope)
                    {
                        OwnerRef = ownerRef
                    };
                    onSessionCreated(session);

                    BindObjProps(ownerRef, metaProps, 550, true, (metaVals, _) =>
                    {
                        if (isAborted() || session.IsDisposed) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                        try
                        {
                            if (Volatile.Read(ref _saveGeneration) != loadSaveGen)
                            {
                                onDone("{\"error\":\"Save changed during entity load\"}");
                                return;
                            }

                            long uid = TvToLong(metaVals.GetValueOrDefault("UniqueId")) ?? 0;
                            if (expectedUid > 0 && uid > 0 && uid != expectedUid)
                            {
                                onDone($"{{\"error\":{MiniJson.Esc($"Entity UID mismatch: expected {MiniJson.Num(expectedUid)}, loaded {MiniJson.Num(uid)}")}}}");
                                return;
                            }

                            EditorReference editorRef = null;
                            try
                            {
                                editorRef = metaVals.TryGetValue("Editor", out var edTv) ? edTv?.Get()?.TryCast<EditorReference>() : null;
                            }
                            catch { }

                            if (editorRef == null)
                            {
                                onDone("{\"error\":\"EditorReference not available for this entity\"}");
                                return;
                            }

                            session.EditorRef = editorRef;

                            // Refine CanonicalId once UID is known (session remains uncommitted until EmitEntityJson!)
                            if (uid > 0)
                                session.CanonicalId = $"{RefKeyHelper.CategoryKindString(cat)}:{MiniJson.Num(uid)}";

                            try
                            {
                                _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, editorRef, TypedValue.Create((uint)EditorMode.AllSections));
                            }
                            catch (Exception ex) { Plugin.WriteLog("RefreshIgeProperties warning: " + ex.Message); }

                            RunDelayed(300, () =>
                            {
                                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                try
                                {
                                    if (session.IsDisposed || Volatile.Read(ref _saveGeneration) != loadSaveGen)
                                    {
                                        onDone("{\"error\":\"Entity session expired during load\"}");
                                        return;
                                    }

                                    var secProps = new List<string>();
                                    string sf = (sectionFilter ?? "all").Trim().ToLowerInvariant();
                                    if (cat == EntityCategory.Person)
                                    {
                                        long pca = TvToLong(metaVals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                        long ppa = TvToLong(metaVals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                        bool isPlayer = IsPlayerAbilities(pca, ppa);
                                        if (sf == "attributes") secProps.Add("PlayerAttributeSections");
                                        else if (sf == "staff") secProps.Add("StaffDetailsSections");
                                        else if (sf == "contract") secProps.Add("ClubContractSections");
                                        else if (sf == "nation_contract") secProps.Add("NationContractSections");
                                        else if (sf == "details")
                                        {
                                            secProps.Add("Sections");
                                            secProps.Add("NationContractSections");
                                        }
                                        else
                                        {
                                            if (isPlayer)
                                            {
                                                secProps.Add("PlayerAttributeSections");
                                                secProps.Add("ClubContractSections");
                                                secProps.Add("NationContractSections");
                                                secProps.Add("Sections");
                                            }
                                            else
                                            {
                                                secProps.Add("StaffDetailsSections");
                                                secProps.Add("NationContractSections");
                                                secProps.Add("Sections");
                                            }
                                        }
                                    }
                                    else
                                    {
                                        secProps.Add("Sections");
                                    }

                                    bool multiGroup = secProps.Count > 1;

                                    // [v5.1.0] Keep editorRef.*Sections pinned in session.Scope so FM27's C++ EditorObject stays live!
                                    BindObjProps(editorRef, secProps, 600, true, (edVals, __) =>
                                    {
                                        if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                        if (session.IsDisposed || Volatile.Read(ref _saveGeneration) != loadSaveGen)
                                        {
                                            onDone("{\"error\":\"Entity session expired during load\"}");
                                            return;
                                        }

                                        try
                                        {
                                            var allRecords = new ConcurrentBag<FieldRecord>();
                                            var allTables = new ConcurrentBag<TableRecord>();
                                            var workItems = new List<(string groupName, List<EditorFieldReference> topList)>();

                                            foreach (var sp in secProps)
                                            {
                                                var rawList = edVals.TryGetValue(sp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                                                if (rawList.Count > 0)
                                                    workItems.Add((sp, rawList));
                                            }

                                            if (workItems.Count == 0)
                                            {
                                                EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, allTables, isAborted, onSessionCommitted, onDone);
                                                return;
                                            }

                                            int workRem = workItems.Count;
                                            Action finalizeAndEmit = () =>
                                            {
                                                if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                                try
                                                {
                                                    EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, allTables, isAborted, onSessionCommitted, onDone);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog("EmitEntityJson error: " + ex);
                                                    onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                                }
                                            };

                                            Action workDone = () =>
                                            {
                                                if (Interlocked.Decrement(ref workRem) == 0)
                                                {
                                                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }

                                                    // [v6.0.7] Detect Human Manager FM27-locked zero attributes in StaffDetailsSections
                                                    // (e.g., Negotiating, TacticalKnowledge, Physiotherapy, SportsScience have value=0 while MinValue=1..20).
                                                    string ownerPid = SafePersistentId(ownerRef);
                                                    string mgrPid = _cachedMgrRef != null ? SafePersistentId(_cachedMgrRef) : "";
                                                    bool isHumanManager = cat == EntityCategory.Person
                                                        && (string.Equals((target ?? "").Trim(), "manager", StringComparison.OrdinalIgnoreCase)
                                                            || (uid > 0 && _cachedManagerUid > 0 && uid == _cachedManagerUid)
                                                            || (!string.IsNullOrEmpty(ownerPid) && !string.IsNullOrEmpty(mgrPid)
                                                                && string.Equals(ownerPid, mgrPid, StringComparison.Ordinal)));

                                                    if (isHumanManager && !session.IsDisposed && Volatile.Read(ref _saveGeneration) == loadSaveGen)
                                                    {
                                                        var zeroStaffCandidates = new List<FieldRecord>();
                                                        foreach (var r in allRecords)
                                                        {
                                                            if (r != null
                                                                && !r.IsReadOnly
                                                                && r.FieldRef != null
                                                                && string.Equals(r.SectionGroup, "StaffDetailsSections", StringComparison.Ordinal)
                                                                && r.Kind == "number"
                                                                && WriteRefreshPathHelper.IsZeroNumericString(r.Value))
                                                            {
                                                                zeroStaffCandidates.Add(r);
                                                            }
                                                        }

                                                        if (zeroStaffCandidates.Count > 0)
                                                        {
                                                            int probeRem = zeroStaffCandidates.Count;
                                                            var metaCheckProps = new List<string> { "MinValue", "MaxValue" };
                                                            for (int zi = 0; zi < zeroStaffCandidates.Count; zi++)
                                                            {
                                                                var cand = zeroStaffCandidates[zi];
                                                                BindObjProps(cand.FieldRef, metaCheckProps, 250, false, (mv, ___) =>
                                                                {
                                                                    try
                                                                    {
                                                                        string minStr = TvToStrOrDyn(mv.GetValueOrDefault("MinValue"));
                                                                        string maxStr = TvToStrOrDyn(mv.GetValueOrDefault("MaxValue"));
                                                                        if (WriteRefreshPathHelper.IsLockedZeroField(cand.Value, minStr, maxStr))
                                                                        {
                                                                            cand.IsReadOnly = true;
                                                                            Plugin.WriteLog($"HandleLoadEntity: marked Human Manager locked-zero field '{cand.Name}' readOnly (val={cand.Value}, min={minStr}, max={maxStr})");
                                                                        }
                                                                    }
                                                                    catch { }
                                                                    finally
                                                                    {
                                                                        if (Interlocked.Decrement(ref probeRem) == 0)
                                                                            finalizeAndEmit();
                                                                    }
                                                                });
                                                            }
                                                            return;
                                                        }
                                                    }

                                                    finalizeAndEmit();
                                                }
                                            };

                                            foreach (var work in workItems)
                                            {
                                                try
                                                {
                                                    WalkSectionsCollect(
                                                        work.topList,
                                                        editorRef,
                                                        ownerRef,
                                                        session,
                                                        work.groupName,
                                                        "",
                                                        0,
                                                        4,
                                                        new HashSet<string>(StringComparer.Ordinal),
                                                        allRecords,
                                                        allTables,
                                                        isAborted,
                                                        workDone);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"WalkSectionsCollect dispatch error ({work.groupName}): {ex.Message}");
                                                    workDone();
                                                }
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog("HandleLoadEntityInternal sections error: " + ex);
                                            onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                        }
                                    }, session.Scope, SectionsSettleDebounceMs);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleLoadEntityInternal delayed error: " + ex);
                                    onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleLoadEntityInternal meta error: " + ex);
                            onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    }, session.Scope);
                });
            });
        }

        private void CollectTableSummary(
            EditorFieldReference tableRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string pathLabel,
            string tableName,
            string fieldPid,
            int dbTableType,
            bool isReadOnly,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone)
        {
            if (tableRef == null || tablesBag == null || session.IsDisposed || isAborted())
            {
                onDone();
                return;
            }

            // [v5.1.0] Pin table summary structural props in session.Scope so columns/rows stay alive while session is open
            BindObjProps(tableRef, new List<string> { "AllowSort", "Columns", "Rows" }, 350, true, (tVals, _) =>
            {
                if (session.IsDisposed || isAborted()) { onDone(); return; }
                bool delegatedCols = false;
                try
                {
                    bool allowSort = TvToBool(tVals.GetValueOrDefault("AllowSort"));
                    var rowsList = tVals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                    var colRefs = tVals.TryGetValue("Columns", out var ctv) ? ExtractRefList(ctv) : new List<EditorFieldReference>();

                    long seq = Interlocked.Increment(ref _tableCounter);
                    string tid = $"s{MiniJson.Num(session.SessionId)}_t{MiniJson.Num(seq)}";
                    var rec = new TableRecord
                    {
                        Id = tid,
                        Sequence = seq,
                        SectionGroup = groupName,
                        PathLabel = pathLabel,
                        Name = !string.IsNullOrEmpty(tableName) ? tableName : pathLabel,
                        FieldPersistentId = fieldPid,
                        DbTableType = dbTableType,
                        AllowSort = allowSort,
                        IsReadOnly = isReadOnly,
                        RowCount = rowsList.Count,
                        Columns = new List<string>(),
                        FieldRef = tableRef,
                        EditorRef = editorRef,
                        OwnerRef = ownerRef,
                        OwnerSession = session
                    };

                    if (colRefs.Count == 0)
                    {
                        tablesBag.Add(rec);
                        return;
                    }

                    delegatedCols = true;
                    int cCount = Math.Min(colRefs.Count, 32);
                    var colNames = new string[cCount];
                    int cRem = cCount;
                    for (int ci = 0; ci < cCount; ci++)
                    {
                        int slot = ci;
                        BindObjProps(colRefs[ci], new List<string> { "Name" }, 250, false, (cv, __) =>
                        {
                            try { colNames[slot] = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                            finally
                            {
                                if (Interlocked.Decrement(ref cRem) == 0)
                                {
                                    for (int k = 0; k < colNames.Length; k++)
                                    {
                                        if (!string.IsNullOrEmpty(colNames[k]))
                                            rec.Columns.Add(colNames[k]);
                                    }
                                    if (!session.IsDisposed && !isAborted())
                                        tablesBag.Add(rec);
                                    onDone();
                                }
                            }
                        });
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog($"CollectTableSummary('{tableName}') error: {ex.Message}");
                }
                finally
                {
                    if (!delegatedCols) onDone();
                }
            }, session.Scope);
        }

        private void WalkSectionsCollect(
            List<EditorFieldReference> sections,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string pathPrefix,
            int depth,
            int maxDepth,
            HashSet<string> ancestorSectionIds,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone,
            SectionTreeHop[] parentHops = null,
            string hopListProp = null)
        {
            if (sections == null || sections.Count == 0 || session.IsDisposed || isAborted())
            {
                onDone();
                return;
            }

            string curHopProp = !string.IsNullOrEmpty(hopListProp) ? hopListProp : groupName;
            var sectionsToWalk = new List<(EditorFieldReference secRef, string spid, int rawIdx)>(sections.Count);
            for (int i = 0; i < sections.Count; i++)
            {
                var secRef = sections[i];
                if (secRef == null) continue;
                string spid = SafePersistentId(secRef);
                if (!string.IsNullOrEmpty(spid) && ancestorSectionIds.Contains(spid))
                    continue;
                sectionsToWalk.Add((secRef, spid, i));
            }

            if (sectionsToWalk.Count == 0)
            {
                onDone();
                return;
            }

            int rem = sectionsToWalk.Count;
            Action sectionDone = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0) onDone();
            };

            for (int i = 0; i < sectionsToWalk.Count; i++)
            {
                var secRef = sectionsToWalk[i].secRef;
                string spid = sectionsToWalk[i].spid;
                int rawSecIdx = sectionsToWalk[i].rawIdx;
                int parentLen = parentHops != null ? parentHops.Length : 0;
                var curHops = new SectionTreeHop[parentLen + 1];
                if (parentLen > 0) Array.Copy(parentHops, curHops, parentLen);
                curHops[parentLen] = new SectionTreeHop { ListProp = curHopProp, Index = rawSecIdx };

                try
                {
                    // [v5.1.0] Pin section structural properties in session.Scope so FM27's C++ reactive tree
                    // does not reset child EditorFieldReference leaves before BindLeafField reads/writes them!
                    BindObjProps(secRef, new List<string> { "Name", "Fields", "Sections", "SegmentedSections", "EditorSection", "Type", "DatabaseTableType", "IsReadOnly" }, 450, true, (vals, _) =>
                    {
                        bool sectionDelegated = false;
                        try
                        {
                            if (session.IsDisposed || isAborted()) return;

                            int? secEditorMode = TvToEditorMode(vals.GetValueOrDefault("EditorSection"));
                            var secTypeTv = vals.GetValueOrDefault("Type");
                            int? secFieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(secTypeTv), TvToStr(secTypeTv));
                            if (KitTableExclusionHelper.IsExcludedKitField(secFieldType, secEditorMode))
                                return;

                            string secName = TvToStr(vals.GetValueOrDefault("Name"));
                            string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                            // If this section node itself is an editable IGE list table (Type == 2), register as TableRecord!
                            if (secFieldType == KitTableExclusionHelper.FieldTypeList)
                            {
                                if (tablesBag != null && KitTableExclusionHelper.IsEditableTableField(secFieldType, secEditorMode, pathPrefix, secName))
                                {
                                    int secDbtt = TvToDbTableType(vals.GetValueOrDefault("DatabaseTableType"));
                                    bool secRo = TvToBool(vals.GetValueOrDefault("IsReadOnly"));
                                    sectionDelegated = true;
                                    CollectTableSummary(secRef, editorRef, ownerRef, session, groupName, curPath, secName, spid, secDbtt, secRo, tablesBag, isAborted, sectionDone);
                                }
                                return;
                            }

                            var fields = vals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                            var subSecs = vals.TryGetValue("Sections", out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                            var segSecs = vals.TryGetValue("SegmentedSections", out var sgtv) ? ExtractRefList(sgtv) : new List<EditorFieldReference>();

                            int maxLeaves = Math.Min(fields.Count, MaxLeavesPerSection);
                            var leavesToBind = new List<(EditorFieldReference fRef, string pid, int rawLeafIdx)>(maxLeaves);
                            for (int j = 0; j < maxLeaves; j++)
                            {
                                var fRef = fields[j];
                                if (fRef == null) continue;
                                leavesToBind.Add((fRef, SafePersistentId(fRef), j));
                            }

                            bool doLeaves = leavesToBind.Count > 0;
                            bool doSubSecs = subSecs.Count > 0 && depth < maxDepth;
                            bool doSegSecs = segSecs.Count > 0 && depth < maxDepth;
                            int branches = (doLeaves ? 1 : 0) + (doSubSecs ? 1 : 0) + (doSegSecs ? 1 : 0);

                            if (branches == 0) return;

                            sectionDelegated = true;
                            Action branchDone = () =>
                            {
                                if (Interlocked.Decrement(ref branches) == 0)
                                    sectionDone();
                            };

                            if (doLeaves)
                            {
                                int lRem = leavesToBind.Count;
                                Action leafDone = () =>
                                {
                                    if (Interlocked.Decrement(ref lRem) == 0) branchDone();
                                };

                                for (int j = 0; j < leavesToBind.Count; j++)
                                {
                                    var fRef = leavesToBind[j].fRef;
                                    string fPid = leavesToBind[j].pid;
                                    int rawLeafIdx = leavesToBind[j].rawLeafIdx;
                                    try
                                    {
                                        BindLeafField(fRef, editorRef, ownerRef, session, groupName, curPath, fPid, secEditorMode, bag, tablesBag, isAborted, leafDone, null, curHops, rawLeafIdx);
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("WalkSectionsCollect leaf dispatch error: " + ex.Message);
                                        leafDone();
                                    }
                                }
                            }

                            if (doSubSecs)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkSectionsCollect(subSecs, editorRef, ownerRef, session, groupName, curPath, depth + 1, maxDepth, childAncestors, bag, tablesBag, isAborted, branchDone, curHops, "Sections");
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("WalkSectionsCollect subSecs dispatch error: " + ex.Message);
                                    branchDone();
                                }
                            }

                            if (doSegSecs)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkSectionsCollect(segSecs, editorRef, ownerRef, session, groupName, curPath, depth + 1, maxDepth, childAncestors, bag, tablesBag, isAborted, branchDone, curHops, "SegmentedSections");
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("WalkSectionsCollect segSecs dispatch error: " + ex.Message);
                                    branchDone();
                                }
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("WalkSectionsCollect section error: " + ex.Message);
                        }
                        finally
                        {
                            if (!sectionDelegated) sectionDone();
                        }
                    }, session.Scope);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("WalkSectionsCollect section dispatch error: " + ex.Message);
                    sectionDone();
                }
            }
        }

        private void ClassifyLeafTypedValue(FieldRecord rec, TypedValue pv, bool isDynamicRef, TypedValue innerDisplayTv)
        {
            rec.IsDynamicRef = isDynamicRef;

            if (pv == null || pv.IsNull)
            {
                rec.Kind = isDynamicRef ? "ref" : "null";
                rec.Value = "";
                rec.DisplayValue = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                return;
            }

            NumericTypedValue ntv = null;
            try { ntv = pv.TryCast<NumericTypedValue>(); } catch { }

            if (ntv != null)
            {
                rec.Kind = isDynamicRef ? "cash" : "number";
                rec.NumericTypeName = pv.DataType != null ? (pv.DataType.Name ?? "") : "";
                try { rec.NumericKindName = ntv.Value.Kind.ToString(); } catch { rec.NumericKindName = ""; }
                rec.Value = TvToStr(pv);
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            string dtName = "";
            try { dtName = pv.DataType != null ? (pv.DataType.Name ?? "") : ""; } catch { }

            if (dtName == "Boolean")
            {
                rec.Kind = "boolean";
                rec.Value = FormatFieldValue("boolean", pv, "false");
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            if (dtName == "String")
            {
                rec.Kind = "string";
                rec.Value = TvToStr(pv);
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : rec.Value;
                return;
            }

            if (dtName == "GameDate" && TryReadGameDate(pv, out string gdIso))
            {
                rec.Kind = "date";
                rec.DateTypeName = "GameDate";
                rec.Value = gdIso;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : gdIso;
                return;
            }

            if (dtName == "DateTime" && TryReadGameDate(pv, out string dtIso))
            {
                rec.Kind = "date";
                bool isSiCoreDateTime = false;
                try { isSiCoreDateTime = pv.Get()?.TryCast<SI.Core.DateTime>() != null; } catch { }
                rec.DateTypeName = isSiCoreDateTime ? "SI.Core.DateTime" : "GameDate";
                if (isSiCoreDateTime) rec.IsReadOnly = true;
                rec.Value = dtIso;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : dtIso;
                return;
            }

            if (dtName == "Color32" && TryReadColor32(pv, out string hex))
            {
                rec.Kind = "color";
                rec.Value = hex;
                string dv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
                rec.DisplayValue = !string.IsNullOrEmpty(dv) ? dv : hex;
                return;
            }

            rec.Kind = "ref";
            rec.Value = TvToStr(pv);
            string refDv = isDynamicRef ? TvToStr(innerDisplayTv) : "";
            rec.DisplayValue = !string.IsNullOrEmpty(refDv) ? refDv : rec.Value;
        }

        // [H-4 + C-1 + H-2 + v4.0.1 Lazy DisplayString & TargetScope] Minimal-pinning leaf binder
        private void BindLeafField(
            EditorFieldReference fRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string curPath,
            string fPid,
            int? parentEditorSection,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action onDone,
            BindingScope targetScope = null,
            SectionTreeHop[] treeHops = null,
            int leafIndex = -1)
        {
            BindingScope effectiveScope = targetScope ?? session?.Scope;
            if (fRef == null || session == null || session.IsDisposed || effectiveScope == null || effectiveScope.IsDisposed || isAborted() || !EnsureSubsystems(out _))
            {
                onDone();
                return;
            }

            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(fRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"BindLeafField.Set('{rootName}') error: {ex.Message}");
                onDone();
                return;
            }

            // [HIGH-1] Phase 1 strictly binds the 5 core props — DisplayString is bound lazily in Phase 2 ONLY for dbrecord fields!
            const int Phase1PropCount = 5;
            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(Phase1PropCount);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            int propCbCount = 0;
            int phase1Finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Action doneCb = onDone;

            Bindings.Key nameKey = default, roKey = default, propKey = default, typeKey = default, dbttKey = default;
            bool hasNameKey = false, hasRoKey = false, hasPropKey = false, hasTypeKey = false, hasDbttKey = false;
            Bindings.ValueChangedCallback nameCb = null, roCb = null, propCb = null, typeCb = null, dbttCb = null;
            FieldRecord liveRec = null;

            Action cleanupRootAndProp = () =>
            {
                if (hasPropKey && propCb != null)
                {
                    try { var pk = propKey; _bindings.Unbind(ref pk, propCb); } catch { }
                    hasPropKey = false;
                }
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
            };

            Action completeLeaf = () =>
            {
                var cb = Interlocked.Exchange(ref doneCb, null);
                cb?.Invoke();
            };

            Action finishPhase1 = () =>
            {
                if (Interlocked.Exchange(ref phase1Finished, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSettle = Interlocked.Exchange(ref settleTimer, null);
                if (prevSettle != null) prevSettle.Cancelled = true;

                TypedValue nameTv, roTv, pv, typeTv, dbttTv;
                lock (sync)
                {
                    if (!settled.Contains("Name") && hasNameKey)
                    {
                        try { var k = nameKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["Name"] = v; } catch { }
                    }
                    if (!settled.Contains("IsReadOnly") && hasRoKey)
                    {
                        try { var k = roKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["IsReadOnly"] = v; } catch { }
                    }
                    if (!settled.Contains("PropertyValue") && hasPropKey)
                    {
                        try { var k = propKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["PropertyValue"] = v; } catch { }
                    }
                    if (!settled.Contains("Type") && hasTypeKey)
                    {
                        try { var k = typeKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["Type"] = v; } catch { }
                    }
                    if (!settled.Contains("DatabaseTableType") && hasDbttKey)
                    {
                        try { var k = dbttKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) vals["DatabaseTableType"] = v; } catch { }
                    }

                    vals.TryGetValue("Name", out nameTv);
                    vals.TryGetValue("IsReadOnly", out roTv);
                    vals.TryGetValue("PropertyValue", out pv);
                    vals.TryGetValue("Type", out typeTv);
                    vals.TryGetValue("DatabaseTableType", out dbttTv);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                }

                // [H-4] ALWAYS unbind metadata props immediately — ONLY PropertyValue stays pinned if writable!
                if (hasNameKey && nameCb != null) { try { var k = nameKey; _bindings.Unbind(ref k, nameCb); } catch { } hasNameKey = false; nameCb = null; }
                if (hasRoKey && roCb != null) { try { var k = roKey; _bindings.Unbind(ref k, roCb); } catch { } hasRoKey = false; roCb = null; }
                if (hasTypeKey && typeCb != null) { try { var k = typeKey; _bindings.Unbind(ref k, typeCb); } catch { } hasTypeKey = false; typeCb = null; }
                if (hasDbttKey && dbttCb != null) { try { var k = dbttKey; _bindings.Unbind(ref k, dbttCb); } catch { } hasDbttKey = false; dbttCb = null; }

                if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                {
                    cleanupRootAndProp();
                    completeLeaf();
                    return;
                }

                string fName = TvToStr(nameTv);
                bool isRo = TvToBool(roTv);
                int? fieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(typeTv), TvToStr(typeTv));
                int dbTableType = TvToDbTableType(dbttTv);

                // Skip Kit Editor fields explicitly (leave normal Club primary/secondary Color32 Type==16 untouched!)
                if (KitTableExclusionHelper.IsExcludedKitField(fieldType, parentEditorSection))
                {
                    cleanupRootAndProp();
                    completeLeaf();
                    return;
                }

                // Dynamic IGE Table discovery (Type == 2 `list`, excluding Kit tables!)
                if (fieldType == KitTableExclusionHelper.FieldTypeList)
                {
                    cleanupRootAndProp();
                    if (tablesBag != null && KitTableExclusionHelper.IsEditableTableField(fieldType, parentEditorSection, curPath, fName))
                    {
                        CollectTableSummary(fRef, editorRef, ownerRef, session, groupName, curPath, fName, fPid, dbTableType, isRo, tablesBag, isAborted, completeLeaf);
                        return;
                    }
                    completeLeaf();
                    return;
                }

                long seq = Interlocked.Increment(ref _fieldCounter);
                string fid = $"s{MiniJson.Num(session.SessionId)}_f{MiniJson.Num(seq)}";

                var rec = new FieldRecord
                {
                    Id = fid,
                    Sequence = seq,
                    SectionGroup = groupName,
                    PathLabel = curPath,
                    Name = fName,
                    FieldPersistentId = fPid,
                    TreeHops = treeHops,
                    LeafIndex = leafIndex,
                    IsTableCell = targetScope != null,
                    FieldType = fieldType ?? -1,
                    DbTableType = dbTableType,
                    IsReadOnly = isRo,
                    FieldRef = fRef,
                    EditorRef = editorRef,
                    OwnerRef = ownerRef,
                    OwnerSession = session,
                    OwnerScope = effectiveScope,
                    PropKey = propKey,
                    HasPropKey = hasPropKey
                };

                bool isDbRecordField = KitTableExclusionHelper.IsDbRecordLeafField(fieldType, dbTableType, parentEditorSection);
                bool isExplicitDbRecordType = !KitTableExclusionHelper.IsExcludedKitField(fieldType, parentEditorSection)
                    && (fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                        || fieldType == KitTableExclusionHelper.FieldTypeDbTable);

                // [HIGH-1] Lazily resolve DisplayString ONLY when field is actually a DB record leaf
                Action<string, bool> finalizeDbRecord = (fallbackDisp, markAsDbRecord) =>
                {
                    if (markAsDbRecord)
                    {
                        rec.Kind = "dbrecord";
                        rec.DbTableType = dbTableType;
                    }
                    rec.HasPropKey = false;
                    rec.HasRootKey = false;
                    rec.HasInnerValueKey = false;
                    rec.HasInnerDisplayKey = false;

                    if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                    {
                        completeLeaf();
                        return;
                    }

                    BindObjProps(fRef, new List<string> { "DisplayString" }, 250, false, (dv, _) =>
                    {
                        try
                        {
                            if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                                return;
                            string lazyDisp = TvToStr(dv.GetValueOrDefault("DisplayString"));
                            string effDisp = !string.IsNullOrEmpty(lazyDisp) ? lazyDisp : fallbackDisp;
                            rec.DisplayValue = !string.IsNullOrEmpty(effDisp) ? effDisp : "None";
                            rec.Value = string.Equals(rec.DisplayValue, "None", StringComparison.OrdinalIgnoreCase) ? "" : rec.DisplayValue;
                            bag.Add(rec);
                        }
                        catch { }
                        finally
                        {
                            completeLeaf();
                        }
                    });
                };

                bool isDynRef = false;
                DynamicReference dynRef = null;
                if (pv != null && !pv.IsNull)
                {
                    string pvTypeName = "";
                    try { pvTypeName = pv.DataType != null ? (pv.DataType.Name ?? "") : ""; } catch { }
                    if (pvTypeName == "DynamicReference")
                    {
                        isDynRef = true;
                        try { dynRef = pv.Get()?.TryCast<DynamicReference>(); } catch { }
                    }
                }

                if (!isDynRef)
                {
                    ClassifyLeafTypedValue(rec, pv, false, null);

                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "null" || rec.Kind == "ref"
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeRecord
                        || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                        || fieldType == KitTableExclusionHelper.FieldTypeDbTable))
                    {
                        // DB record writes use EventFmxSetDatabaseRecordSearch on rec.FieldRef, so no pinned PropKey needed
                        cleanupRootAndProp();
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.Kind != "dbrecord"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !effectiveScope.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        if (effectiveScope.AddRoot(rootKey) && effectiveScope.AddHandle(propKey, propCb))
                        {
                            rec.RootKey = rootKey;
                            rec.HasRootKey = true;
                            if (rec.Kind == "color") TryBindColorRgbKeys(rec);
                            Volatile.Write(ref liveRec, rec);
                        }
                        else
                        {
                            cleanupRootAndProp();
                            rec.HasPropKey = false;
                            rec.HasRootKey = false;
                        }
                    }
                    else
                    {
                        cleanupRootAndProp();
                        rec.HasPropKey = false;
                        rec.HasRootKey = false;
                    }

                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted())
                        bag.Add(rec);
                    completeLeaf();
                    return;
                }

                // If DynamicReference is actually a DB-Record leaf field (DatabaseTableType != 74 or Type 27/30/31), handle cleanly!
                if ((isDbRecordField || isExplicitDbRecordType) && (fieldType == KitTableExclusionHelper.FieldTypeDbRecord
                    || fieldType == KitTableExclusionHelper.FieldTypeRecord
                    || fieldType == KitTableExclusionHelper.FieldTypeDbRecordList
                    || fieldType == KitTableExclusionHelper.FieldTypeDbTable))
                {
                    cleanupRootAndProp();
                    finalizeDbRecord(TvToStrOrDyn(pv), isDbRecordField);
                    return;
                }

                // [C-1 + MEDIUM-8] DynamicReference: only bind child PropertyValue / DisplayValue keys that actually exist!
                uint pvId = GetCachedPropertyId("PropertyValue");
                uint dvId = GetCachedPropertyId("DisplayValue");
                bool hasPvKey = false;
                bool hasDvKey = false;
                TypedValue directPv = null;
                TypedValue directDv = null;
                if (dynRef != null)
                {
                    try
                    {
                        hasPvKey = pvId != 0 && dynRef.ContainsKey(pvId);
                        hasDvKey = dvId != 0 && dynRef.ContainsKey(dvId);
                        if (hasPvKey) dynRef.TryGetValue(pvId, out directPv);
                        if (hasDvKey) dynRef.TryGetValue(dvId, out directDv);
                    }
                    catch { }
                }

                if (!hasPropKey || (!hasPvKey && !hasDvKey))
                {
                    ClassifyLeafTypedValue(rec, directPv, true, directDv);
                    cleanupRootAndProp();
                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "ref" || rec.Kind == "null"))
                    {
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }
                    rec.HasPropKey = false;
                    rec.HasRootKey = false;
                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted()) bag.Add(rec);
                    completeLeaf();
                    return;
                }

                int childPhaseDone = 0;
                var childSync = new object();
                TypedValue childPvVal = directPv;
                TypedValue childDvVal = directDv;
                // [v5.1.0] Never treat placeholder directPv/directDv (0/-1/1/1946-05-14/""/null) as settled!
                bool childPvSettled = !hasPvKey || (IsSettledValue(directPv) && !IsLikelyLeafPlaceholder(directPv));
                bool childDvSettled = !hasDvKey || (IsSettledValue(directDv) && !IsLikelyLeafPlaceholder(directDv));
                bool childPvDelivered = !hasPvKey;
                bool childDvDelivered = !hasDvKey;
                int childPvCbCount = 0;
                int childDvCbCount = 0;
                DelayedTask childMaxTimer = null;
                DelayedTask childSettleTimer = null;

                Bindings.Key innerPvKey = default, innerDvKey = default;
                bool hasInnerPvKey = false, hasInnerDvKey = false;
                Bindings.ValueChangedCallback innerPvCb = null, innerDvCb = null;

                Action unbindAll = () =>
                {
                    if (hasInnerDvKey && innerDvCb != null)
                    {
                        try { var k = innerDvKey; _bindings.Unbind(ref k, innerDvCb); } catch { }
                        hasInnerDvKey = false;
                    }
                    if (hasInnerPvKey && innerPvCb != null)
                    {
                        try { var k = innerPvKey; _bindings.Unbind(ref k, innerPvCb); } catch { }
                        hasInnerPvKey = false;
                    }
                    cleanupRootAndProp();
                };

                Action finishChildPhase = () =>
                {
                    if (Interlocked.Exchange(ref childPhaseDone, 1) != 0) return;
                    if (childMaxTimer != null) childMaxTimer.Cancelled = true;
                    var prevCs = Interlocked.Exchange(ref childSettleTimer, null);
                    if (prevCs != null) prevCs.Cancelled = true;

                    TypedValue finalPv, finalDv;
                    lock (childSync)
                    {
                        if (!childPvSettled && hasInnerPvKey)
                        {
                            try { var k = innerPvKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) childPvVal = v; } catch { }
                        }
                        if (!childDvSettled && hasInnerDvKey)
                        {
                            try { var k = innerDvKey; var v = _bindings.Get(ref k); if (v != null && !v.IsNull) childDvVal = v; } catch { }
                        }
                        finalPv = childPvVal;
                        finalDv = childDvVal;
                        childPvVal = null;
                        childDvVal = null;
                    }

                    if (session.IsDisposed || effectiveScope.IsDisposed || isAborted())
                    {
                        unbindAll();
                        completeLeaf();
                        return;
                    }

                    ClassifyLeafTypedValue(rec, finalPv, true, finalDv);
                    if ((isDbRecordField || isExplicitDbRecordType) && (rec.Kind == "ref" || rec.Kind == "null"))
                    {
                        unbindAll();
                        finalizeDbRecord(rec.DisplayValue, isDbRecordField);
                        return;
                    }
                    rec.InnerValueKey = innerPvKey;
                    rec.HasInnerValueKey = hasInnerPvKey;
                    rec.InnerDisplayKey = innerDvKey;
                    rec.HasInnerDisplayKey = hasInnerDvKey;

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.Kind != "dbrecord"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !effectiveScope.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        bool registered = effectiveScope.AddRoot(rootKey)
                            && effectiveScope.AddHandle(propKey, propCb)
                            && (!hasInnerPvKey || effectiveScope.AddHandle(innerPvKey, innerPvCb))
                            && (!hasInnerDvKey || effectiveScope.AddHandle(innerDvKey, innerDvCb));
                        if (registered)
                        {
                            rec.RootKey = rootKey;
                            rec.HasRootKey = true;
                            if (rec.Kind == "color") TryBindColorRgbKeys(rec);
                            Volatile.Write(ref liveRec, rec);
                        }
                        else
                        {
                            unbindAll();
                            rec.HasPropKey = false;
                            rec.HasRootKey = false;
                            rec.HasInnerValueKey = false;
                            rec.HasInnerDisplayKey = false;
                        }
                    }
                    else
                    {
                        unbindAll();
                        rec.HasPropKey = false;
                        rec.HasRootKey = false;
                        rec.HasInnerValueKey = false;
                        rec.HasInnerDisplayKey = false;
                    }

                    if (!session.IsDisposed && !effectiveScope.IsDisposed && !isAborted())
                        bag.Add(rec);
                    completeLeaf();
                };

                Action<int> scheduleChildSettle = debounceMs =>
                {
                    if (Volatile.Read(ref childPhaseDone) != 0) return;
                    var next = RunDelayed(debounceMs, finishChildPhase);
                    var prev = Interlocked.Exchange(ref childSettleTimer, next);
                    if (prev != null) prev.Cancelled = true;
                    if (Volatile.Read(ref childPhaseDone) != 0) next.Cancelled = true;
                };

                if (hasPvKey)
                {
                    innerPvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref childPhaseDone) != 0)
                        {
                            // [HIGH-7] Never trigger NotifyChanged() from child echo; only propCb signals real C++ roundtrip!
                            return;
                        }
                        bool baseSettled = IsSettledValue(v);
                        bool likelyPlaceholder = IsLikelyLeafPlaceholder(v);
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childPvDelivered = true;
                            childPvCbCount++;
                            if (v != null && !v.IsNull)
                            {
                                childPvVal = v;
                                childPvSettled = LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, childPvCbCount);
                            }
                            else
                            {
                                childPvSettled = false;
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                    });

                    try
                    {
                        var relPv = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                        innerPvKey = _bindings.Bind(ref propKey, ref relPv, _ownerToken, innerPvCb);
                        hasInnerPvKey = true;
                        var immPv = _bindings.Get(ref innerPvKey);
                        if (immPv != null && !immPv.IsNull)
                        {
                            // [v5.1.0] Do NOT treat synchronous immPv placeholder (-1/0/1/1946-05-14/""/null) as childPvSettled!
                            bool immReal = IsSettledValue(immPv) && !IsLikelyLeafPlaceholder(immPv);
                            lock (childSync)
                            {
                                if (childPvCbCount == 0) childPvVal = immPv;
                                if (immReal) childPvSettled = true;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"BindLeafField child PropertyValue error: {ex.Message}");
                        lock (childSync) { childPvDelivered = true; childPvSettled = true; }
                    }
                }

                if (hasDvKey)
                {
                    innerDvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref childPhaseDone) != 0)
                        {
                            // [HIGH-7] Never trigger NotifyChanged() from child echo; only propCb signals real C++ roundtrip!
                            return;
                        }
                        bool baseSettled = IsSettledValue(v);
                        bool likelyPlaceholder = IsLikelyLeafPlaceholder(v);
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childDvDelivered = true;
                            childDvCbCount++;
                            if (v != null && !v.IsNull)
                            {
                                childDvVal = v;
                                childDvSettled = LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, childDvCbCount);
                            }
                            else
                            {
                                childDvSettled = false;
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                    });

                    try
                    {
                        var relDv = Il2CppSystem.MemoryExtensions.AsSpan("DisplayValue");
                        innerDvKey = _bindings.Bind(ref propKey, ref relDv, _ownerToken, innerDvCb);
                        hasInnerDvKey = true;
                        var immDv = _bindings.Get(ref innerDvKey);
                        if (immDv != null && !immDv.IsNull)
                        {
                            bool immReal = IsSettledValue(immDv) && !IsLikelyLeafPlaceholder(immDv);
                            lock (childSync)
                            {
                                if (childDvCbCount == 0) childDvVal = immDv;
                                if (immReal) childDvSettled = true;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"BindLeafField child DisplayValue error: {ex.Message}");
                        lock (childSync) { childDvDelivered = true; childDvSettled = true; }
                    }
                }

                bool childReadyStrict, childReadyDeliv;
                lock (childSync)
                {
                    childReadyStrict = childPvSettled && childDvSettled;
                    childReadyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                }
                if (!hasInnerPvKey && !hasInnerDvKey)
                {
                    scheduleChildSettle(0);
                }
                else if (childReadyStrict)
                {
                    scheduleChildSettle(SettleDebounceMs);
                }
                else if (childReadyDeliv)
                {
                    scheduleChildSettle(LeafSettleHelper.LeafPlaceholderSettleMs);
                }

                childMaxTimer = RunDelayed(350, finishChildPhase);
                if (Volatile.Read(ref childPhaseDone) != 0) childMaxTimer.Cancelled = true;
            };

            Action<int> schedulePhase1Settle = debounceMs =>
            {
                if (Volatile.Read(ref phase1Finished) != 0) return;
                var next = RunDelayed(debounceMs, finishPhase1);
                var prev = Interlocked.Exchange(ref settleTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref phase1Finished) != 0) next.Cancelled = true;
            };

            Action<string, TypedValue> onPhase1Prop = (p, v) =>
            {
                if (Volatile.Read(ref phase1Finished) != 0) return;
                bool isPropVal = string.Equals(p, "PropertyValue", StringComparison.Ordinal);
                bool baseSettled = IsSettledValue(v);
                bool likelyPlaceholder = isPropVal && IsLikelyLeafPlaceholder(v);
                bool allStrict = false;
                bool allDeliv = false;
                lock (sync)
                {
                    if (Volatile.Read(ref phase1Finished) != 0) return;
                    delivered.Add(p);
                    if (isPropVal) propCbCount++;
                    if (v != null && !v.IsNull)
                    {
                        vals[p] = v;
                        bool shouldSettle = isPropVal
                            ? LeafSettleHelper.ShouldMarkSettledOnCallback(baseSettled, likelyPlaceholder, propCbCount)
                            : baseSettled;
                        if (shouldSettle) settled.Add(p);
                        else settled.Remove(p);
                    }
                    else
                    {
                        settled.Remove(p);
                    }
                    if (setupDone)
                    {
                        allStrict = settled.Count + failedCount >= Phase1PropCount;
                        if (!allStrict)
                        {
                            int rc = settled.Count;
                            foreach (var dp in delivered)
                            {
                                if (!settled.Contains(dp)) rc++;
                            }
                            allDeliv = rc + failedCount >= Phase1PropCount;
                        }
                    }
                }
                if (allStrict) schedulePhase1Settle(SettleDebounceMs);
                else if (allDeliv) schedulePhase1Settle(LeafSettleHelper.LeafPlaceholderSettleMs);
            };

            nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("Name", v));
            roCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("IsReadOnly", v));
            typeCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("Type", v));
            dbttCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("DatabaseTableType", v));
            propCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref phase1Finished) == 0)
                {
                    onPhase1Prop("PropertyValue", v);
                }
                else
                {
                    var r = Volatile.Read(ref liveRec);
                    if (r != null) r.NotifyChanged();
                }
            });

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("Name");
                nameKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, nameCb);
                hasNameKey = true;
                var imm = _bindings.Get(ref nameKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["Name"] = imm; if (IsSettledValue(imm)) settled.Add("Name"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("IsReadOnly");
                roKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, roCb);
                hasRoKey = true;
                var imm = _bindings.Get(ref roKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["IsReadOnly"] = imm; if (IsSettledValue(imm)) settled.Add("IsReadOnly"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                propKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, propCb);
                hasPropKey = true;
                var imm = _bindings.Get(ref propKey);
                // [v5.1.0] Store T=0 synchronous imm ONLY as fallback; NEVER add PropertyValue to settled from imm!
                if (imm != null && !imm.IsNull) { lock (sync) { if (!vals.ContainsKey("PropertyValue")) vals["PropertyValue"] = imm; } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("Type");
                typeKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, typeCb);
                hasTypeKey = true;
                var imm = _bindings.Get(ref typeKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["Type"] = imm; if (IsSettledValue(imm)) settled.Add("Type"); } }
            }
            catch { lock (sync) { failedCount++; } }

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("DatabaseTableType");
                dbttKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, dbttCb);
                hasDbttKey = true;
                var imm = _bindings.Get(ref dbttKey);
                if (imm != null && !imm.IsNull) { lock (sync) { vals["DatabaseTableType"] = imm; if (IsSettledValue(imm)) settled.Add("DatabaseTableType"); } }
            }
            catch { lock (sync) { failedCount++; } }

            bool readyStrictNow;
            bool readyDelivNow = false;
            bool allFailedNow;
            lock (sync)
            {
                setupDone = true;
                allFailedNow = failedCount >= Phase1PropCount;
                readyStrictNow = settled.Count + failedCount >= Phase1PropCount;
                if (!readyStrictNow && !allFailedNow)
                {
                    int rc = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) rc++;
                    }
                    readyDelivNow = rc + failedCount >= Phase1PropCount;
                }
            }

            if (allFailedNow)
            {
                finishPhase1();
                return;
            }
            if (readyStrictNow) schedulePhase1Settle(SettleDebounceMs);
            else if (readyDelivNow) schedulePhase1Settle(LeafSettleHelper.LeafPlaceholderSettleMs);

            maxTimer = RunDelayed(450, finishPhase1);
            if (Volatile.Read(ref phase1Finished) != 0) maxTimer.Cancelled = true;
        }

        private static void AppendFieldRecordJson(StringBuilder sb, FieldRecord r)
        {
            sb.Append("{");
            sb.Append($"\"id\":{MiniJson.Esc(r.Id)},");
            sb.Append($"\"group\":{MiniJson.Esc(r.SectionGroup)},");
            sb.Append($"\"path\":{MiniJson.Esc(r.PathLabel)},");
            sb.Append($"\"name\":{MiniJson.Esc(r.Name)},");
            sb.Append($"\"kind\":{MiniJson.Esc(r.Kind)},");
            if (r.Kind == "dbrecord" && r.DbTableType >= 0 && r.DbTableType != KitTableExclusionHelper.DbTableTypeCount)
            {
                sb.Append($"\"dbTableType\":{MiniJson.Num(r.DbTableType)},");
            }
            sb.Append($"\"value\":{MiniJson.Esc(r.Value)},");
            sb.Append($"\"displayValue\":{MiniJson.Esc(r.DisplayValue)},");
            sb.Append($"\"isReadOnly\":{(r.IsReadOnly ? "true" : "false")}");
            sb.Append("}");
        }

        private void EmitEntityJson(
            InteropReference ownerRef,
            EntityCategory cat,
            string target,
            string requestedRefKey,
            Dictionary<string, TypedValue> meta,
            EntitySession session,
            int loadSaveGen,
            bool multiGroup,
            ConcurrentBag<FieldRecord> bag,
            ConcurrentBag<TableRecord> tablesBag,
            Func<bool> isAborted,
            Action<EntitySession> onSessionCommitted,
            Action<string> onDone)
        {
            if (session.IsDisposed || isAborted() || Volatile.Read(ref _saveGeneration) != loadSaveGen)
            {
                onDone("{\"error\":\"Entity session expired during load\"}");
                return;
            }

            long uid = TvToLong(meta.GetValueOrDefault("UniqueId")) ?? 0;
            string name = TvToStr(meta.GetValueOrDefault("Name"));
            if (string.IsNullOrEmpty(name)) name = TvToStr(meta.GetValueOrDefault("NameSortOrder"));

            int dbIdx = ExtractCategoryDbIndex(ownerRef, cat);
            string canonicalKey = RefKeyHelper.BuildRefKey(cat, uid, dbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
            string refKey = (dbIdx >= 0 && cat != EntityCategory.Other)
                ? canonicalKey
                : (!string.IsNullOrWhiteSpace(requestedRefKey) ? requestedRefKey.Trim() : canonicalKey);

            var ordered = bag
                .OrderBy(r => FieldDedupeHelper.GroupOrderPriority(r.SectionGroup))
                .ThenBy(r => r.SectionGroup, StringComparer.Ordinal)
                .ThenBy(r => r.PathLabel, StringComparer.Ordinal)
                .ThenBy(r => r.Sequence)
                .ToList();

            var deduped = FieldDedupeHelper.Deduplicate(ordered, multiGroup, out _);
            session.Category = cat;
            session.Uid = uid;
            session.DbIndex = dbIdx;
            session.SnapshotFields = deduped;
            var occCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < deduped.Count; i++)
            {
                var r = deduped[i];
                string occKey = $"{r.SectionGroup}||{r.PathLabel}||{r.Name}";
                occCounts.TryGetValue(occKey, out int occ);
                r.PathNameOccurrence = occ;
                occCounts[occKey] = occ + 1;
            }

            // Deduplicate discovered editable IGE tables cleanly
            var orderedTables = (tablesBag != null ? tablesBag.ToList() : new List<TableRecord>())
                .OrderBy(t => FieldDedupeHelper.GroupOrderPriority(t.SectionGroup))
                .ThenBy(t => t.PathLabel, StringComparer.Ordinal)
                .ThenBy(t => t.Sequence)
                .ToList();
            var dedupedTables = new List<TableRecord>(orderedTables.Count);
            var seenTableKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < orderedTables.Count; i++)
            {
                var t = orderedTables[i];
                string tKey = !string.IsNullOrEmpty(t.FieldPersistentId)
                    ? $"pid:{t.FieldPersistentId}"
                    : $"{t.PathLabel}::{t.Name}";
                if (seenTableKeys.Add(tKey))
                    dedupedTables.Add(t);
            }

            var sb = new StringBuilder(16384);
            sb.Append("{");
            sb.Append($"\"kind\":{MiniJson.Esc(RefKeyHelper.CategoryKindString(cat))},");
            sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
            sb.Append($"\"name\":{MiniJson.Esc(name)},");

            if (cat == EntityCategory.Club)
            {
                sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Reputation")) ?? 0)},");
                sb.Append($"\"balance\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("OverallBalance")) ?? 0)},");
                sb.Append($"\"transferBudget\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("TransferBudget")) ?? 0)},");
                sb.Append($"\"wageBudget\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("WageBudget")) ?? 0)},");
            }
            else if (cat == EntityCategory.Competition || cat == EntityCategory.Nation || cat == EntityCategory.NationalTeam)
            {
                sb.Append($"\"reputation\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Reputation")) ?? 0)},");
            }
            else if (cat == EntityCategory.Person)
            {
                long pca = TvToLong(meta.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                long ppa = TvToLong(meta.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                long nca = TvToLong(meta.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                long npa = TvToLong(meta.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                bool isPlayer = IsPlayerAbilities(pca, ppa);
                sb.Append($"\"isPlayer\":{(isPlayer ? "true" : "false")},");
                sb.Append($"\"ca\":{MiniJson.Num(isPlayer ? pca : nca)},");
                sb.Append($"\"pa\":{MiniJson.Num(isPlayer ? ppa : npa)},");
                sb.Append($"\"height\":{MiniJson.Num(TvToLongOrDyn(meta.GetValueOrDefault("Height")) ?? 0)},");
                sb.Append($"\"squadNumber\":{MiniJson.Num(TvToLong(meta.GetValueOrDefault("SquadNumber")) ?? 0)},");
            }

            sb.Append("\"fields\":[");
            for (int i = 0; i < deduped.Count; i++)
            {
                if (i > 0) sb.Append(",");
                AppendFieldRecordJson(sb, deduped[i]);
            }
            sb.Append("],\"tables\":[");
            for (int i = 0; i < dedupedTables.Count; i++)
            {
                var t = dedupedTables[i];
                if (i > 0) sb.Append(",");
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(t.Id)},");
                sb.Append($"\"path\":{MiniJson.Esc(t.PathLabel)},");
                sb.Append($"\"name\":{MiniJson.Esc(t.Name)},");
                sb.Append($"\"dbTableType\":{MiniJson.Num(t.DbTableType)},");
                sb.Append($"\"allowSort\":{(t.AllowSort ? "true" : "false")},");
                sb.Append($"\"isReadOnly\":{(t.IsReadOnly ? "true" : "false")},");
                sb.Append($"\"rowCount\":{MiniJson.Num(t.RowCount)},");
                sb.Append("\"columns\":[");
                for (int ci = 0; ci < t.Columns.Count; ci++)
                {
                    if (ci > 0) sb.Append(",");
                    sb.Append(MiniJson.Esc(t.Columns[ci]));
                }
                sb.Append("]}");
            }
            sb.Append("]}");
            string payloadJson = sb.ToString();

            // [C-2] Final atomic commit! Only register session & populate _fieldMap/_tableMap AFTER JSON is fully built!
            if (session.IsDisposed || isAborted() || Volatile.Read(ref _saveGeneration) != loadSaveGen)
            {
                onDone("{\"error\":\"Entity session expired during load\"}");
                return;
            }

            RegisterSession(session);
            onSessionCommitted(session);
            for (int i = 0; i < deduped.Count; i++)
                session.TryAddField(deduped[i].Id, deduped[i], _fieldMap, MaxFieldMapSize);
            for (int i = 0; i < dedupedTables.Count; i++)
                session.TryAddTable(dedupedTables[i].Id, dedupedTables[i], _tableMap, MaxTableMapSize);

            CacheEntity(refKey, ownerRef);
            if (refKey != canonicalKey) CacheEntity(canonicalKey, ownerRef);
            if (!string.IsNullOrWhiteSpace(requestedRefKey) && requestedRefKey.Trim() != refKey)
                CacheEntity(requestedRefKey.Trim(), ownerRef);
            if (uid > 0)
            {
                CacheEntity($"{RefKeyHelper.CategoryPrefix(cat)}_{MiniJson.Num(uid)}", ownerRef);
                string t = (target ?? "").Trim().ToLowerInvariant();
                if (string.IsNullOrWhiteSpace(requestedRefKey))
                {
                    if ((t == "club" || t == "") && cat == EntityCategory.Club) _cachedClubUid = uid;
                    else if (t == "manager" && cat == EntityCategory.Person) _cachedManagerUid = uid;
                    else if (t == "captain" && cat == EntityCategory.Person) _cachedCaptainUid = uid;
                }
            }

            onDone(payloadJson);
        }

        private void DisposeTableDetail(TableRecord tr)
        {
            tr?.DisposeDetail(_bindings, _fieldMap, _rowMap);
        }

        // ==================== /api/table (Dynamic IGE Table Reader) ====================
        private void HandleTable(string tableId, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            string id = (tableId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id' query parameter\"}");
                return;
            }

            if (!_tableMap.TryGetValue(id, out var tableRec))
            {
                if (IsEvictedTableOrRowId(id))
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown table id '" + id + "'")}}}");
                return;
            }

            var session = tableRec.OwnerSession;
            if (session == null || session.IsDisposed)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (tableRec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Table reference unavailable\"}}");
                return;
            }

            TouchSession(session);

            // [HIGH-2] Dispose previous table detail bindings/rows/fields before reloading to prevent leak!
            DisposeTableDetail(tableRec);
            var detailScope = new BindingScope();
            lock (tableRec.DetailLock)
            {
                if (session.IsDisposed)
                {
                    detailScope.Dispose(_bindings);
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                tableRec.DetailScope = detailScope;
            }

            Func<bool> isAborted = () => session.IsDisposed || detailScope.IsDisposed || (isCancelled != null && isCancelled());

            Action abortAndRespond = () =>
            {
                bool isOwnScope;
                lock (tableRec.DetailLock) { isOwnScope = ReferenceEquals(tableRec.DetailScope, detailScope); }
                if (isOwnScope && !detailScope.IsDisposed)
                    DisposeTableDetail(tableRec);
                if (session.IsDisposed)
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired\"}}");
                else
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Table load cancelled or superseded\"}}");
            };

            // [v5.1.0] Keep tableRec.FieldRef (Rows/Columns) and rowRef (Fields) pinned in detailScope
            // while the table detail view is open so cell EditorFieldReferences stay live & populated!
            var tProps = new List<string> { "Rows", "Columns", "AllowSort", "DatabaseTableType", "IsReadOnly" };
            BindObjProps(tableRec.FieldRef, tProps, 500, true, (vals, _) =>
            {
                if (isAborted())
                {
                    abortAndRespond();
                    return;
                }

                try
                {
                    bool allowSort = TvToBool(vals.GetValueOrDefault("AllowSort"));
                    int dbtt = TvToDbTableType(vals.GetValueOrDefault("DatabaseTableType"));
                    bool isRo = TvToBool(vals.GetValueOrDefault("IsReadOnly"));
                    tableRec.AllowSort = allowSort;
                    tableRec.DbTableType = dbtt;
                    tableRec.IsReadOnly = isRo;

                    var colRefs = vals.TryGetValue("Columns", out var ctv) ? ExtractRefList(ctv) : new List<EditorFieldReference>();
                    var rowRefs = vals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                    tableRec.RowCount = rowRefs.Count;

                    int rowCount = Math.Min(rowRefs.Count, MaxTableRows);
                    var colNames = new string[Math.Min(colRefs.Count, 32)];
                    var rowJsons = new string[rowCount];

                    int pendingBranches = (colNames.Length > 0 ? 1 : 0) + (rowCount > 0 ? 1 : 0);

                    Action emitTable = () =>
                    {
                        if (isAborted())
                        {
                            abortAndRespond();
                            return;
                        }

                        var finalCols = new List<string>();
                        for (int ci = 0; ci < colNames.Length; ci++)
                        {
                            if (!string.IsNullOrEmpty(colNames[ci])) finalCols.Add(colNames[ci]);
                        }
                        if (finalCols.Count == 0 && tableRec.Columns != null && tableRec.Columns.Count > 0)
                            finalCols.AddRange(tableRec.Columns);
                        else if (finalCols.Count > 0)
                            tableRec.Columns = finalCols;

                        var sb = new StringBuilder(4096);
                        sb.Append("{");
                        sb.Append("\"ok\":true,");
                        sb.Append($"\"id\":{MiniJson.Esc(tableRec.Id)},");
                        sb.Append($"\"name\":{MiniJson.Esc(tableRec.Name)},");
                        sb.Append($"\"path\":{MiniJson.Esc(tableRec.PathLabel)},");
                        sb.Append($"\"dbTableType\":{MiniJson.Num(dbtt)},");
                        sb.Append($"\"allowSort\":{(allowSort ? "true" : "false")},");
                        sb.Append($"\"isReadOnly\":{(isRo ? "true" : "false")},");
                        sb.Append("\"columns\":[");
                        for (int ci = 0; ci < finalCols.Count; ci++)
                        {
                            if (ci > 0) sb.Append(",");
                            sb.Append(MiniJson.Esc(finalCols[ci]));
                        }
                        sb.Append("],\"rows\":[");
                        bool firstRow = true;
                        for (int ri = 0; ri < rowJsons.Length; ri++)
                        {
                            if (rowJsons[ri] == null) continue;
                            if (!firstRow) sb.Append(",");
                            firstRow = false;
                            sb.Append(rowJsons[ri]);
                        }
                        sb.Append("]}");
                        onDone(sb.ToString());
                    };

                    if (pendingBranches == 0)
                    {
                        emitTable();
                        return;
                    }

                    Action branchDone = () =>
                    {
                        if (Interlocked.Decrement(ref pendingBranches) == 0)
                            emitTable();
                    };

                    if (colNames.Length > 0)
                    {
                        int cRem = colNames.Length;
                        for (int ci = 0; ci < colNames.Length; ci++)
                        {
                            int slot = ci;
                            BindObjProps(colRefs[ci], new List<string> { "Name" }, 250, false, (cv, __) =>
                            {
                                try { colNames[slot] = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                                finally { if (Interlocked.Decrement(ref cRem) == 0) branchDone(); }
                            });
                        }
                    }

                    if (rowCount > 0)
                    {
                        int rRem = rowCount;
                        var rProps = new List<string> { "RowName", "RowString", "RowRecord", "RowRecordTableType", "Fields", "IsReadOnly" };
                        for (int ri = 0; ri < rowCount; ri++)
                        {
                            int rIdx = ri;
                            var rowRef = rowRefs[ri];
                            if (rowRef == null)
                            {
                                if (Interlocked.Decrement(ref rRem) == 0) branchDone();
                                continue;
                            }

                            long rSeq = Interlocked.Increment(ref _rowCounter);
                            string rowId = $"s{MiniJson.Num(session.SessionId)}_r{MiniJson.Num(rSeq)}";
                            var rowRec = new RowRecord
                            {
                                Id = rowId,
                                RowIndex = rIdx,
                                RowRef = rowRef,
                                OwnerTable = tableRec,
                                OwnerSession = session
                            };
                            lock (tableRec.DetailLock)
                            {
                                if (!session.IsDisposed && !detailScope.IsDisposed && ReferenceEquals(tableRec.DetailScope, detailScope))
                                {
                                    if (session.TryAddRow(rowId, rowRec, _rowMap, MaxRowMapSize))
                                        tableRec.DetailRowIds.Add(rowId);
                                }
                            }

                            BindObjProps(rowRef, rProps, 450, true, (rv, __) =>
                            {
                                bool delegatedCells = false;
                                try
                                {
                                    if (isAborted()) return;

                                    string rowName = TvToStr(rv.GetValueOrDefault("RowName"));
                                    string rowString = TvToStr(rv.GetValueOrDefault("RowString"));
                                    bool rowRo = TvToBool(rv.GetValueOrDefault("IsReadOnly"));
                                    int rowRecTt = TvToDbTableType(rv.GetValueOrDefault("RowRecordTableType"));
                                    var rowRecordRef = rv.GetValueOrDefault("RowRecord")?.Get()?.TryCast<InteropReference>();
                                    string rowRecordRefKey = "";

                                    if (rowRecordRef != null)
                                    {
                                        CaptureSaveGuid(rowRecordRef);
                                        bool gotRecIdx = TryExtractDbIndex(rowRecordRef, out int extTt, out int extIdx);
                                        int recDbIdx = gotRecIdx ? extIdx : -1;
                                        int effTt = (gotRecIdx && extTt >= 0 && extTt != KitTableExclusionHelper.DbTableTypeCount) ? extTt : rowRecTt;
                                        if (effTt == KitTableExclusionHelper.DbTableTypeCount && dbtt != KitTableExclusionHelper.DbTableTypeCount)
                                            effTt = dbtt;
                                        rowRecTt = effTt;
                                        rowRecordRefKey = DbTableTypeHelper.BuildDbRecordRefKey(effTt, 0, recDbIdx, MiniJson.Num(Interlocked.Increment(ref _tempCounter)));
                                        CacheEntity(rowRecordRefKey, rowRecordRef);
                                    }

                                    var cellRefs = rv.TryGetValue("Fields", out var cftv) ? ExtractRefList(cftv) : new List<EditorFieldReference>();

                                    Action<List<FieldRecord>> emitRow = cellsList =>
                                    {
                                        var rsb = new StringBuilder(512);
                                        rsb.Append("{");
                                        rsb.Append($"\"rowId\":{MiniJson.Esc(rowId)},");
                                        rsb.Append($"\"index\":{MiniJson.Num(rIdx)},");
                                        rsb.Append($"\"rowName\":{MiniJson.Esc(rowName)},");
                                        rsb.Append($"\"rowString\":{MiniJson.Esc(rowString)},");
                                        rsb.Append($"\"rowRecordRefKey\":{MiniJson.Esc(rowRecordRefKey)},");
                                        rsb.Append($"\"rowRecordTableType\":{MiniJson.Num(rowRecTt)},");
                                        rsb.Append($"\"isReadOnly\":{(rowRo ? "true" : "false")},");
                                        rsb.Append("\"cells\":[");
                                        for (int ci = 0; ci < cellsList.Count; ci++)
                                        {
                                            if (ci > 0) rsb.Append(",");
                                            AppendFieldRecordJson(rsb, cellsList[ci]);
                                        }
                                        rsb.Append("]}");
                                        rowJsons[rIdx] = rsb.ToString();
                                    };

                                    if (cellRefs.Count == 0)
                                    {
                                        emitRow(new List<FieldRecord>());
                                        return;
                                    }

                                    delegatedCells = true;
                                    int cellCount = Math.Min(cellRefs.Count, 32);
                                    var cellBag = new ConcurrentBag<FieldRecord>();
                                    int cellRem = cellCount;

                                    Action cellDone = () =>
                                    {
                                        if (Interlocked.Decrement(ref cellRem) == 0)
                                        {
                                            var orderedCells = cellBag.OrderBy(c => c.Sequence).ToList();
                                            lock (tableRec.DetailLock)
                                            {
                                                if (!session.IsDisposed && !detailScope.IsDisposed && ReferenceEquals(tableRec.DetailScope, detailScope))
                                                {
                                                    for (int k = 0; k < orderedCells.Count; k++)
                                                    {
                                                        if (session.TryAddField(orderedCells[k].Id, orderedCells[k], _fieldMap, MaxFieldMapSize))
                                                            tableRec.DetailFieldIds.Add(orderedCells[k].Id);
                                                    }
                                                }
                                            }
                                            emitRow(orderedCells);
                                            if (Interlocked.Decrement(ref rRem) == 0) branchDone();
                                        }
                                    };

                                    for (int ci = 0; ci < cellCount; ci++)
                                    {
                                        var cellRef = cellRefs[ci];
                                        if (cellRef == null) { cellDone(); continue; }
                                        string cellPid = SafePersistentId(cellRef);
                                        BindLeafField(
                                            cellRef,
                                            tableRec.EditorRef,
                                            tableRec.OwnerRef,
                                            session,
                                            tableRec.SectionGroup,
                                            $"{tableRec.PathLabel} [{MiniJson.Num(rIdx)}]",
                                            cellPid,
                                            null,
                                            cellBag,
                                            null,
                                            isAborted,
                                            cellDone,
                                            detailScope);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"HandleTable row[{rIdx}] error: {ex.Message}");
                                }
                                finally
                                {
                                    if (!delegatedCells && Interlocked.Decrement(ref rRem) == 0) branchDone();
                                }
                            }, detailScope);
                        }
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleTable error: " + ex);
                    bool isOwnScope;
                    lock (tableRec.DetailLock) { isOwnScope = ReferenceEquals(tableRec.DetailScope, detailScope); }
                    if (isOwnScope && !detailScope.IsDisposed)
                        DisposeTableDetail(tableRec);
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            }, detailScope);
        }

        // ==================== /api/table/row (Dynamic IGE Table Row Mutation) ====================
        private void HandleTableRow(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string tableId = (dict.GetValueOrDefault("tableId") ?? dict.GetValueOrDefault("id") ?? "").Trim();
            string rawOp = (dict.GetValueOrDefault("op") ?? "").Trim();
            string rowId = (dict.GetValueOrDefault("rowId") ?? "").Trim();
            string recordRefKey = (dict.GetValueOrDefault("recordRefKey") ?? "").Trim();

            if (string.IsNullOrEmpty(tableId))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'tableId'\"}");
                return;
            }

            if (!_tableMap.TryGetValue(tableId, out var tableRec))
            {
                if (IsEvictedTableOrRowId(tableId))
                {
                    onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc("Unknown tableId '" + tableId + "'")}}}");
                return;
            }

            var session = tableRec.OwnerSession;
            if (session == null || session.IsDisposed)
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (tableRec.IsReadOnly)
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Table is read-only\"}}");
                return;
            }

            int? rowIndex = null;
            if (dict.TryGetValue("rowIndex", out string riStr) && !string.IsNullOrWhiteSpace(riStr)
                && int.TryParse(riStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedRi))
            {
                rowIndex = parsedRi;
            }

            int? explicitTt = null;
            if (dict.TryGetValue("dbTableType", out string ttStr) && !string.IsNullOrWhiteSpace(ttStr)
                && int.TryParse(ttStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedTt))
            {
                explicitTt = parsedTt;
            }

            int? explicitDbIdx = null;
            if (dict.TryGetValue("dbIndex", out string diStr) && !string.IsNullOrWhiteSpace(diStr)
                && int.TryParse(diStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedDi))
            {
                explicitDbIdx = parsedDi;
            }

            bool hasRecordInput = !string.IsNullOrEmpty(recordRefKey) || (explicitTt.HasValue && explicitDbIdx.HasValue);
            int? knownRowCount = tableRec.RowCount > 0 ? (int?)tableRec.RowCount : null;
            if (!TableOpHelper.TryValidateTableOp(rawOp, tableRec.DbTableType, !string.IsNullOrEmpty(rowId), rowIndex, hasRecordInput, out string normOp, out int moveTargetIdx, out string opErr, knownRowCount))
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(opErr)}}}");
                return;
            }

            TouchSession(session);

            Action finishAfterDispatch = () =>
            {
                RunDelayed(180, () =>
                {
                    onDone($"{{\"ok\":true,\"op\":{MiniJson.Esc(normOp)},\"tableId\":{MiniJson.Esc(tableId)}}}");
                });
            };

            try
            {
                switch (normOp)
                {
                    case "add":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxAddRow, tableRec.FieldRef, TypedValue.Null);
                        finishAfterDispatch();
                        return;

                    case "add_record":
                        ResolveGenericDbRecordRef(recordRefKey, explicitTt ?? (tableRec.DbTableType != KitTableExclusionHelper.DbTableTypeCount ? (int?)tableRec.DbTableType : null), explicitDbIdx, (recordRef, rErr) =>
                        {
                            if (recordRef == null)
                            {
                                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(rErr ?? "Could not resolve database record")}}}");
                                return;
                            }
                            try
                            {
                                _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, tableRec.FieldRef, TypedValue.Create(recordRef));
                                _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, tableRec.FieldRef, TypedValue.Null);
                                finishAfterDispatch();
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        });
                        return;

                    case "delete":
                    case "duplicate":
                        if (!_rowMap.TryGetValue(rowId, out var rowRec))
                        {
                            if (IsEvictedTableOrRowId(rowId))
                            {
                                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                                return;
                            }
                            onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc("Unknown rowId '" + rowId + "'")}}}");
                            return;
                        }
                        if (rowRec.RowRef == null || rowRec.OwnerTable != tableRec || rowRec.OwnerSession == null || rowRec.OwnerSession.IsDisposed)
                        {
                            onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Row reference invalid or belongs to a different table\"}}");
                            return;
                        }
                        uint rowEvId = normOp == "delete"
                            ? (uint)InteropEventIDs.EventFmxDeleteRow
                            : (uint)InteropEventIDs.EventFmxDuplicateRow;
                        // CRITICAL: target MUST be rowRec.RowRef AND data MUST be TypedValue.Create(rowRec.RowRef)!
                        _interop.SendEvent(rowEvId, rowRec.RowRef, TypedValue.Create(rowRec.RowRef));
                        finishAfterDispatch();
                        return;

                    case "move_up":
                    case "move_down":
                        var idxList = new Il2CppSystem.Collections.Generic.List<TypedValue>();
                        idxList.Add(TypedValue.Create(moveTargetIdx));
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxMoveRow, tableRec.FieldRef, TypedValue.Create(idxList));
                        finishAfterDispatch();
                        return;

                    case "sort":
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSortRows, tableRec.FieldRef, TypedValue.Null);
                        finishAfterDispatch();
                        return;

                    case "clear":
                        // CRITICAL: ALWAYS EventFmxConfirmClearRows (0x69484F66), NEVER EventFmxClearRows!
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmClearRows, tableRec.FieldRef, TypedValue.Null);
                        finishAfterDispatch();
                        return;

                    default:
                        onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":\"Unsupported op\"}}");
                        return;
                }
            }
            catch (Exception ex)
            {
                onDone($"{{\"ok\":false,\"tableId\":{MiniJson.Esc(tableId)},\"error\":{MiniJson.Esc(ex.Message)}}}");
            }
        }

        // ==================== /api/field/set-record (DB-Record Leaf Picker Commit) ====================
        private void HandleSetFieldRecord(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = (dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId") ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            if (!_fieldMap.TryGetValue(id, out var rec))
            {
                if (IsEvictedFieldId(id))
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                return;
            }

            if ((rec.OwnerSession != null && rec.OwnerSession.IsDisposed) || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (rec.IsReadOnly)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field is read-only\"}}");
                return;
            }

            if (rec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                return;
            }

            TouchSession(rec.OwnerSession);

            bool clear = ScoutFilterHelper.ParseBoolFlag(dict.GetValueOrDefault("clear"));
            string recordRefKey = (dict.GetValueOrDefault("recordRefKey") ?? "").Trim();

            int? explicitTt = null;
            if (dict.TryGetValue("dbTableType", out string ttStr) && !string.IsNullOrWhiteSpace(ttStr)
                && int.TryParse(ttStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedTt))
            {
                explicitTt = parsedTt;
            }
            int? explicitDbIdx = null;
            if (dict.TryGetValue("dbIndex", out string diStr) && !string.IsNullOrWhiteSpace(diStr)
                && int.TryParse(diStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedDi))
            {
                explicitDbIdx = parsedDi;
            }

            Action readBackAndRespond = () =>
            {
                RunDelayed(180, () =>
                {
                    if (rec.OwnerSession != null && rec.OwnerSession.IsDisposed)
                    {
                        onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":\"\",\"displayValue\":\"\"}}");
                        return;
                    }
                    BindObjProps(rec.FieldRef, new List<string> { "DisplayString" }, 350, false, (vals, _) =>
                    {
                        string disp = TvToStr(vals.GetValueOrDefault("DisplayString"));
                        if (string.IsNullOrEmpty(disp)) disp = clear ? "None" : rec.DisplayValue;
                        string val = string.Equals(disp, "None", StringComparison.OrdinalIgnoreCase) ? "" : disp;
                        rec.Value = val;
                        rec.DisplayValue = disp;
                        onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(val)},\"displayValue\":{MiniJson.Esc(disp)}}}");
                    });
                });
            };

            if (clear)
            {
                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, rec.FieldRef, TypedValue.Null);
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, rec.FieldRef, TypedValue.Null);
                    readBackAndRespond();
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
                return;
            }

            int? fallbackTt = explicitTt ?? (rec.DbTableType != KitTableExclusionHelper.DbTableTypeCount && rec.DbTableType >= 0 ? (int?)rec.DbTableType : null);
            ResolveGenericDbRecordRef(recordRefKey, fallbackTt, explicitDbIdx, (recordRef, rErr) =>
            {
                if (recordRef == null)
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(rErr ?? "Could not resolve database record")}}}");
                    return;
                }
                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSetDatabaseRecordSearch, rec.FieldRef, TypedValue.Create(recordRef));
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxConfirmDatabaseRecordSearch, rec.FieldRef, TypedValue.Null);
                    readBackAndRespond();
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== Field Write & Reactive Readback ====================
        // [MEDIUM-9] Dual-write safeguard for Color32 fields: bind RgbRed / RgbGreen / RgbBlue under rec.RootKey
        private void TryBindColorRgbKeys(FieldRecord rec)
        {
            if (rec == null || rec.HasRgbKeys || rec.RgbBindAttempted) return;
            rec.RgbBindAttempted = true;
            if (rec.FieldRef == null || !rec.HasRootKey || rec.OwnerScope == null || rec.OwnerScope.IsDisposed) return;

            try
            {
                uint redId = GetCachedPropertyId("RgbRed");
                uint greenId = GetCachedPropertyId("RgbGreen");
                uint blueId = GetCachedPropertyId("RgbBlue");
                if (redId == 0 || greenId == 0 || blueId == 0) return;
                if (!rec.FieldRef.AcceptsProperty(redId)) return;

                var rk = rec.RootKey;
                Bindings.ValueChangedCallback noop = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((_, __) => { });

                var rSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbRed");
                var gSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbGreen");
                var bSpan = Il2CppSystem.MemoryExtensions.AsSpan("RgbBlue");

                var rKey = _bindings.Bind(ref rk, ref rSpan, _ownerToken, noop);
                var gKey = _bindings.Bind(ref rk, ref gSpan, _ownerToken, noop);
                var bKey = _bindings.Bind(ref rk, ref bSpan, _ownerToken, noop);

                bool addedR = rec.OwnerScope.AddHandle(rKey, noop);
                bool addedG = addedR && rec.OwnerScope.AddHandle(gKey, noop);
                bool addedB = addedG && rec.OwnerScope.AddHandle(bKey, noop);
                if (addedB)
                {
                    rec.RgbRedKey = rKey;
                    rec.RgbGreenKey = gKey;
                    rec.RgbBlueKey = bKey;
                    rec.HasRgbKeys = true;
                }
                else
                {
                    if (!addedR) { try { var k = rKey; _bindings.Unbind(ref k, noop); } catch { } }
                    if (!addedG) { try { var k = gKey; _bindings.Unbind(ref k, noop); } catch { } }
                    if (!addedB) { try { var k = bKey; _bindings.Unbind(ref k, noop); } catch { } }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"TryBindColorRgbKeys({rec.Id}) warning: {ex.Message}");
            }
        }

        private void TryWriteColorRgbChannels(FieldRecord rec, byte r, byte g, byte b)
        {
            if (rec == null || rec.FieldRef == null || !rec.HasRootKey || rec.OwnerScope == null || rec.OwnerScope.IsDisposed) return;
            if (!rec.HasRgbKeys && !rec.RgbBindAttempted)
                TryBindColorRgbKeys(rec);
            if (!rec.HasRgbKeys) return;

            try
            {
                var rKey = rec.RgbRedKey;
                var gKey = rec.RgbGreenKey;
                var bKey = rec.RgbBlueKey;
                var flags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                _bindings.Set(ref rKey, TypedValue.Create((int)r), flags);
                _bindings.Set(ref gKey, TypedValue.Create((int)g), flags);
                _bindings.Set(ref bKey, TypedValue.Create((int)b), flags);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"TryWriteColorRgbChannels({rec.Id}) warning: {ex.Message}");
            }
        }

        private bool ApplySingleFieldWrite(FieldRecord rec, string valStr, out string err, out string code)
        {
            err = null;
            code = null;
            if (rec == null) { err = "Field not found"; return false; }
            if (rec.IsReadOnly) { err = "Field is read-only"; return false; }
            if ((rec.OwnerSession != null && rec.OwnerSession.IsDisposed) || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
            {
                code = "session_evicted";
                err = "Entity session expired; reload the entity";
                return false;
            }
            if (rec.Kind == "ref" || rec.Kind == "null")
            {
                err = "Field type is not directly writable";
                return false;
            }

            try
            {
                TypedValue tv;
                bool isColorWrite = false;
                byte colorR = 0, colorG = 0, colorB = 0;

                if (rec.Kind == "boolean")
                {
                    string t = (valStr ?? "").Trim();
                    bool bv;
                    if (t.Equals("true", StringComparison.OrdinalIgnoreCase) || t == "1") bv = true;
                    else if (t.Equals("false", StringComparison.OrdinalIgnoreCase) || t == "0") bv = false;
                    else { err = $"Invalid boolean value '{valStr}'"; return false; }
                    tv = TypedValue.Create(bv);
                }
                else if (rec.Kind == "number" || rec.Kind == "cash")
                {
                    if (!NumericWriteParser.TryParse(
                        valStr,
                        rec.NumericKindName,
                        rec.NumericTypeName,
                        out var writeKind,
                        out long sv,
                        out ulong uv,
                        out double dv,
                        out err))
                    {
                        return false;
                    }

                    switch (writeKind)
                    {
                        case NumericWriteKind.Double: tv = TypedValue.Create(dv); break;
                        case NumericWriteKind.UInt32: tv = TypedValue.Create((uint)uv); break;
                        case NumericWriteKind.UInt64: tv = TypedValue.Create(uv); break;
                        case NumericWriteKind.Int32: tv = TypedValue.Create((int)sv); break;
                        case NumericWriteKind.Int64: tv = TypedValue.Create(sv); break;
                        default:
                            err = $"Invalid numeric value '{valStr}'";
                            return false;
                    }
                }
                else if (rec.Kind == "string")
                {
                    tv = TypedValue.Create(valStr ?? "");
                }
                else if (rec.Kind == "date")
                {
                    if (rec.DateTypeName == "SI.Core.DateTime")
                    {
                        err = "SI.Core.DateTime field is read-only";
                        return false;
                    }
                    if (!DateWriteHelper.TryParseIsoDate(valStr, out int y, out int m, out int d, out err))
                        return false;
                    var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(y, m, d));
                    tv = TypedValue.Create<FM.GamePlugin.GameDate>(gd);
                }
                else if (rec.Kind == "color")
                {
                    if (!ColorWriteHelper.TryParseHexColor(valStr, out colorR, out colorG, out colorB, out err))
                        return false;
                    isColorWrite = true;
                    tv = TypedValue.Create<UnityEngine.Color32>(new UnityEngine.Color32(colorR, colorG, colorB, 255));
                }
                else
                {
                    err = "Field type is not directly writable";
                    return false;
                }

                TouchSession(rec.OwnerSession);

                // [C-1] For DynamicReference fields, clone origDynRef, update PropertyValue, and write back to rec.PropKey!
                if (rec.IsDynamicRef || rec.HasInnerValueKey)
                {
                    if (!rec.HasPropKey)
                    {
                        err = "Field has no bound PropertyValue key";
                        return false;
                    }

                    var pk = rec.PropKey;
                    var outerTv = _bindings.Get(ref pk);
                    DynamicReference origDynRef = null;
                    try { origDynRef = outerTv?.Get()?.TryCast<DynamicReference>(); } catch { }

                    uint pvPropId = GetCachedPropertyId("PropertyValue");
                    if (pvPropId != 0)
                    {
                        var updatedDynRef = origDynRef != null ? new DynamicReference(origDynRef) : new DynamicReference();
                        updatedDynRef[pvPropId] = tv;
                        if (isColorWrite && origDynRef != null)
                        {
                            uint rId = GetCachedPropertyId("RgbRed");
                            uint gId = GetCachedPropertyId("RgbGreen");
                            uint bId = GetCachedPropertyId("RgbBlue");
                            if (rId != 0 && origDynRef.ContainsKey(rId)) updatedDynRef[rId] = TypedValue.Create((int)colorR);
                            if (gId != 0 && origDynRef.ContainsKey(gId)) updatedDynRef[gId] = TypedValue.Create((int)colorG);
                            if (bId != 0 && origDynRef.ContainsKey(bId)) updatedDynRef[bId] = TypedValue.Create((int)colorB);
                        }
                        _bindings.Set(ref pk, TypedValue.Create(updatedDynRef), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                        if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                        return true;
                    }
                    else if (rec.HasInnerValueKey)
                    {
                        Plugin.WriteLog($"ApplySingleFieldWrite warning: PropertyIdentifierSet could not resolve 'PropertyValue' for {rec.Id}; falling back to InnerValueKey.");
                        var ik = rec.InnerValueKey;
                        _bindings.Set(ref ik, tv, Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                        if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                        return true;
                    }
                    else
                    {
                        err = "Cannot resolve DynamicReference PropertyValue identifier";
                        return false;
                    }
                }
                else if (rec.HasPropKey)
                {
                    var k = rec.PropKey;
                    _bindings.Set(ref k, tv, Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                    if (isColorWrite) TryWriteColorRgbChannels(rec, colorR, colorG, colorB);
                    return true;
                }
                else
                {
                    err = "Field has no bound PropertyValue key";
                    return false;
                }
            }
            catch (Exception ex) { err = ex.Message; return false; }
        }

        private void ReadBackFieldSync(FieldRecord rec, string fallbackVal, out string currentVal, out string currentDisplay)
        {
            string defaultVal = rec != null && rec.Kind == "boolean" ? NormalizeBoolStr(fallbackVal) : (fallbackVal ?? "");
            currentVal = defaultVal;
            currentDisplay = defaultVal;

            if (rec == null
                || (rec.OwnerSession != null && rec.OwnerSession.IsDisposed)
                || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
                return;

            if (rec.IsDynamicRef || rec.HasInnerValueKey)
            {
                TypedValue bestPv = null;
                TypedValue bestDv = null;

                if (rec.HasPropKey)
                {
                    try
                    {
                        var pk = rec.PropKey;
                        var outerTv = _bindings.Get(ref pk);
                        if (outerTv != null && !outerTv.IsNull)
                        {
                            var dynRef = outerTv.Get()?.TryCast<DynamicReference>();
                            if (dynRef != null)
                            {
                                uint pvId = GetCachedPropertyId("PropertyValue");
                                uint dvId = GetCachedPropertyId("DisplayValue");
                                if (pvId != 0) dynRef.TryGetValue(pvId, out bestPv);
                                if (dvId != 0) dynRef.TryGetValue(dvId, out bestDv);
                            }
                            else if (outerTv.TryCast<NumericTypedValue>() != null)
                            {
                                currentVal = FormatFieldValue(rec.Kind, outerTv, fallbackVal);
                                currentDisplay = currentVal;
                                rec.Value = currentVal;
                                rec.DisplayValue = currentDisplay;
                                return;
                            }
                        }
                    }
                    catch { }
                }

                if ((bestPv == null || bestPv.IsNull) && rec.HasInnerValueKey)
                {
                    try { var ik = rec.InnerValueKey; bestPv = _bindings.Get(ref ik); } catch { }
                }
                if ((bestDv == null || bestDv.IsNull) && rec.HasInnerDisplayKey)
                {
                    try { var dk = rec.InnerDisplayKey; bestDv = _bindings.Get(ref dk); } catch { }
                }

                if (bestPv != null && !bestPv.IsNull)
                    currentVal = FormatFieldValue(rec.Kind, bestPv, fallbackVal);

                currentDisplay = currentVal;
                if (bestDv != null && !bestDv.IsNull)
                {
                    string disp = TvToStr(bestDv);
                    if (!string.IsNullOrEmpty(disp)) currentDisplay = disp;
                }
            }
            else if (rec.HasPropKey)
            {
                try
                {
                    var pk = rec.PropKey;
                    var tv = _bindings.Get(ref pk);
                    if (tv != null && !tv.IsNull)
                        currentVal = FormatFieldValue(rec.Kind, tv, fallbackVal);
                    currentDisplay = currentVal;
                }
                catch { }
            }

            rec.Value = currentVal;
            rec.DisplayValue = currentDisplay;
        }

        // [HIGH-7] Reactive write settle:
        // - Primitive writes silently accept when unclamped -> 140ms silent-accept window, extending 80ms post-callback if C++ clamps (max 450ms)
        // - DynamicReference writes receive real C++ OnChannelDataChanged echo on propCb -> 180ms hit-1 grace, 60ms post-echo debounce (max 450ms)
        private void WaitForWriteSettle(List<FieldRecord> writtenRecs, Action onSettled)
        {
            if (writtenRecs == null || writtenRecs.Count == 0)
            {
                onSettled();
                return;
            }

            bool batchHasDynamic = WriteSettlePolicy.HasAnyDynamicRecord(writtenRecs);
            int maxTimeoutMs = WriteSettlePolicy.GetInitialMaxTimeoutMs(batchHasDynamic);
            long startTicks = System.DateTime.UtcNow.Ticks;

            int done = 0;
            int count = writtenRecs.Count;
            var hitCounts = new int[count];
            var observers = new Action[count];
            DelayedTask maxTimer = null;
            DelayedTask debounceTimer = null;

            Action finish = () =>
            {
                if (Interlocked.Exchange(ref done, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevDb = Interlocked.Exchange(ref debounceTimer, null);
                if (prevDb != null) prevDb.Cancelled = true;
                for (int i = 0; i < count; i++)
                    writtenRecs[i]?.ClearWriteObserver(observers[i]);
                onSettled();
            };

            Action<int> scheduleDebounce = delayMs =>
            {
                if (Volatile.Read(ref done) != 0) return;
                var next = RunDelayed(Math.Max(0, delayMs), finish);
                var prev = Interlocked.Exchange(ref debounceTimer, next);
                if (prev != null) prev.Cancelled = true;
                if (Volatile.Read(ref done) != 0) next.Cancelled = true;
            };

            for (int i = 0; i < count; i++)
            {
                int idx = i;
                bool isDynRec = WriteSettlePolicy.IsDynamicRecord(writtenRecs[idx]);
                observers[idx] = () =>
                {
                    if (Volatile.Read(ref done) != 0) return;
                    int hits = Interlocked.Increment(ref hitCounts[idx]);
                    int elapsedMs = (int)((System.DateTime.UtcNow.Ticks - startTicks) / TimeSpan.TicksPerMillisecond);
                    int delay = WriteSettlePolicy.ComputeNextDelayMs(batchHasDynamic, isDynRec, hits, elapsedMs);
                    scheduleDebounce(delay);
                };
                writtenRecs[idx]?.SetWriteObserver(observers[idx]);
            }

            if (!batchHasDynamic)
            {
                // Snappy 140ms silent-accept window for primitive writes (extended to 80ms post-callback if C++ clamps!)
                scheduleDebounce(WriteSettlePolicy.GetSilentAcceptWindowMs(false));
            }

            maxTimer = RunDelayed(maxTimeoutMs, finish);
            if (Volatile.Read(ref done) != 0) maxTimer.Cancelled = true;
        }

        // ==================== [v6.0.5] Targeted In-Place Field Handle Refresh ====================
        // FM27 C++ invalidates all EditorFieldReference handles in an EditorReference after the 1st write.
        // Re-arming the target field's handle via EventFmxRefreshIgeProperties + targeted section walk
        // allows unlimited sequential & batch writes on the same EntitySession with 100% C++ persistence.
        private static bool IsFieldSessionEvicted(FieldRecord rec)
        {
            if (rec == null) return true;
            if (rec.OwnerSession != null && rec.OwnerSession.IsDisposed) return true;
            if (rec.IsTableCell && rec.OwnerScope != null && rec.OwnerScope.IsDisposed) return true;
            return false;
        }

        private static bool NeedsFieldHandleRefresh(FieldRecord rec)
        {
            if (rec == null || rec.IsTableCell || rec.OwnerSession == null || rec.OwnerSession.IsDisposed)
                return false;
            return rec.OwnerSession.NeedsWriteRefresh
                || rec.OwnerScope == null
                || rec.OwnerScope.IsDisposed
                || !ReferenceEquals(rec.OwnerScope, rec.OwnerSession.Scope);
        }

        private void RebindSingleFieldIntoRecord(
            EditorFieldReference freshFieldRef,
            EditorReference freshEditorRef,
            BindingScope freshScope,
            FieldRecord targetRec,
            Action<bool, string> onDone)
        {
            if (freshFieldRef == null || targetRec == null || targetRec.OwnerSession == null
                || targetRec.OwnerSession.IsDisposed || freshScope == null || freshScope.IsDisposed)
            {
                onDone(false, "Entity session expired; reload the entity");
                return;
            }

            string rootName = $"fm27s_{Interlocked.Increment(ref _tempCounter)}";
            Bindings.Key rootKey;
            try
            {
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(freshFieldRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
            }
            catch (Exception ex)
            {
                onDone(false, "Failed to bind refreshed field root: " + ex.Message);
                return;
            }

            Bindings.Key propKey = default;
            bool hasPropKey = false;
            Bindings.ValueChangedCallback propCb = null;
            int phaseDone = 0;
            TypedValue pvVal = null;
            int pvCbCount = 0;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;

            Action cleanup = () =>
            {
                if (hasPropKey && propCb != null)
                {
                    try { var pk = propKey; _bindings.Unbind(ref pk, propCb); } catch { }
                    hasPropKey = false;
                }
                try { var rk = rootKey; _bindings.Remove(ref rk); } catch { }
            };

            Action finishPhase = () =>
            {
                if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                if (maxTimer != null) maxTimer.Cancelled = true;
                var prevSt = Interlocked.Exchange(ref settleTimer, null);
                if (prevSt != null) prevSt.Cancelled = true;

                if (pvVal == null && hasPropKey)
                {
                    try { var pk = propKey; var v = _bindings.Get(ref pk); if (v != null && !v.IsNull) pvVal = v; } catch { }
                }

                if (targetRec.OwnerSession.IsDisposed || freshScope.IsDisposed || !hasPropKey)
                {
                    cleanup();
                    onDone(false, "Entity session expired during refresh");
                    return;
                }

                DynamicReference dynRef = null;
                bool isDyn = false;
                if (pvVal != null && !pvVal.IsNull)
                {
                    try
                    {
                        if (pvVal.DataType != null && pvVal.DataType.Name == "DynamicReference")
                        {
                            isDyn = true;
                            dynRef = pvVal.Get()?.TryCast<DynamicReference>();
                        }
                    }
                    catch { }
                }

                Bindings.Key innerPvKey = default, innerDvKey = default;
                bool hasInnerPvKey = false, hasInnerDvKey = false;
                Bindings.ValueChangedCallback innerPvCb = null, innerDvCb = null;

                if (isDyn && dynRef != null)
                {
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    uint dvId = GetCachedPropertyId("DisplayValue");
                    bool hasPv = false, hasDv = false;
                    try
                    {
                        hasPv = pvId != 0 && dynRef.ContainsKey(pvId);
                        hasDv = dvId != 0 && dynRef.ContainsKey(dvId);
                    }
                    catch { }

                    if (hasPv)
                    {
                        try
                        {
                            innerPvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                            var relPv = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                            innerPvKey = _bindings.Bind(ref propKey, ref relPv, _ownerToken, innerPvCb);
                            hasInnerPvKey = true;
                        }
                        catch { hasInnerPvKey = false; }
                    }
                    if (hasDv)
                    {
                        try
                        {
                            innerDvCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => { });
                            var relDv = Il2CppSystem.MemoryExtensions.AsSpan("DisplayValue");
                            innerDvKey = _bindings.Bind(ref propKey, ref relDv, _ownerToken, innerDvCb);
                            hasInnerDvKey = true;
                        }
                        catch { hasInnerDvKey = false; }
                    }
                }

                bool registered = freshScope.AddRoot(rootKey)
                    && freshScope.AddHandle(propKey, propCb)
                    && (!hasInnerPvKey || freshScope.AddHandle(innerPvKey, innerPvCb))
                    && (!hasInnerDvKey || freshScope.AddHandle(innerDvKey, innerDvCb));

                if (!registered)
                {
                    if (hasInnerDvKey && innerDvCb != null) { try { var k = innerDvKey; _bindings.Unbind(ref k, innerDvCb); } catch { } }
                    if (hasInnerPvKey && innerPvCb != null) { try { var k = innerPvKey; _bindings.Unbind(ref k, innerPvCb); } catch { } }
                    cleanup();
                    onDone(false, "Failed to register refreshed field binding");
                    return;
                }

                targetRec.FieldRef = freshFieldRef;
                targetRec.EditorRef = freshEditorRef;
                targetRec.OwnerScope = freshScope;
                targetRec.RootKey = rootKey;
                targetRec.HasRootKey = true;
                targetRec.PropKey = propKey;
                targetRec.HasPropKey = true;
                targetRec.IsDynamicRef = isDyn || targetRec.IsDynamicRef;
                targetRec.InnerValueKey = innerPvKey;
                targetRec.HasInnerValueKey = hasInnerPvKey;
                targetRec.InnerDisplayKey = innerDvKey;
                targetRec.HasInnerDisplayKey = hasInnerDvKey;
                targetRec.HasRgbKeys = false;
                targetRec.RgbBindAttempted = false;
                string newPid = SafePersistentId(freshFieldRef);
                if (!string.IsNullOrEmpty(newPid)) targetRec.FieldPersistentId = newPid;
                if (targetRec.Kind == "color") TryBindColorRgbKeys(targetRec);
                targetRec.OwnerSession.NeedsWriteRefresh = false;

                onDone(true, null);
            };

            propCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
            {
                if (Volatile.Read(ref phaseDone) != 0)
                {
                    targetRec.NotifyChanged();
                    return;
                }
                pvCbCount++;
                if (v != null && !v.IsNull)
                {
                    pvVal = v;
                    bool settled = LeafSettleHelper.ShouldMarkSettledOnCallback(IsSettledValue(v), IsLikelyLeafPlaceholder(v), pvCbCount);
                    if (settled)
                    {
                        var next = RunDelayed(35, finishPhase);
                        var prev = Interlocked.Exchange(ref settleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                    }
                }
            });

            try
            {
                var rel = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                propKey = _bindings.Bind(ref rootKey, ref rel, _ownerToken, propCb);
                hasPropKey = true;
                var imm = _bindings.Get(ref propKey);
                if (imm != null && !imm.IsNull) pvVal = imm;
            }
            catch (Exception ex)
            {
                cleanup();
                onDone(false, "Failed to bind refreshed PropertyValue: " + ex.Message);
                return;
            }

            maxTimer = RunDelayed(650, finishPhase);
            if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
        }

        private void EnqueueSerializedWrite(Action<Action> work)
        {
            Action run = () =>
            {
                int released = 0;
                DelayedTask watchdog = null;
                Action release = () =>
                {
                    if (Interlocked.Exchange(ref released, 1) != 0) return;
                    var wd = Interlocked.Exchange(ref watchdog, null);
                    if (wd != null) wd.Cancelled = true;
                    if (_writeQueue.Count > 0)
                    {
                        var next = _writeQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _writeBusy = false;
                    }
                };

                watchdog = RunDelayed(26000, () =>
                {
                    if (Volatile.Read(ref released) != 0) return;
                    Plugin.WriteLog("EnqueueSerializedWrite watchdog released stalled write slot after 26s");
                    release();
                });

                try
                {
                    work(release);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("EnqueueSerializedWrite exception: " + ex);
                    release();
                }
            };

            if (_writeBusy)
            {
                _writeQueue.Enqueue(run);
            }
            else
            {
                _writeBusy = true;
                run();
            }
        }

        private void RefreshFieldHandleForWrite(FieldRecord targetRec, Action<bool, string> onDone, bool forceFullRefresh = false)
        {
            if (IsFieldSessionEvicted(targetRec))
            {
                onDone(false, "Entity session expired; reload the entity");
                return;
            }
            if (targetRec.IsTableCell)
            {
                onDone(true, null);
                return;
            }

            var session = targetRec.OwnerSession;
            var ownerRef = targetRec.OwnerRef ?? session?.OwnerRef;
            if (session == null || ownerRef == null)
            {
                onDone(false, "Entity owner reference unavailable");
                return;
            }

            var freshScope = new BindingScope();
            int refreshFinished = 0;
            Action<bool, string> finishRefresh = (ok, err) =>
            {
                if (Interlocked.Exchange(ref refreshFinished, 1) != 0) return;
                if (ok)
                {
                    if (!session.CommitScope(freshScope, _bindings))
                    {
                        try { freshScope.Dispose(_bindings); } catch { }
                        onDone(false, "Entity session expired during refresh");
                        return;
                    }
                    onDone(true, null);
                }
                else
                {
                    try { freshScope.Dispose(_bindings); } catch { }
                    // [v6.0.6] Automatic escalation: if fast path fails (unfocused frame hitch or stale EditorRef),
                    // retry ONCE with full fresh ownerRef.Editor + 300ms settle + full walk before ever failing!
                    if (!forceFullRefresh && !session.IsDisposed)
                    {
                        Plugin.WriteLog($"RefreshFieldHandleForWrite fast-path miss for '{targetRec.Name}' ({err}); escalating to full refresh");
                        RefreshFieldHandleForWrite(targetRec, onDone, true);
                        return;
                    }
                    onDone(false, err);
                }
            };

            int refreshSaveGen = Volatile.Read(ref _saveGeneration);

            Action<EditorReference> proceedWithEditor = freshEditor =>
            {
                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                {
                    finishRefresh(false, "Entity session expired during refresh");
                    return;
                }
                if (freshEditor == null)
                {
                    finishRefresh(false, "EditorReference unavailable during refresh");
                    return;
                }
                session.EditorRef = freshEditor;

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, freshEditor, TypedValue.Create((uint)EditorMode.AllSections));
                }
                catch (Exception ex) { Plugin.WriteLog("RefreshFieldHandleForWrite RefreshIgeProperties warning: " + ex.Message); }

                int postEventDelayMs = forceFullRefresh ? 300 : 140;
                int topListReadTry = 0;
                Action readTopSections = null;
                readTopSections = () =>
                {
                    if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                    {
                        finishRefresh(false, "Entity session expired during refresh");
                        return;
                    }

                    string grp = !string.IsNullOrEmpty(targetRec.SectionGroup) ? targetRec.SectionGroup : "Sections";
                    BindObjProps(freshEditor, new List<string> { grp }, forceFullRefresh ? 750 : 550, true, (edVals, __) =>
                    {
                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                        {
                            finishRefresh(false, "Entity session expired during refresh");
                            return;
                        }

                        var topList = edVals.TryGetValue(grp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                        if (topList.Count == 0)
                        {
                            // Wait once more without firing a duplicate EventFmxRefreshIgeProperties (avoids FM27's 4.5s blank-name guard!)
                            if (topListReadTry == 0)
                            {
                                topListReadTry = 1;
                                RunDelayed(220, readTopSections);
                                return;
                            }
                            finishRefresh(false, "No sections returned during field refresh");
                            return;
                        }

                        // Fallback full/targeted section walk WITH instant pidMatch short-circuit
                        Action runFallbackWalk = () =>
                        {
                            EditorFieldReference pidMatch = null;
                            var nameCandidates = new List<(int order, EditorFieldReference fRef)>();
                            int candSeq = 0;
                            var candLock = new object();
                            int shortCircuited = 0;

                            Action pickAndBind = () =>
                            {
                                if (Interlocked.Exchange(ref shortCircuited, 1) != 0) return;
                                EditorFieldReference chosen = Volatile.Read(ref pidMatch);
                                if (chosen == null)
                                {
                                    lock (candLock)
                                    {
                                        if (nameCandidates.Count > 0)
                                        {
                                            nameCandidates.Sort((a, b) => a.order.CompareTo(b.order));
                                            int occ = Math.Max(0, Math.Min(targetRec.PathNameOccurrence, nameCandidates.Count - 1));
                                            chosen = nameCandidates[occ].fRef;
                                        }
                                    }
                                }
                                if (chosen == null)
                                {
                                    finishRefresh(false, $"Could not locate refreshed field '{targetRec.Name}'");
                                    return;
                                }
                                RebindSingleFieldIntoRecord(chosen, freshEditor, freshScope, targetRec, finishRefresh);
                            };

                            Action<List<EditorFieldReference>, string, int, HashSet<string>, bool, Action> walkTargeted = null;
                            walkTargeted = (sections, pathPrefix, depth, ancestors, strictPath, walkDone) =>
                            {
                                if (sections == null || sections.Count == 0 || session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref shortCircuited) != 0)
                                {
                                    walkDone();
                                    return;
                                }

                                var toWalk = new List<(EditorFieldReference secRef, string spid)>(sections.Count);
                                for (int i = 0; i < sections.Count; i++)
                                {
                                    var sRef = sections[i];
                                    if (sRef == null) continue;
                                    string spid = SafePersistentId(sRef);
                                    if (!string.IsNullOrEmpty(spid) && ancestors.Contains(spid)) continue;
                                    toWalk.Add((sRef, spid));
                                }
                                if (toWalk.Count == 0) { walkDone(); return; }

                                int rem = toWalk.Count;
                                Action oneDone = () => { if (Interlocked.Decrement(ref rem) == 0) walkDone(); };

                                for (int i = 0; i < toWalk.Count; i++)
                                {
                                    var secRef = toWalk[i].secRef;
                                    string spid = toWalk[i].spid;
                                    BindObjProps(secRef, new List<string> { "Name", "Fields", "Sections", "SegmentedSections" }, 450, true, (sVals, ___) =>
                                    {
                                        bool delegated = false;
                                        try
                                        {
                                            if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref shortCircuited) != 0) return;

                                            string secName = TvToStr(sVals.GetValueOrDefault("Name"));
                                            string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                                            if (strictPath && !WriteRefreshPathHelper.IsPathAncestorOrMatch(curPath, targetRec.PathLabel))
                                                return;

                                            var fields = sVals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                                            var subSecs = sVals.TryGetValue("Sections", out var subtv) ? ExtractRefList(subtv) : new List<EditorFieldReference>();
                                            var segSecs = sVals.TryGetValue("SegmentedSections", out var segtv) ? ExtractRefList(segtv) : new List<EditorFieldReference>();

                                            bool exactPath = string.IsNullOrEmpty(targetRec.PathLabel)
                                                || string.Equals(curPath, targetRec.PathLabel, StringComparison.OrdinalIgnoreCase);

                                            // Instant PersistentId match -> short-circuit immediately without waiting for sibling sections!
                                            if (fields.Count > 0 && !string.IsNullOrEmpty(targetRec.FieldPersistentId))
                                            {
                                                for (int j = 0; j < fields.Count; j++)
                                                {
                                                    var lf = fields[j];
                                                    if (lf != null && string.Equals(SafePersistentId(lf), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                                    {
                                                        if (Interlocked.CompareExchange(ref pidMatch, lf, null) == null)
                                                            pickAndBind();
                                                        return;
                                                    }
                                                }
                                            }

                                            bool inspectNames = fields.Count > 0 && (exactPath || !strictPath) && !string.IsNullOrEmpty(targetRec.Name);
                                            var children = new List<EditorFieldReference>(subSecs.Count + segSecs.Count);
                                            children.AddRange(subSecs);
                                            children.AddRange(segSecs);
                                            bool walkChildren = children.Count > 0 && depth < 4;

                                            int branches = (inspectNames ? 1 : 0) + (walkChildren ? 1 : 0);
                                            if (branches == 0) return;
                                            delegated = true;
                                            Action bDone = () => { if (Interlocked.Decrement(ref branches) == 0) oneDone(); };

                                            if (inspectNames)
                                            {
                                                int lCount = Math.Min(fields.Count, MaxLeavesPerSection);
                                                int lRem = lCount;
                                                Action lDone = () => { if (Interlocked.Decrement(ref lRem) == 0) bDone(); };
                                                for (int j = 0; j < lCount; j++)
                                                {
                                                    var lf = fields[j];
                                                    int seqSlot = Interlocked.Increment(ref candSeq);
                                                    if (lf == null) { lDone(); continue; }
                                                    BindObjProps(lf, new List<string> { "Name" }, 300, false, (nv, ____) =>
                                                    {
                                                        try
                                                        {
                                                            string nm = TvToStr(nv.GetValueOrDefault("Name"));
                                                            if (string.Equals(nm, targetRec.Name, StringComparison.OrdinalIgnoreCase))
                                                            {
                                                                lock (candLock) nameCandidates.Add((seqSlot, lf));
                                                            }
                                                        }
                                                        catch { }
                                                        finally { lDone(); }
                                                    });
                                                }
                                            }

                                            if (walkChildren)
                                            {
                                                var nextAnc = new HashSet<string>(ancestors, StringComparer.Ordinal);
                                                if (!string.IsNullOrEmpty(spid)) nextAnc.Add(spid);
                                                walkTargeted(children, curPath, depth + 1, nextAnc, strictPath, bDone);
                                            }
                                        }
                                        catch (Exception ex) { Plugin.WriteLog("RefreshFieldHandleForWrite walk error: " + ex.Message); }
                                        finally { if (!delegated) oneDone(); }
                                    }, freshScope);
                                }
                            };

                            walkTargeted(topList, "", 0, new HashSet<string>(StringComparer.Ordinal), true, () =>
                            {
                                if (Volatile.Read(ref shortCircuited) != 0) return;
                                bool found;
                                lock (candLock) found = Volatile.Read(ref pidMatch) != null || nameCandidates.Count > 0;
                                if (found)
                                {
                                    pickAndBind();
                                }
                                else
                                {
                                    walkTargeted(topList, "", 0, new HashSet<string>(StringComparer.Ordinal), false, pickAndBind);
                                }
                            });
                        };

                        // [v6.0.6] O(depth) Direct Tree-Coordinate Fast-Path (also works on full refresh even if FM27 blanks Names):
                        // Jump straight to targetRec.TreeHops -> targetRec.LeafIndex, binding ONLY 1 property per hop!
                        var hops = targetRec.TreeHops;
                        if (hops != null && hops.Length > 0 && targetRec.LeafIndex >= 0
                            && hops[0].Index >= 0 && hops[0].Index < topList.Count && topList[hops[0].Index] != null)
                        {
                            Action<EditorFieldReference, int> jumpHop = null;
                            jumpHop = (curSec, hopIdx) =>
                            {
                                if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                {
                                    finishRefresh(false, "Entity session expired during refresh");
                                    return;
                                }

                                if (hopIdx >= hops.Length)
                                {
                                    // Final section node: bind ONLY "Fields" (1 property, settles in ~30ms!)
                                    BindObjProps(curSec, new List<string> { "Fields" }, 350, true, (fv, ___) =>
                                    {
                                        if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                        {
                                            finishRefresh(false, "Entity session expired during refresh");
                                            return;
                                        }
                                        var fields = fv.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                                        if (fields.Count == 0)
                                        {
                                            runFallbackWalk();
                                            return;
                                        }

                                        // Check exact leaf index first, then scan this leaf list for exact PID (0ms!)
                                        EditorFieldReference candidate = (targetRec.LeafIndex >= 0 && targetRec.LeafIndex < fields.Count)
                                            ? fields[targetRec.LeafIndex]
                                            : null;

                                        if (!string.IsNullOrEmpty(targetRec.FieldPersistentId))
                                        {
                                            if (candidate != null && string.Equals(SafePersistentId(candidate), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                            {
                                                RebindSingleFieldIntoRecord(candidate, freshEditor, freshScope, targetRec, finishRefresh);
                                                return;
                                            }
                                            for (int j = 0; j < fields.Count; j++)
                                            {
                                                var lf = fields[j];
                                                if (lf != null && string.Equals(SafePersistentId(lf), targetRec.FieldPersistentId, StringComparison.Ordinal))
                                                {
                                                    targetRec.LeafIndex = j;
                                                    RebindSingleFieldIntoRecord(lf, freshEditor, freshScope, targetRec, finishRefresh);
                                                    return;
                                                }
                                            }
                                        }

                                        // PID absent or rotated: verify single candidate's Name in 1 tiny bind (~30ms)
                                        if (candidate != null && !string.IsNullOrEmpty(targetRec.Name))
                                        {
                                            BindObjProps(candidate, new List<string> { "Name" }, 250, false, (nv, ____) =>
                                            {
                                                string nm = TvToStr(nv.GetValueOrDefault("Name"));
                                                if (string.Equals(nm, targetRec.Name, StringComparison.OrdinalIgnoreCase))
                                                {
                                                    RebindSingleFieldIntoRecord(candidate, freshEditor, freshScope, targetRec, finishRefresh);
                                                }
                                                else
                                                {
                                                    runFallbackWalk();
                                                }
                                            });
                                            return;
                                        }

                                        runFallbackWalk();
                                    }, freshScope);
                                    return;
                                }

                                // Intermediate section hop: bind ONLY the exact child list prop ("Sections" or "SegmentedSections")
                                string nextProp = !string.IsNullOrEmpty(hops[hopIdx].ListProp) ? hops[hopIdx].ListProp : "Sections";
                                int nextIdx = hops[hopIdx].Index;
                                BindObjProps(curSec, new List<string> { nextProp }, 350, true, (sv, ___) =>
                                {
                                    if (session.IsDisposed || freshScope.IsDisposed || Volatile.Read(ref _saveGeneration) != refreshSaveGen)
                                    {
                                        finishRefresh(false, "Entity session expired during refresh");
                                        return;
                                    }
                                    var nextList = sv.TryGetValue(nextProp, out var ntv) ? ExtractRefList(ntv) : new List<EditorFieldReference>();
                                    if (nextIdx >= 0 && nextIdx < nextList.Count && nextList[nextIdx] != null)
                                    {
                                        jumpHop(nextList[nextIdx], hopIdx + 1);
                                    }
                                    else
                                    {
                                        runFallbackWalk();
                                    }
                                }, freshScope);
                            };

                            jumpHop(topList[hops[0].Index], 1);
                        }
                        else
                        {
                            runFallbackWalk();
                        }
                    }, freshScope, SectionsSettleDebounceMs);
                };

                RunDelayed(postEventDelayMs, readTopSections);
            };

            // [v6.0.6] Reuse cached session.EditorRef on fast path (saves ~60-100ms); re-bind ownerRef.Editor on full refresh
            if (!forceFullRefresh && session.EditorRef != null)
            {
                proceedWithEditor(session.EditorRef);
            }
            else
            {
                BindObjProps(ownerRef, new List<string> { "Editor" }, 550, true, (metaVals, _) =>
                {
                    EditorReference freshEditor = null;
                    try { freshEditor = metaVals.TryGetValue("Editor", out var edTv) ? edTv?.Get()?.TryCast<EditorReference>() : null; } catch { }
                    proceedWithEditor(freshEditor);
                }, freshScope);
            }
        }

        // [v6.0.6 + v6.1.0] Shared single-field commit:
        // 1) Hybrid Native-RAM Turbo Fast Path (<0.1ms) for verified flat numeric Person fields (zero hardcoded RVAs, triple safety gate)
        // 2) Automatic Native Bridge fallback with handle refresh & silent-drop self-healing retry
        private void ExecuteFieldWriteWithAutoHeal(
            FieldRecord rec,
            string val,
            Action<bool, string, string, string, string> onDone)
        {
            if (IsFieldSessionEvicted(rec))
            {
                onDone(false, "", "", "Entity session expired; reload the entity", "session_evicted");
                return;
            }

            if (MoneyOverflowGuard.TryDetectOverflow(rec?.Kind, rec?.Name, val, out string overflowErr))
            {
                onDone(false, "", "", overflowErr, "money_overflow");
                return;
            }

            if (_ramEngine.TryWriteField(rec, val, out var ramRes))
            {
                if (rec.OwnerSession != null)
                {
                    rec.OwnerSession.NeedsWriteRefresh = true;
                    ScheduleDebouncedRamUiRefresh(rec.OwnerSession);
                }
                onDone(true, ramRes.WrittenValue, ramRes.DisplayValue, null, null);
                return;
            }

            string preVal = rec.Value ?? "";

            Action<int> runAttempt = null;
            runAttempt = attempt =>
            {
                if (IsFieldSessionEvicted(rec))
                {
                    onDone(false, "", "", "Entity session expired; reload the entity", "session_evicted");
                    return;
                }

                Action doApply = () =>
                {
                    if (!ApplySingleFieldWrite(rec, val, out var err, out var errCode))
                    {
                        bool isValidationError = rec.IsReadOnly
                            || (!string.IsNullOrEmpty(err)
                                && (err.IndexOf("read-only", StringComparison.OrdinalIgnoreCase) >= 0
                                    || err.IndexOf("Invalid ", StringComparison.OrdinalIgnoreCase) >= 0
                                    || err.IndexOf("out of range", StringComparison.OrdinalIgnoreCase) >= 0));
                        if (attempt == 0 && !rec.IsTableCell && !isValidationError && !string.Equals(errCode, "session_evicted", StringComparison.Ordinal) && rec.OwnerSession != null && !rec.OwnerSession.IsDisposed)
                        {
                            rec.OwnerSession.NeedsWriteRefresh = true;
                            runAttempt(1);
                            return;
                        }
                        onDone(false, "", "", err, errCode);
                        return;
                    }

                    if (!rec.IsTableCell && rec.OwnerSession != null)
                        rec.OwnerSession.NeedsWriteRefresh = true;

                    WaitForWriteSettle(new List<FieldRecord> { rec }, () =>
                    {
                        string currentVal = val;
                        string currentDisplay = val;
                        try
                        {
                            ReadBackFieldSync(rec, val, out currentVal, out currentDisplay);
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal readback warning ({rec.Name}): {ex.Message}");
                            currentVal = val;
                            currentDisplay = val;
                        }

                        // [v6.0.6 + v6.0.7] Silent-drop self-healing & honest write_rejected reporting:
                        // - attempt 0: if C++ ignored a numeric/cash/bool write and returned unchanged preVal,
                        //   force a full fresh handle refresh and retry ONCE transparently.
                        // - attempt > 0 (or non-healable): if readback STILL stayed at preVal, FM27 C++ rejected/locked
                        //   the write — report ok:false + code:"write_rejected" with the real currentVal!
                        bool canAutoHeal = rec.OwnerSession != null && !rec.OwnerSession.IsDisposed;
                        var dropRes = WriteRefreshPathHelper.ResolveSilentDropOutcome(
                            attempt,
                            rec.IsTableCell,
                            canAutoHeal,
                            rec.Kind,
                            preVal,
                            val,
                            currentVal);

                        if (dropRes == WriteRefreshPathHelper.SilentDropResolution.RetryAutoHeal)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal: silent drop on '{rec.Name}' ({preVal} -> {val}, readback={currentVal}); auto-healing once...");
                            rec.OwnerSession.NeedsWriteRefresh = true;
                            runAttempt(1);
                            return;
                        }

                        if (dropRes == WriteRefreshPathHelper.SilentDropResolution.Rejected)
                        {
                            Plugin.WriteLog($"ExecuteFieldWriteWithAutoHeal: write REJECTED by FM27 on '{rec.Name}' ({preVal} -> {val}, readback={currentVal}) on attempt {attempt}; returning write_rejected");
                            onDone(
                                false,
                                currentVal,
                                currentDisplay,
                                WriteRefreshPathHelper.FormatWriteRejectedMessage(rec.Name, currentVal),
                                "write_rejected");
                            return;
                        }

                        onDone(true, currentVal, currentDisplay, null, null);
                    });
                };

                bool forceFull = attempt > 0;
                if (forceFull || NeedsFieldHandleRefresh(rec))
                {
                    RefreshFieldHandleForWrite(rec, (refOk, refErr) =>
                    {
                        if (!refOk)
                        {
                            onDone(false, "", "", refErr ?? "Failed to refresh field handle", null);
                            return;
                        }
                        doApply();
                    }, forceFull);
                }
                else
                {
                    doApply();
                }
            };

            runAttempt(0);
        }

        // ==================== /api/field/set ====================
        private void HandleSetField(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId");
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            // [H-1] Strict missing/null 'value' rejection — NEVER coerce missing/null to ""!
            if (!dict.TryGetValue("value", out string val) || val == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Missing 'value'\"}}");
                return;
            }

            EnqueueSerializedWrite(releaseWrite =>
            {
                Action<string> finish = json =>
                {
                    releaseWrite();
                    onDone(json);
                };

                if (!_fieldMap.TryGetValue(id, out var rec))
                {
                    if (IsEvictedFieldId(id))
                    {
                        finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                    return;
                }

                if (IsFieldSessionEvicted(rec))
                {
                    finish($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }

                ExecuteFieldWriteWithAutoHeal(rec, val, (ok, curVal, curDisp, err, errCode) =>
                {
                    if (!ok)
                    {
                        var sb = new StringBuilder();
                        sb.Append($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)}");
                        if (!string.IsNullOrEmpty(curVal))
                        {
                            sb.Append($",\"value\":{MiniJson.Esc(curVal)},\"currentValue\":{MiniJson.Esc(curVal)},\"displayValue\":{MiniJson.Esc(curDisp ?? curVal)}");
                        }
                        if (!string.IsNullOrEmpty(errCode))
                        {
                            sb.Append($",\"code\":{MiniJson.Esc(errCode)},\"errorCode\":{MiniJson.Esc(errCode)}");
                        }
                        sb.Append($",\"error\":{MiniJson.Esc(err)}}}");
                        finish(sb.ToString());
                        return;
                    }
                    finish($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(curVal)},\"displayValue\":{MiniJson.Esc(curDisp)}}}");
                });
            });
        }

        // ==================== /api/fields/batch ====================
        private void HandleBatchFields(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"applied\":0,\"total\":0,\"error\":{MiniJson.Esc(sysErr)},\"results\":[]}}"); return; }

            if (!MiniJson.TryParseEditsArray(body, out var edits, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"applied\":0,\"total\":0,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)},\"results\":[]}}");
                return;
            }

            if (edits.Count == 0) { onDone("{\"ok\":true,\"applied\":0,\"total\":0,\"results\":[]}"); return; }

            EnqueueSerializedWrite(releaseWrite =>
            {
                int total = edits.Count;
                var resIds = new string[total];
                var resOk = new bool[total];
                var resVals = new string[total];
                var resDisps = new string[total];
                var resErrs = new string[total];
                var resCodes = new string[total];

                Action emitBatch = () =>
                {
                    int okCount = 0;
                    for (int i = 0; i < total; i++) if (resOk[i]) okCount++;
                    var sb = new StringBuilder();
                    sb.Append($"{{\"ok\":{(okCount > 0 ? "true" : "false")},\"applied\":{MiniJson.Num(okCount)},\"total\":{MiniJson.Num(total)},\"results\":[");
                    for (int i = 0; i < total; i++)
                    {
                        if (i > 0) sb.Append(",");
                        sb.Append($"{{\"id\":{MiniJson.Esc(resIds[i] ?? "")},\"ok\":{(resOk[i] ? "true" : "false")},\"value\":{MiniJson.Esc(resVals[i] ?? "")},\"displayValue\":{MiniJson.Esc(resDisps[i] ?? "")},\"error\":{MiniJson.Esc(resErrs[i])}");
                        if (!resOk[i] && !string.IsNullOrEmpty(resVals[i]))
                            sb.Append($",\"currentValue\":{MiniJson.Esc(resVals[i])}");
                        if (!string.IsNullOrEmpty(resCodes[i]))
                            sb.Append($",\"code\":{MiniJson.Esc(resCodes[i])},\"errorCode\":{MiniJson.Esc(resCodes[i])}");
                        sb.Append("}");
                    }
                    sb.Append("]}");
                    releaseWrite();
                    onDone(sb.ToString());
                };

                // [v6.0.6 + v6.1.0] Execute edits sequentially with O(1) trampoline stack depth
                // (prevents stack overflow when Hybrid RAM Turbo completes 50+ edits synchronously in <2ms!)
                Action<int> processNext = null;
                processNext = startIdx =>
                {
                    int idx = startIdx;
                    while (idx < total)
                    {
                        var e = edits[idx];
                        string id = e.GetValueOrDefault("id") ?? e.GetValueOrDefault("fieldId");
                        resIds[idx] = id ?? "";
                        if (string.IsNullOrEmpty(id))
                        {
                            resErrs[idx] = "Missing 'id'";
                            idx++;
                            continue;
                        }
                        if (!e.TryGetValue("value", out string val) || val == null)
                        {
                            resErrs[idx] = "Missing 'value'";
                            idx++;
                            continue;
                        }
                        if (!_fieldMap.TryGetValue(id, out var rec))
                        {
                            if (IsEvictedFieldId(id))
                            {
                                resErrs[idx] = "Entity session expired; reload the entity";
                                resCodes[idx] = "session_evicted";
                            }
                            else
                            {
                                resErrs[idx] = "Unknown field";
                            }
                            idx++;
                            continue;
                        }
                        if (IsFieldSessionEvicted(rec))
                        {
                            resErrs[idx] = "Entity session expired; reload the entity";
                            resCodes[idx] = "session_evicted";
                            idx++;
                            continue;
                        }

                        int curIdx = idx;
                        bool completedSync = false;
                        bool asyncContinuationArmed = false;
                        ExecuteFieldWriteWithAutoHeal(rec, val, (ok, curVal, curDisp, err, code) =>
                        {
                            resOk[curIdx] = ok;
                            resVals[curIdx] = curVal;
                            resDisps[curIdx] = curDisp;
                            resErrs[curIdx] = err;
                            resCodes[curIdx] = code;
                            if (asyncContinuationArmed)
                            {
                                processNext(curIdx + 1);
                            }
                            else
                            {
                                completedSync = true;
                            }
                        });

                        if (completedSync)
                        {
                            idx++;
                            continue;
                        }

                        asyncContinuationArmed = true;
                        return;
                    }

                    emitBatch();
                };

                processNext(0);
            });
        }

        private string ResolvePropertyName(uint propId)
        {
            if (propId == 0) return "";
            try
            {
                var set = SI.Bindable.Reference.Core.PropertyIdentifierSet.Instance;
                if (set != null)
                {
                    var info = set.GetInfo(propId);
                    if (info != null && !string.IsNullOrEmpty(info.Name))
                        return info.Name;
                }
            }
            catch { }
            return "";
        }

        private string TvToOptionValueStr(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var valKeys = new[] { "PropertyValue", "Value", "EnumValue", "Key", "SortValue", "Id", "DisplayValue" };
                    for (int i = 0; i < valKeys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(valKeys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            string s = DynamicValueHelper.SanitizeText(TvToStr(inner));
                            if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                        }
                    }
                    return "";
                }
            }
            catch { }
            return DynamicValueHelper.SanitizeText(TvToStr(tv)).Trim();
        }

        private void ExtractOptionPairFromDynRef(DynamicReference dynOpt, int depth, out string valueStr, out string labelStr, out string discoveredKeys)
        {
            valueStr = "";
            labelStr = "";
            discoveredKeys = "";
            if (dynOpt == null || depth > 2) return;

            var valuePropNames = new[] { "PropertyValue", "Value", "EnumValue", "Key", "SortValue", "Id" };
            var labelPropNames = new[] { "DisplayValue", "DisplayString", "DisplayName", "StringValue", "Name", "Text", "Label", "Title", "Description" };

            for (int i = 0; i < valuePropNames.Length; i++)
            {
                uint pid = GetCachedPropertyId(valuePropNames[i]);
                if (pid == 0) continue;
                try
                {
                    if (dynOpt.TryGetValue(pid, out var tv) && tv != null && !tv.IsNull)
                    {
                        var nested = tv.Get()?.TryCast<DynamicReference>();
                        if (nested != null && depth < 2)
                        {
                            ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                            if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                            if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                        }
                        else
                        {
                            string s = TvToOptionValueStr(tv);
                            if (!string.IsNullOrWhiteSpace(s)) valueStr = s;
                        }
                        if (!string.IsNullOrWhiteSpace(valueStr)) break;
                    }
                }
                catch { }
            }

            for (int i = 0; i < labelPropNames.Length; i++)
            {
                uint pid = GetCachedPropertyId(labelPropNames[i]);
                if (pid == 0) continue;
                try
                {
                    if (dynOpt.TryGetValue(pid, out var tv) && tv != null && !tv.IsNull)
                    {
                        var nested = tv.Get()?.TryCast<DynamicReference>();
                        if (nested != null && depth < 2)
                        {
                            ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                            if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                            if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                        }
                        else
                        {
                            string s = TvToStrOrDyn(tv).Trim();
                            if (!string.IsNullOrWhiteSpace(s)) labelStr = s;
                        }
                        if (!string.IsNullOrWhiteSpace(labelStr)) break;
                    }
                }
                catch { }
            }

            if (WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath(valueStr, labelStr))
                return;

            // Layer 2: Generic SI.Core.Record dictionary enumeration for any non-standard FM27 key names
            var keyLog = new List<string>();
            try
            {
                var en = dynOpt.GetEnumerator();
                while (en.MoveNext())
                {
                    var cur = en.Current;
                    uint kId = cur.Key;
                    var kv = cur.Value;
                    string kName = ResolvePropertyName(kId);
                    if (keyLog.Count < 10)
                        keyLog.Add(string.IsNullOrEmpty(kName) ? $"#{kId}" : kName);
                    if (kv == null || kv.IsNull) continue;

                    var nested = kv.Get()?.TryCast<DynamicReference>();
                    if (nested != null && depth < 2)
                    {
                        ExtractOptionPairFromDynRef(nested, depth + 1, out string nv, out string nl, out _);
                        if (string.IsNullOrWhiteSpace(valueStr) && !string.IsNullOrWhiteSpace(nv)) valueStr = nv;
                        if (string.IsNullOrWhiteSpace(labelStr) && !string.IsNullOrWhiteSpace(nl)) labelStr = nl;
                        continue;
                    }

                    bool isNum = false;
                    try { isNum = kv.TryCast<NumericTypedValue>() != null; } catch { }
                    string s = DynamicValueHelper.SanitizeText(TvToStr(kv)).Trim();
                    if (string.IsNullOrWhiteSpace(s)) continue;

                    string kl = (kName ?? "").ToLowerInvariant();
                    if (kl.Contains("display") || kl.Contains("label") || kl.Contains("text") || kl.Contains("title") || kl.Contains("name") || kl.Contains("string") || kl.Contains("desc"))
                    {
                        if (string.IsNullOrWhiteSpace(labelStr)) labelStr = s;
                    }
                    else if (kl.Contains("value") || kl.Contains("id") || kl.Contains("key") || kl.Contains("enum") || kl.Contains("code") || kl.Contains("index") || isNum)
                    {
                        if (string.IsNullOrWhiteSpace(valueStr)) valueStr = s;
                    }
                    else if (!isNum && string.IsNullOrWhiteSpace(labelStr))
                    {
                        labelStr = s;
                    }
                    else if (string.IsNullOrWhiteSpace(valueStr))
                    {
                        valueStr = s;
                    }
                }
            }
            catch { }
            if (keyLog.Count > 0)
                discoveredKeys = string.Join(",", keyLog);
        }

        // ==================== /api/field/meta (Lazy Enum Options & Metadata) ====================
        private void HandleFieldMeta(string fieldId, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            string id = (fieldId ?? "").Trim();
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id' query parameter\"}");
                return;
            }

            if (!_fieldMap.TryGetValue(id, out var rec))
            {
                if (IsEvictedFieldId(id))
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                return;
            }

            if (IsFieldSessionEvicted(rec))
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            Action<bool> loadMeta = null;
            loadMeta = hasRefreshed =>
            {
                if (rec.FieldRef == null)
                {
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                    return;
                }

                TouchSession(rec.OwnerSession);

                var metaProps = new List<string> { "Options", "MinValue", "MaxValue", "Hint", "IsOptional", "IsOptionalFieldTicked" };
                BindObjProps(rec.FieldRef, metaProps, 900, false, (vals, _) =>
                {
                    try
                    {
                        string hint = TvToStr(vals.GetValueOrDefault("Hint"));
                        string minVal = TvToStrOrDyn(vals.GetValueOrDefault("MinValue"));
                        string maxVal = TvToStrOrDyn(vals.GetValueOrDefault("MaxValue"));
                        bool isOptional = TvToBool(vals.GetValueOrDefault("IsOptional"));
                        bool isTicked = TvToBool(vals.GetValueOrDefault("IsOptionalFieldTicked"));

                        var optList = vals.GetValueOrDefault("Options")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        if (optList == null || optList.Count == 0)
                        {
                            if (!hasRefreshed && NeedsFieldHandleRefresh(rec))
                            {
                                RefreshFieldHandleForWrite(rec, (refOk, _) =>
                                {
                                    if (refOk) { loadMeta(true); return; }
                                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                                });
                                return;
                            }
                            onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                            return;
                        }

                        int optCount = Math.Min(optList.Count, MaxFieldMetaOptions);
                        var optJsons = new string[optCount];
                        var asyncPending = new List<(int slot, Il2CppSystem.Object obj, string seedVal, string seedLbl)>();
                        bool loggedDynSchema = false;

                        for (int i = 0; i < optCount; i++)
                        {
                            var itemTv = optList[i];
                            if (itemTv == null || itemTv.IsNull) continue;

                            string seedV = "", seedL = "";
                            DynamicReference dynOpt = null;
                            try { dynOpt = itemTv.Get()?.TryCast<DynamicReference>(); } catch { }
                            if (dynOpt != null)
                            {
                                ExtractOptionPairFromDynRef(dynOpt, 0, out seedV, out seedL, out string discoveredKeys);
                                if (!loggedDynSchema && !string.IsNullOrEmpty(discoveredKeys))
                                {
                                    loggedDynSchema = true;
                                    Plugin.WriteLog($"HandleFieldMeta({rec.Name}): dynOpt keys=[{discoveredKeys}] -> v='{seedV}' l='{seedL}'");
                                }
                                if (WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath(seedV, seedL))
                                {
                                    optJsons[i] = $"{{\"value\":{MiniJson.Esc(seedV)},\"label\":{MiniJson.Esc(seedL)}}}";
                                    continue;
                                }
                            }

                            // Scalar option (number / string / bool)
                            bool isScalar = false;
                            try
                            {
                                if (itemTv.TryCast<NumericTypedValue>() != null) isScalar = true;
                                else if (itemTv.DataType != null && (itemTv.DataType.Name == "String" || itemTv.DataType.Name == "Boolean")) isScalar = true;
                            }
                            catch { }

                            if (isScalar)
                            {
                                string s = TvToStr(itemTv);
                                if (WriteRefreshPathHelper.IsUsableOption(s, s))
                                    optJsons[i] = $"{{\"value\":{MiniJson.Esc(s)},\"label\":{MiniJson.Esc(s)}}}";
                                continue;
                            }

                            var rawObj = itemTv.Get();
                            if (rawObj != null)
                                asyncPending.Add((i, rawObj, seedV, seedL));
                            else if (WriteRefreshPathHelper.IsUsableOption(seedV, seedL))
                            {
                                string fv = string.IsNullOrWhiteSpace(seedV) ? seedL : seedV;
                                string fl = string.IsNullOrWhiteSpace(seedL) ? seedV : seedL;
                                optJsons[i] = $"{{\"value\":{MiniJson.Esc(fv.Trim())},\"label\":{MiniJson.Esc(fl.Trim())}}}";
                            }
                        }

                        Action emitMeta = () =>
                        {
                            var valid = optJsons.Where(x => x != null).ToList();
                            if (valid.Count == 0 && !hasRefreshed && NeedsFieldHandleRefresh(rec))
                            {
                                RefreshFieldHandleForWrite(rec, (refOk, _) =>
                                {
                                    if (refOk) { loadMeta(true); return; }
                                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                                });
                                return;
                            }
                            onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[{string.Join(",", valid)}]}}");
                        };

                        if (asyncPending.Count == 0)
                        {
                            emitMeta();
                            return;
                        }

                        // Layer 3: Resolve lazy DynamicReference / DisplayValuePair options in bounded waves of 20
                        var pairProps = new List<string> { "PropertyValue", "DisplayValue" };
                        const int OptWaveSize = 20;
                        Action<int> runOptWave = null;
                        runOptWave = offset =>
                        {
                            if (offset >= asyncPending.Count)
                            {
                                emitMeta();
                                return;
                            }
                            int batchCount = Math.Min(OptWaveSize, asyncPending.Count - offset);
                            int rem = batchCount;
                            for (int wi = 0; wi < batchCount; wi++)
                            {
                                var entry = asyncPending[offset + wi];
                                BindObjProps(entry.obj, pairProps, 650, false, (ov, __) =>
                                {
                                    try
                                    {
                                        string vStr = entry.seedVal ?? "";
                                        string lStr = entry.seedLbl ?? "";

                                        var pvTv = ov.GetValueOrDefault("PropertyValue");
                                        var dvTv = ov.GetValueOrDefault("DisplayValue");

                                        if (pvTv != null && !pvTv.IsNull)
                                        {
                                            var nestedPv = pvTv.Get()?.TryCast<DynamicReference>();
                                            if (nestedPv != null)
                                            {
                                                ExtractOptionPairFromDynRef(nestedPv, 1, out string nv, out string nl, out string _unusedKeys);
                                                if (!string.IsNullOrWhiteSpace(nv)) vStr = nv;
                                                if (string.IsNullOrWhiteSpace(lStr) && !string.IsNullOrWhiteSpace(nl)) lStr = nl;
                                            }
                                            else
                                            {
                                                string pvStr = TvToOptionValueStr(pvTv);
                                                if (!string.IsNullOrWhiteSpace(pvStr)) vStr = pvStr;
                                            }
                                        }

                                        if (dvTv != null && !dvTv.IsNull)
                                        {
                                            string dvStr = TvToStrOrDyn(dvTv).Trim();
                                            if (!string.IsNullOrWhiteSpace(dvStr)) lStr = dvStr;
                                        }

                                        if (string.IsNullOrWhiteSpace(lStr)) lStr = vStr;
                                        if (string.IsNullOrWhiteSpace(vStr)) vStr = lStr;
                                        if (WriteRefreshPathHelper.IsUsableOption(vStr, lStr))
                                            optJsons[entry.slot] = $"{{\"value\":{MiniJson.Esc(vStr.Trim())},\"label\":{MiniJson.Esc(lStr.Trim())}}}";
                                    }
                                    finally
                                    {
                                        if (Interlocked.Decrement(ref rem) == 0)
                                            runOptWave(offset + batchCount);
                                    }
                                });
                            }
                        };
                        runOptWave(0);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleFieldMeta error: " + ex);
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            };

            loadMeta(false);
        }

        // ==================== /api/field/optional ====================
        private void HandleFieldOptional(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var sysErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sysErr)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string id = dict.GetValueOrDefault("id") ?? dict.GetValueOrDefault("fieldId");
            if (string.IsNullOrEmpty(id))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'id'\"}");
                return;
            }

            if (!dict.TryGetValue("ticked", out string tickedStr) || tickedStr == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Missing 'ticked'\"}}");
                return;
            }

            string tNorm = tickedStr.Trim();
            bool ticked;
            if (tNorm.Equals("true", StringComparison.OrdinalIgnoreCase) || tNorm == "1") ticked = true;
            else if (tNorm.Equals("false", StringComparison.OrdinalIgnoreCase) || tNorm == "0") ticked = false;
            else
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Invalid boolean 'ticked': " + tickedStr)}}}");
                return;
            }

            EnqueueSerializedWrite(releaseWrite =>
            {
                Action<string> finishOpt = json =>
                {
                    releaseWrite();
                    onDone(json);
                };

                if (!_fieldMap.TryGetValue(id, out var rec))
                {
                    if (IsEvictedFieldId(id))
                    {
                        finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                        return;
                    }
                    finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc("Unknown field id '" + id + "'")}}}");
                    return;
                }

                if (IsFieldSessionEvicted(rec))
                {
                    finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                    return;
                }

                Action toggleOptional = () =>
                {
                    if (rec.FieldRef == null)
                    {
                        finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                        return;
                    }

                    TouchSession(rec.OwnerSession);

                    var tmpScope = new BindingScope();
                    BindObjProps(rec.FieldRef, new List<string> { "IsOptionalFieldTicked" }, 450, true, (_, keys) =>
                    {
                        try
                        {
                            if (!keys.TryGetValue("IsOptionalFieldTicked", out var k))
                            {
                                tmpScope.Dispose(_bindings);
                                finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Failed to bind IsOptionalFieldTicked\"}}");
                                return;
                            }

                            var setKey = k;
                            _bindings.Set(ref setKey, TypedValue.Create(ticked), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);
                            if (!rec.IsTableCell && rec.OwnerSession != null)
                                rec.OwnerSession.NeedsWriteRefresh = true;

                            RunDelayed(200, () =>
                            {
                                bool readBack = ticked;
                                try
                                {
                                    var rk = k;
                                    var rtv = _bindings.Get(ref rk);
                                    if (rtv != null && !rtv.IsNull)
                                        readBack = TvToBool(rtv);
                                }
                                catch { }
                                finally
                                {
                                    tmpScope.Dispose(_bindings);
                                }
                                finishOpt($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"ticked\":{(readBack ? "true" : "false")}}}");
                            });
                        }
                        catch (Exception ex)
                        {
                            tmpScope.Dispose(_bindings);
                            finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                        }
                    }, tmpScope);
                };

                if (NeedsFieldHandleRefresh(rec))
                {
                    RefreshFieldHandleForWrite(rec, (refOk, refErr) =>
                    {
                        if (!refOk)
                        {
                            finishOpt($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(refErr ?? "Failed to refresh field handle")}}}");
                            return;
                        }
                        toggleOptional();
                    });
                }
                else
                {
                    toggleOptional();
                }
            });
        }

        // ==================== Payload Conversion ====================
        private static TypedValue BuildTypedValueFromPayload(string rawVal, string explicitType)
        {
            ActionPayloadHelper.ClassifyPayload(
                rawVal,
                explicitType,
                out var kind,
                out bool bv,
                out int iv,
                out long lv,
                out double dv,
                out string sv);

            switch (kind)
            {
                case PayloadKind.Bool: return TypedValue.Create(bv);
                case PayloadKind.Int32: return TypedValue.Create(iv);
                case PayloadKind.Int64: return TypedValue.Create(lv);
                case PayloadKind.Double: return TypedValue.Create(dv);
                case PayloadKind.String: return TypedValue.Create(sv ?? "");
                default: return TypedValue.Null;
            }
        }

        // ==================== /api/action (1-Click FMRTE + Canonical Actions!) ====================
        private void HandleAction(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string actionName = (dict.GetValueOrDefault("action") ?? "").Trim();
            string target = (dict.GetValueOrDefault("target") ?? "team").Trim();
            string refKey = dict.GetValueOrDefault("refKey");
            string payloadType = dict.GetValueOrDefault("payloadType") ?? dict.GetValueOrDefault("type");

            if (string.IsNullOrEmpty(actionName)
                || !Enum.TryParse<ActionID>(actionName, true, out var actionId)
                || !Enum.IsDefined(typeof(ActionID), actionId)
                || actionId == ActionID.None)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Unknown or invalid ActionID: " + actionName)}}}");
                return;
            }

            dict.TryGetValue("canonical", out string canonicalRaw);
            if (!MoveValidationHelper.TryParseOptionalBool(canonicalRaw, "canonical", out bool? explicitCanonical, out string canErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(canErr)}}}");
                return;
            }
            bool useCanonical = CanonicalActionHelper.ShouldUseCanonicalExecution(actionId, explicitCanonical);

            int choiceIndex = 0;
            if (dict.TryGetValue("choiceIndex", out string ciRaw) && !string.IsNullOrWhiteSpace(ciRaw)
                && int.TryParse(ciRaw.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedCi) && parsedCi >= 0)
            {
                choiceIndex = parsedCi;
            }

            bool isTeamContainerDefault = string.IsNullOrWhiteSpace(refKey)
                && (actionId.ToString().StartsWith("TeamContainer", StringComparison.OrdinalIgnoreCase)
                    || actionId.ToString().StartsWith("Club", StringComparison.OrdinalIgnoreCase))
                && (string.IsNullOrEmpty(target) || target.Equals("team", StringComparison.OrdinalIgnoreCase));

            if (isTeamContainerDefault)
                target = "club";
            else if (string.IsNullOrWhiteSpace(refKey)
                && (actionId == ActionID.HumanClubResign || actionId == ActionID.HumanNationResign)
                && (string.IsNullOrEmpty(target) || target.Equals("team", StringComparison.OrdinalIgnoreCase)))
                target = "manager";

            TypedValue payload = TypedValue.Null;
            if (dict.TryGetValue("value", out string valRaw))
                payload = BuildTypedValueFromPayload(valRaw, payloadType);

            Action<InteropReference> dispatchDirect = targetRef =>
            {
                try
                {
                    _interop.SendEvent((uint)actionId, targetRef, payload);
                    Plugin.WriteLog($"Action executed (direct): {actionName} ({MiniJson.Num((uint)actionId)}) on {SafePersistentId(targetRef)}");
                    onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":false}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            };

            Action<InteropReference> dispatchCanonical = targetRef =>
            {
                EnsureContextRefsThen(() =>
                {
                    var mgrRef = _cachedMgrRef;
                    InteropReference gameRef = null;
                    try { gameRef = GameReference.Instance; } catch { }

                    Action<string, string> failCanonical = (code, msg) =>
                    {
                        Plugin.WriteLog($"Action failed (canonical): {actionName} ({MiniJson.Num((uint)actionId)}) on {SafePersistentId(targetRef)} -> [{code}] {msg}");
                        onDone($"{{\"ok\":false,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":true,\"code\":{MiniJson.Esc(code)},\"errorCode\":{MiniJson.Esc(code)},\"error\":{MiniJson.Esc(msg)}}}");
                    };

                    Action<InteropReference> runWithGame = gRef =>
                    {
                        if (gRef == null || mgrRef == null)
                        {
                            failCanonical("action_context_missing", "FM27 game or manager context is not ready");
                            return;
                        }

                        var actionScope = new BindingScope();
                        try
                        {
                            var recordsList = new Il2CppSystem.Collections.Generic.List<TypedValue>();
                            recordsList.Add(TypedValue.Create(targetRef));
                            var recordsTv = TypedValue.Create(recordsList);

                            var extraCtx = new Dictionary<string, TypedValue>
                            {
                                ["Records"] = recordsTv,
                                ["ID"] = TypedValue.Create((uint)actionId)
                            };

                            BindObjPropsWithContextCore(
                                gRef,
                                new List<string> { "Action" },
                                450,
                                true,
                                mgrRef,
                                _cachedTeamRef,
                                _cachedClubRef,
                                extraCtx,
                                actionScope,
                                SettleDebounceMs,
                                (actVals, _, __) =>
                                {
                                    var actionRef = actVals.GetValueOrDefault("Action")?.Get()?.TryCast<InteropReference>();
                                    if (actionRef == null)
                                    {
                                        actionScope.Dispose(_bindings);
                                        failCanonical("action_unavailable", "FM27 did not return an ActionReference for this target");
                                        return;
                                    }

                                    var itemCtx = new Dictionary<string, TypedValue>
                                    {
                                        ["Records"] = recordsTv
                                    };
                                    BindObjPropsWithContextCore(
                                        actionRef,
                                        new List<string> { "Items" },
                                        450,
                                        true,
                                        mgrRef,
                                        _cachedTeamRef,
                                        _cachedClubRef,
                                        itemCtx,
                                        actionScope,
                                        SettleDebounceMs,
                                        (itemVals, ___, ____) =>
                                        {
                                            try
                                            {
                                                var itemsList = itemVals.GetValueOrDefault("Items")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                if (itemsList == null || itemsList.Count == 0)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    failCanonical("action_unavailable", "Action is not available for this target in FM27");
                                                    return;
                                                }

                                                // Pick first executable item (or submenu with ChildList), falling back to itemsList[0]
                                                // so disabled-item hints are still surfaced accurately.
                                                DynamicReference selectedRoot = null;
                                                for (int ii = 0; ii < itemsList.Count; ii++)
                                                {
                                                    var dyn = itemsList[ii]?.Get()?.TryCast<DynamicReference>();
                                                    if (dyn == null) continue;
                                                    if (selectedRoot == null) selectedRoot = dyn;
                                                    var candidateEv = TvToLong(ReadDynamicProp(dyn, "Event", 0x6576656Eu));
                                                    var candidateChildren = ReadDynamicProp(dyn, "ChildList")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                    bool candidateDisabled = TvToBool(ReadDynamicProp(dyn, "Disabled", 0x3732366Au));
                                                    if (!candidateDisabled && ((candidateEv.HasValue && candidateEv.Value > 0) || (candidateChildren != null && candidateChildren.Count > 0)))
                                                    {
                                                        selectedRoot = dyn;
                                                        break;
                                                    }
                                                }

                                                if (selectedRoot == null)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    failCanonical("action_unavailable", "FM27 returned no valid action item for this target");
                                                    return;
                                                }

                                                DynamicReference activeItem = selectedRoot;
                                                var childListTv = ReadDynamicProp(selectedRoot, "ChildList");
                                                var childList = childListTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                                if (childList != null && childList.Count > 0)
                                                {
                                                    int cIdx = Math.Min(Math.Max(0, choiceIndex), childList.Count - 1);
                                                    var childDyn = childList[cIdx]?.Get()?.TryCast<DynamicReference>();
                                                    if (childDyn != null) activeItem = childDyn;
                                                }

                                                var disabledTv = ReadDynamicProp(activeItem, "Disabled", 0x3732366Au);
                                                if (disabledTv != null && TvToBool(disabledTv))
                                                {
                                                    string hint = TvToStr(ReadDynamicProp(activeItem, "Hint", 0x68696E74u));
                                                    actionScope.Dispose(_bindings);
                                                    string msg = !string.IsNullOrEmpty(hint) ? hint : "Action currently disabled by FM27";
                                                    failCanonical("action_disabled", msg);
                                                    return;
                                                }

                                                var evTv = ReadDynamicProp(activeItem, "Event", 0x6576656Eu);
                                                long? evLong = TvToLong(evTv);
                                                uint itemEvent = (evLong.HasValue && evLong.Value > 0) ? (uint)evLong.Value : 0u;
                                                if (itemEvent == 0u)
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    failCanonical("action_no_event", "FM27 returned no executable event for this action");
                                                    return;
                                                }

                                                var actDataTv = ReadDynamicProp(activeItem, "ActionData", 0x61636474u) ?? TypedValue.Null;
                                                _interop.SendEvent(itemEvent, actionRef, actDataTv);
                                                Plugin.WriteLog($"Action executed (canonical): {actionName} ({MiniJson.Num((uint)actionId)}) -> event {MiniJson.Num(itemEvent)} on {SafePersistentId(targetRef)}");

                                                RunDelayed(120, () =>
                                                {
                                                    actionScope.Dispose(_bindings);
                                                    onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)},\"canonical\":true,\"eventId\":{MiniJson.Num(itemEvent)}}}");
                                                });
                                            }
                                            catch (Exception ex)
                                            {
                                                actionScope.Dispose(_bindings);
                                                failCanonical("action_error", ex.Message);
                                            }
                                        });
                                });
                        }
                        catch (Exception ex)
                        {
                            actionScope.Dispose(_bindings);
                            failCanonical("action_error", ex.Message);
                        }
                    };

                    if (gameRef != null)
                    {
                        runWithGame(gameRef);
                    }
                    else
                    {
                        BindPathAsync("game", 350, false, (_, gtv) => runWithGame(gtv?.Get()?.TryCast<InteropReference>()));
                    }
                });
            };

            Action<InteropReference> dispatch = targetRef =>
            {
                if (useCanonical) dispatchCanonical(targetRef);
                else dispatchDirect(targetRef);
            };

            ResolveEntity(target, refKey, (targetRef, rErr) =>
            {
                if (targetRef != null)
                {
                    dispatch(targetRef);
                    return;
                }

                // Fallback for TeamContainer*/Club* actions when club is null (e.g. managing a national team)
                if (isTeamContainerDefault)
                {
                    ResolveEntity("team", null, (teamRef, tErr) =>
                    {
                        if (teamRef != null)
                        {
                            dispatch(teamRef);
                            return;
                        }
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(tErr ?? rErr ?? "No managed club or team available")}}}");
                    });
                    return;
                }

                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr)}}}");
            });
        }

        // ==================== /api/event (Generic InteropEventIDs Dispatch) ====================
        private void HandleEvent(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string eventName = (dict.GetValueOrDefault("event") ?? "").Trim();
            string target = (dict.GetValueOrDefault("target") ?? "game").Trim();
            string refKey = dict.GetValueOrDefault("refKey");
            string payloadType = dict.GetValueOrDefault("payloadType") ?? dict.GetValueOrDefault("type");

            if (string.IsNullOrEmpty(eventName)
                || !Enum.TryParse<InteropEventIDs>(eventName, true, out var evId)
                || !Enum.IsDefined(typeof(InteropEventIDs), evId)
                || (uint)evId == 0u)
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Unknown or invalid InteropEventID: " + eventName)}}}");
                return;
            }

            TypedValue payload = TypedValue.Null;
            if (dict.TryGetValue("payload", out string pRaw))
                payload = BuildTypedValueFromPayload(pRaw, payloadType);
            else if (dict.TryGetValue("value", out string vRaw))
                payload = BuildTypedValueFromPayload(vRaw, payloadType);

            string normTarget = target.ToLowerInvariant();
            if (normTarget == "ref")
            {
                if (string.IsNullOrWhiteSpace(refKey))
                {
                    onDone("{\"ok\":false,\"error\":\"target='ref' requires 'refKey'\"}");
                    return;
                }
                target = "";
            }

            ResolveEntity(target, refKey, (targetRef, rErr) =>
            {
                if (targetRef == null && normTarget == "game")
                {
                    try { targetRef = GameReference.Instance; } catch { }
                }

                if (targetRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Could not resolve target '" + target + "'")}}}");
                    return;
                }

                try
                {
                    _interop.SendEvent((uint)evId, targetRef, payload);
                    Plugin.WriteLog($"Interop event sent: {evId} ({MiniJson.Num((uint)evId)}) on {SafePersistentId(targetRef)}");
                    onDone($"{{\"ok\":true,\"event\":{MiniJson.Esc(evId.ToString())},\"eventId\":{MiniJson.Num((uint)evId)},\"target\":{MiniJson.Esc(normTarget)}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
        }

        // ==================== /api/move & /api/swap (Future Transfers, Full Loan Clauses, Manager Move, Swap) ====================
        private sealed class MoveClauseOptions
        {
            public string Mode = "permanent";
            public long? Fee;
            public int? SquadNumber;
            public (int y, int m, int d)? TransferDate;
            public (int y, int m, int d)? LoanEndDate;
            public long? LoanMonthlyFee;
            public sbyte? WagePercent;
            public long? FeeToBuy;
            public long? BuyBackPrice;
            public sbyte? SellOnPercent;
            public bool? CanBeRecalled;
            public bool? CanPlayCupMatches;
            public bool? CanPlayAgainstParentClub;
        }

        private static TypedValue CreateFeeTypedValue(long feeVal, TypedValue existingTv)
        {
            try
            {
                var ntv = existingTv?.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    switch (ntv.Value.Kind)
                    {
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return feeVal <= uint.MaxValue ? TypedValue.Create((uint)feeVal) : TypedValue.Create((ulong)feeVal);
                        case DynamicNumber.NumberKind.FloatingPoint:
                            return TypedValue.Create((double)feeVal);
                        case DynamicNumber.NumberKind.SignedWhole:
                            return feeVal <= int.MaxValue ? TypedValue.Create((int)feeVal) : TypedValue.Create(feeVal);
                    }
                }
            }
            catch { }
            return feeVal <= int.MaxValue ? TypedValue.Create((int)feeVal) : TypedValue.Create(feeVal);
        }

        private void WriteMoveProp(
            Dictionary<string, Bindings.Key> mKeys,
            Dictionary<string, TypedValue> mVals,
            string propName,
            TypedValue newVal,
            uint pvId,
            Bindings.SetFlags writeFlags)
        {
            if (mKeys == null || !mKeys.TryGetValue(propName, out var propKey)) return;
            var k = propKey;
            DynamicReference dyn = null;
            try { dyn = mVals.GetValueOrDefault(propName)?.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dyn != null && pvId != 0)
            {
                var upd = new DynamicReference(dyn);
                upd[pvId] = newVal;
                _bindings.Set(ref k, TypedValue.Create(upd), writeFlags);
            }
            else
            {
                _bindings.Set(ref k, newVal, writeFlags);
            }
        }

        private void WriteMoveCashProp(
            Dictionary<string, Bindings.Key> mKeys,
            Dictionary<string, TypedValue> mVals,
            string propName,
            long amount,
            uint pvId,
            Bindings.SetFlags writeFlags)
        {
            if (mKeys == null || !mKeys.TryGetValue(propName, out var propKey)) return;
            var k = propKey;
            var curTv = mVals.GetValueOrDefault(propName);
            DynamicReference dyn = null;
            try { dyn = curTv?.Get()?.TryCast<DynamicReference>(); } catch { }
            if (dyn != null && pvId != 0)
            {
                dyn.TryGetValue(pvId, out var existingInner);
                var upd = new DynamicReference(dyn);
                upd[pvId] = CreateFeeTypedValue(amount, existingInner);
                _bindings.Set(ref k, TypedValue.Create(upd), writeFlags);
            }
            else
            {
                _bindings.Set(ref k, CreateFeeTypedValue(amount, curTv), writeFlags);
            }
        }

        private void ExecuteMoveCore(
            InteropReference personRef,
            InteropReference destTeamRef,
            InteropReference destClubCtx,
            InteropReference mgrRef,
            MoveClauseOptions opts,
            Action<bool, string> onComplete)
        {
            if (personRef == null) { onComplete(false, "Missing person reference"); return; }
            if (destTeamRef == null) { onComplete(false, "Could not resolve destination MainTeam"); return; }
            if (mgrRef == null) { onComplete(false, "Could not resolve active manager context (game.GameCurrentManager)"); return; }

            bool isLoan = string.Equals(opts?.Mode, "loan", StringComparison.OrdinalIgnoreCase);
            var moveEventId = isLoan
                ? InteropEventIDs.EventFmxMoveToTeamOnLoan
                : InteropEventIDs.EventFmxMoveToTeam;

            var moveScope = new BindingScope();

            Action<InteropReference> dispatchMoveEvent = moveRef =>
            {
                try
                {
                    _interop.SendEvent((uint)moveEventId, moveRef, TypedValue.Null);
                }
                catch (Exception ex)
                {
                    moveScope.Dispose(_bindings);
                    onComplete(false, ex.Message);
                    return;
                }

                RunDelayed(180, () =>
                {
                    moveScope.Dispose(_bindings);
                    onComplete(true, null);
                });
            };

            Action<InteropReference> runMoveSession = moveRef =>
            {
                if (moveRef == null)
                {
                    moveScope.Dispose(_bindings);
                    onComplete(false, "IGEMovePerson session not available for this person");
                    return;
                }

                bool setSq = opts?.SquadNumber != null && MoveValidationHelper.IsValidSquadNumber(opts.SquadNumber.Value);
                bool setFee = opts?.Fee != null && opts.Fee.Value >= 0;
                bool setTransferDate = !isLoan && opts?.TransferDate != null;
                bool setLoanEndDate = isLoan && opts?.LoanEndDate != null;
                bool setLoanMonthlyFee = opts?.LoanMonthlyFee != null && opts.LoanMonthlyFee.Value > 0;
                bool setWagePct = opts?.WagePercent != null;
                bool setFeeToBuy = opts?.FeeToBuy != null && opts.FeeToBuy.Value > 0;
                bool setBuyBack = opts?.BuyBackPrice != null && opts.BuyBackPrice.Value > 0;
                bool setSellOn = opts?.SellOnPercent != null && opts.SellOnPercent.Value >= 1;
                bool setRecalled = opts?.CanBeRecalled != null;
                bool setCupMatches = opts?.CanPlayCupMatches != null;
                bool setAgainstParent = opts?.CanPlayAgainstParentClub != null;

                bool anyClause = setSq || setFee || setTransferDate || setLoanEndDate
                    || setLoanMonthlyFee || setWagePct || setFeeToBuy || setBuyBack
                    || setSellOn || setRecalled || setCupMatches || setAgainstParent;

                if (!anyClause)
                {
                    dispatchMoveEvent(moveRef);
                    return;
                }

                var moveProps = new List<string>(16);
                if (setSq) { moveProps.Add("SquadNumberEnabled"); moveProps.Add("SquadNumber"); }
                if (setFee) { moveProps.Add("TransferFee"); }
                if (setTransferDate) { moveProps.Add("EarliestIGETransferDate"); moveProps.Add("LatestIGETransferDate"); moveProps.Add("Date"); }
                if (setLoanEndDate) { moveProps.Add("EarliestIGETransferDate"); moveProps.Add("EndDate"); }
                if (setLoanMonthlyFee) { moveProps.Add("MonthlyFeeEnabled"); moveProps.Add("LoanPlayingMonthlyFee"); }
                if (setWagePct) { moveProps.Add("PercentageOfWagesPaidByLoaningClubEnabled"); moveProps.Add("PercentageOfWagesPaidByLoaningClub"); }
                if (setFeeToBuy) { moveProps.Add("FeeToBuyEnabled"); moveProps.Add("FeeToBuy"); }
                if (setBuyBack) { moveProps.Add("BuyBackPriceEnabled"); moveProps.Add("BuyBackPrice"); }
                if (setSellOn) { moveProps.Add("PercentageOfNextSaleEnabled"); moveProps.Add("PercentageOfNextSale"); }
                if (setRecalled) { moveProps.Add("CanBeRecalled"); }
                if (setCupMatches) { moveProps.Add("CanPlayCupMatches"); }
                if (setAgainstParent) { moveProps.Add("CanPlayAgainstParentClub"); }

                BindObjPropsWithContextCore(
                    moveRef,
                    moveProps,
                    450,
                    true,
                    mgrRef,
                    destTeamRef,
                    destClubCtx ?? _cachedClubRef,
                    null,
                    moveScope,
                    SettleDebounceMs,
                    (mVals, mKeys, _) =>
                    {
                        try
                        {
                            var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                            uint pvId = GetCachedPropertyId("PropertyValue");

                            (int y, int m, int d)? minDate = null;
                            (int y, int m, int d)? maxDate = null;
                            if (setTransferDate || setLoanEndDate)
                            {
                                string earliestStr = FormatDateOrStr(mVals.GetValueOrDefault("EarliestIGETransferDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(earliestStr, out string eIso)
                                    && DateWriteHelper.TryParseIsoDate(eIso, out int ey, out int em, out int ed, out string _))
                                    minDate = (ey, em, ed);
                            }
                            if (setTransferDate)
                            {
                                string latestStr = FormatDateOrStr(mVals.GetValueOrDefault("LatestIGETransferDate"));
                                if (GameDateFormatHelper.TryParseToIsoDate(latestStr, out string lIso)
                                    && DateWriteHelper.TryParseIsoDate(lIso, out int ly, out int lm, out int ld, out string _))
                                    maxDate = (ly, lm, ld);
                            }

                            // CRITICAL PROVEN RULE: ALWAYS set *Enabled = true BEFORE writing its paired property!
                            if (setSq)
                            {
                                WriteMoveProp(mKeys, mVals, "SquadNumberEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "SquadNumber", TypedValue.Create((sbyte)opts.SquadNumber.Value), pvId, writeFlags);
                            }
                            if (setFee)
                            {
                                WriteMoveCashProp(mKeys, mVals, "TransferFee", opts.Fee.Value, pvId, writeFlags);
                            }
                            if (setTransferDate)
                            {
                                var clamped = MoveValidationHelper.ClampDateToRange(opts.TransferDate.Value, minDate, maxDate);
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(clamped.y, clamped.m, clamped.d));
                                WriteMoveProp(mKeys, mVals, "Date", TypedValue.Create<FM.GamePlugin.GameDate>(gd), pvId, writeFlags);
                            }
                            if (setLoanEndDate)
                            {
                                // [MEDIUM-1] Clamp loanEndDate ONLY against minDate — NEVER truncate multi-season loans against LatestIGETransferDate!
                                var clamped = MoveValidationHelper.ClampDateToRange(opts.LoanEndDate.Value, minDate, null);
                                var gd = new FM.GamePlugin.GameDate(new Il2CppSystem.DateTime(clamped.y, clamped.m, clamped.d));
                                WriteMoveProp(mKeys, mVals, "EndDate", TypedValue.Create<FM.GamePlugin.GameDate>(gd), pvId, writeFlags);
                            }
                            if (setLoanMonthlyFee)
                            {
                                WriteMoveProp(mKeys, mVals, "MonthlyFeeEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "LoanPlayingMonthlyFee", opts.LoanMonthlyFee.Value, pvId, writeFlags);
                            }
                            if (setWagePct)
                            {
                                WriteMoveProp(mKeys, mVals, "PercentageOfWagesPaidByLoaningClubEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "PercentageOfWagesPaidByLoaningClub", TypedValue.Create(opts.WagePercent.Value), pvId, writeFlags);
                            }
                            if (setFeeToBuy)
                            {
                                WriteMoveProp(mKeys, mVals, "FeeToBuyEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "FeeToBuy", opts.FeeToBuy.Value, pvId, writeFlags);
                            }
                            if (setBuyBack)
                            {
                                WriteMoveProp(mKeys, mVals, "BuyBackPriceEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveCashProp(mKeys, mVals, "BuyBackPrice", opts.BuyBackPrice.Value, pvId, writeFlags);
                            }
                            if (setSellOn)
                            {
                                WriteMoveProp(mKeys, mVals, "PercentageOfNextSaleEnabled", TypedValue.Create(true), pvId, writeFlags);
                                WriteMoveProp(mKeys, mVals, "PercentageOfNextSale", TypedValue.Create(opts.SellOnPercent.Value), pvId, writeFlags);
                            }
                            if (setRecalled)
                            {
                                WriteMoveProp(mKeys, mVals, "CanBeRecalled", TypedValue.Create(opts.CanBeRecalled.Value), pvId, writeFlags);
                            }
                            if (setCupMatches)
                            {
                                WriteMoveProp(mKeys, mVals, "CanPlayCupMatches", TypedValue.Create(opts.CanPlayCupMatches.Value), pvId, writeFlags);
                            }
                            if (setAgainstParent)
                            {
                                WriteMoveProp(mKeys, mVals, "CanPlayAgainstParentClub", TypedValue.Create(opts.CanPlayAgainstParentClub.Value), pvId, writeFlags);
                            }

                            RunDelayed(140, () => dispatchMoveEvent(moveRef));
                        }
                        catch (Exception ex)
                        {
                            moveScope.Dispose(_bindings);
                            onComplete(false, ex.Message);
                        }
                    });
            };

            try
            {
                string rootName = $"fm27s_move_{Interlocked.Increment(ref _tempCounter)}";
                var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                var rootKey = _bindings.Create(ref rootSpan, Bindings.NodeFlags.None);
                moveScope.AddRoot(rootKey);

                var teamSpan = Il2CppSystem.MemoryExtensions.AsSpan("team");
                var teamNodeKey = _bindings.Set(ref rootKey, ref teamSpan, TypedValue.Create(destTeamRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(teamNodeKey);

                var humanSpan = Il2CppSystem.MemoryExtensions.AsSpan("human");
                var humanNodeKey = _bindings.Set(ref rootKey, ref humanSpan, TypedValue.Create(mgrRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(humanNodeKey);

                var personSpan = Il2CppSystem.MemoryExtensions.AsSpan("person");
                var personNodeKey = _bindings.Set(ref rootKey, ref personSpan, TypedValue.Create(personRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                moveScope.AddRoot(personNodeKey);

                int moveBoundDone = 0;
                InteropReference resolvedMoveRef = null;
                DelayedTask moveMaxTimer = null;
                DelayedTask moveSettleTimer = null;
                Bindings.Key igeMoveKey = default;

                Action finishMoveBind = () =>
                {
                    if (Interlocked.Exchange(ref moveBoundDone, 1) != 0) return;
                    if (moveMaxTimer != null) moveMaxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref moveSettleTimer, null);
                    if (ps != null) ps.Cancelled = true;

                    var finalRef = Volatile.Read(ref resolvedMoveRef);
                    if (finalRef == null)
                    {
                        try
                        {
                            var mk = igeMoveKey;
                            finalRef = _bindings.Get(ref mk)?.Get()?.TryCast<InteropReference>();
                        }
                        catch { }
                    }
                    runMoveSession(finalRef);
                };

                Bindings.ValueChangedCallback igeMoveCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                {
                    if (Volatile.Read(ref moveBoundDone) != 0) return;
                    InteropReference mr = null;
                    try { mr = v?.Get()?.TryCast<InteropReference>(); } catch { }
                    if (mr != null)
                    {
                        Volatile.Write(ref resolvedMoveRef, mr);
                        var next = RunDelayed(40, finishMoveBind);
                        var prev = Interlocked.Exchange(ref moveSettleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                        if (Volatile.Read(ref moveBoundDone) != 0) next.Cancelled = true;
                    }
                });

                var moveRelSpan = Il2CppSystem.MemoryExtensions.AsSpan("IGEMovePerson");
                igeMoveKey = _bindings.Bind(ref personNodeKey, ref moveRelSpan, _ownerToken, igeMoveCb);
                moveScope.AddHandle(igeMoveKey, igeMoveCb);

                try
                {
                    var immMr = _bindings.Get(ref igeMoveKey)?.Get()?.TryCast<InteropReference>();
                    if (immMr != null)
                    {
                        Volatile.Write(ref resolvedMoveRef, immMr);
                        var next = RunDelayed(40, finishMoveBind);
                        var prev = Interlocked.Exchange(ref moveSettleTimer, next);
                        if (prev != null) prev.Cancelled = true;
                    }
                }
                catch { }

                moveMaxTimer = RunDelayed(650, finishMoveBind);
                if (Volatile.Read(ref moveBoundDone) != 0) moveMaxTimer.Cancelled = true;
            }
            catch (Exception ex)
            {
                moveScope.Dispose(_bindings);
                onComplete(false, ex.Message);
            }
        }

        private void HandleMove(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string personRefKey = (dict.GetValueOrDefault("personRefKey") ?? "").Trim();
            string clubRefKey = (dict.GetValueOrDefault("clubRefKey") ?? "").Trim();
            string mode = (dict.GetValueOrDefault("mode") ?? "permanent").Trim().ToLowerInvariant();
            string targetKind = MoveValidationHelper.NormalizeTargetKind(dict.GetValueOrDefault("targetKind"));

            if (string.IsNullOrEmpty(personRefKey)) { onDone("{\"ok\":false,\"error\":\"Missing 'personRefKey'\"}"); return; }
            if (string.IsNullOrEmpty(clubRefKey)) { onDone("{\"ok\":false,\"error\":\"Missing 'clubRefKey'\"}"); return; }
            if (mode != "permanent" && mode != "loan")
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid 'mode' (expected 'permanent' or 'loan'): " + mode)}}}");
                return;
            }

            dict.TryGetValue("fee", out string feeStr);
            if (!MoveValidationHelper.TryParseOptionalFee(feeStr, out long? fee, out string vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("squadNumber", out string sqStr);
            if (!MoveValidationHelper.TryParseOptionalSquadNumber(sqStr, out int? squadNumber, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("transferDate", out string tdStr);
            if (!MoveValidationHelper.TryParseOptionalIsoDate(tdStr, "transferDate", out var transferDate, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("loanEndDate", out string ledStr);
            if (!MoveValidationHelper.TryParseOptionalIsoDate(ledStr, "loanEndDate", out var loanEndDate, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("loanMonthlyFee", out string lmfStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(lmfStr, "loanMonthlyFee", out long? loanMonthlyFee, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("wagePercent", out string wpStr);
            if (!MoveValidationHelper.TryParseOptionalPercentage(wpStr, "wagePercent", 0, 100, out sbyte? wagePercent, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("feeToBuy", out string ftbStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(ftbStr, "feeToBuy", out long? feeToBuy, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("buyBackPrice", out string bbpStr);
            if (!MoveValidationHelper.TryParseOptionalNonNegativeLong(bbpStr, "buyBackPrice", out long? buyBackPrice, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("sellOnPercent", out string sopStr);
            if (!MoveValidationHelper.TryParseOptionalPercentage(sopStr, "sellOnPercent", MoveValidationHelper.MinSellOnPercent, MoveValidationHelper.MaxSellOnPercent, out sbyte? sellOnPercent, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canBeRecalled", out string cbrStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cbrStr, "canBeRecalled", out bool? canBeRecalled, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canPlayCupMatches", out string cpcmStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cpcmStr, "canPlayCupMatches", out bool? canPlayCupMatches, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }
            dict.TryGetValue("canPlayAgainstParentClub", out string cpapcStr);
            if (!MoveValidationHelper.TryParseOptionalBool(cpapcStr, "canPlayAgainstParentClub", out bool? canPlayAgainstParentClub, out vErr)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(vErr)}}}"); return; }

            var opts = new MoveClauseOptions
            {
                Mode = mode,
                Fee = fee,
                SquadNumber = squadNumber,
                TransferDate = transferDate,
                LoanEndDate = loanEndDate,
                LoanMonthlyFee = loanMonthlyFee,
                WagePercent = wagePercent,
                FeeToBuy = feeToBuy,
                BuyBackPrice = buyBackPrice,
                SellOnPercent = sellOnPercent,
                CanBeRecalled = canBeRecalled,
                CanPlayCupMatches = canPlayCupMatches,
                CanPlayAgainstParentClub = canPlayAgainstParentClub
            };

            EnsureContextRefsThen(() =>
            {
                var mgrRef = _cachedMgrRef;
                if (mgrRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Could not resolve active manager context (game.GameCurrentManager)\"}");
                    return;
                }

                string personTarget = personRefKey.Equals("manager", StringComparison.OrdinalIgnoreCase) ? "manager" : "";
                string personKeyArg = personRefKey.Equals("manager", StringComparison.OrdinalIgnoreCase) ? null : personRefKey;

                ResolveEntity(personTarget, personKeyArg, (personRef, pErr) =>
                {
                    if (personRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(pErr ?? "Could not resolve personRefKey")}}}");
                        return;
                    }

                    string clubTarget = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? "club" : "";
                    string clubKeyArg = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? null : clubRefKey;

                    ResolveEntity(clubTarget, clubKeyArg, (destRef, cErr) =>
                    {
                        if (destRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(cErr ?? "Could not resolve clubRefKey")}}}");
                            return;
                        }

                        string resolvedKind = !string.IsNullOrEmpty(targetKind)
                            ? targetKind
                            : (DetectEntityCategory(destRef) == EntityCategory.NationalTeam ? "national_team" : "club");

                        Action<InteropReference> executeWithDestTeam = destTeamRef =>
                        {
                            InteropReference moveClubCtx = IsTeamReference(destRef) ? _cachedClubRef : destRef;
                            ExecuteMoveCore(personRef, destTeamRef, moveClubCtx, mgrRef, opts, (ok, mErr) =>
                            {
                                if (ok)
                                {
                                    Plugin.WriteLog($"Move dispatched ({mode}, targetKind={resolvedKind}): {personRefKey} -> {clubRefKey}");
                                    onDone($"{{\"ok\":true,\"personRefKey\":{MiniJson.Esc(personRefKey)},\"clubRefKey\":{MiniJson.Esc(clubRefKey)},\"mode\":{MiniJson.Esc(mode)},\"targetKind\":{MiniJson.Esc(resolvedKind)}}}");
                                }
                                else
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(mErr ?? "Move failed")}}}");
                                }
                            });
                        };

                        if (IsTeamReference(destRef))
                        {
                            executeWithDestTeam(destRef);
                        }
                        else
                        {
                            // Both ClubReference AND NationalTeamContainerReference expose MainTeam / Teams!
                            BindObjProps(destRef, new List<string> { "MainTeam", "Teams" }, 450, false, (cVals, _) =>
                            {
                                var mainTeam = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (mainTeam == null)
                                {
                                    var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (teams != null && teams.Count > 0)
                                        mainTeam = teams[0]?.Get()?.TryCast<InteropReference>();
                                }
                                executeWithDestTeam(mainTeam);
                            });
                        }
                    });
                });
            });
        }

        // ==================== /api/swap (Swap Two Players Between Clubs) ====================
        private void HandleSwap(string body, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            if (!MiniJson.TryParseFlatObject(body, out var dict, out var parseErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid JSON payload: " + parseErr)}}}");
                return;
            }

            string keyA = (dict.GetValueOrDefault("personARefKey") ?? "").Trim();
            string keyB = (dict.GetValueOrDefault("personBRefKey") ?? "").Trim();

            if (string.IsNullOrEmpty(keyA)) { onDone("{\"ok\":false,\"error\":\"Missing 'personARefKey'\"}"); return; }
            if (string.IsNullOrEmpty(keyB)) { onDone("{\"ok\":false,\"error\":\"Missing 'personBRefKey'\"}"); return; }
            if (string.Equals(keyA, keyB, StringComparison.OrdinalIgnoreCase))
            {
                onDone("{\"ok\":false,\"error\":\"Cannot swap a player with themselves\"}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                var mgrRef = _cachedMgrRef;
                if (mgrRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"Could not resolve active manager context (game.GameCurrentManager)\"}");
                    return;
                }

                ResolveEntity("", keyA, (personA, errA) =>
                {
                    if (personA == null) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errA ?? "Could not resolve personARefKey")}}}"); return; }

                    ResolveEntity("", keyB, (personB, errB) =>
                    {
                        if (personB == null) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(errB ?? "Could not resolve personBRefKey")}}}"); return; }

                        var pProps = new List<string> { "UniqueId", "Name", "NameSortOrder", "ContractClub", "Club" };
                        Dictionary<string, TypedValue> valsA = null, valsB = null;
                        int remP = 2;

                        Action afterBothPersons = () =>
                        {
                            long uidA = TvToLong(valsA?.GetValueOrDefault("UniqueId")) ?? 0;
                            long uidB = TvToLong(valsB?.GetValueOrDefault("UniqueId")) ?? 0;
                            string nameA = TvToStr(valsA?.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(nameA)) nameA = TvToStr(valsA?.GetValueOrDefault("NameSortOrder"));
                            string nameB = TvToStr(valsB?.GetValueOrDefault("Name"));
                            if (string.IsNullOrEmpty(nameB)) nameB = TvToStr(valsB?.GetValueOrDefault("NameSortOrder"));

                            if (uidA > 0 && uidA == uidB)
                            {
                                onDone("{\"ok\":false,\"error\":\"Cannot swap the same player with themselves\"}");
                                return;
                            }

                            var clubA = valsA?.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>()
                                ?? valsA?.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();
                            var clubB = valsB?.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>()
                                ?? valsB?.GetValueOrDefault("Club")?.Get()?.TryCast<InteropReference>();

                            if (clubA == null)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: '{nameA}' is currently unemployed (no club)")}}}");
                                return;
                            }
                            if (clubB == null)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: '{nameB}' is currently unemployed (no club)")}}}");
                                return;
                            }

                            var cProps = new List<string> { "UniqueId", "Name", "MainTeam", "Teams" };
                            Dictionary<string, TypedValue> cValsA = null, cValsB = null;
                            int remC = 2;

                            Action afterBothClubs = () =>
                            {
                                long cUidA = TvToLong(cValsA?.GetValueOrDefault("UniqueId")) ?? 0;
                                long cUidB = TvToLong(cValsB?.GetValueOrDefault("UniqueId")) ?? 0;
                                string clubNameA = TvToStr(cValsA?.GetValueOrDefault("Name"));
                                string clubNameB = TvToStr(cValsB?.GetValueOrDefault("Name"));

                                if (cUidA > 0 && cUidA == cUidB)
                                {
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Cannot swap: both players already belong to '{clubNameA}'")}}}");
                                    return;
                                }

                                var teamA = cValsA?.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (teamA == null)
                                {
                                    var tList = cValsA?.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (tList != null && tList.Count > 0) teamA = tList[0]?.Get()?.TryCast<InteropReference>();
                                }
                                var teamB = cValsB?.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (teamB == null)
                                {
                                    var tList = cValsB?.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (tList != null && tList.Count > 0) teamB = tList[0]?.Get()?.TryCast<InteropReference>();
                                }

                                if (teamA == null || teamB == null)
                                {
                                    onDone("{\"ok\":false,\"error\":\"Could not resolve MainTeam for one or both clubs\"}");
                                    return;
                                }

                                var permOpts = new MoveClauseOptions { Mode = "permanent" };
                                ExecuteMoveCore(personA, teamB, clubB, mgrRef, permOpts, (ok1, err1) =>
                                {
                                    if (!ok1)
                                    {
                                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Swap step 1 ({nameA} -> {clubNameB}) failed: {err1}")}}}");
                                        return;
                                    }

                                    RunDelayed(220, () =>
                                    {
                                        ExecuteMoveCore(personB, teamA, clubA, mgrRef, permOpts, (ok2, err2) =>
                                        {
                                            if (!ok2)
                                            {
                                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc($"Swap step 2 ({nameB} -> {clubNameA}) failed: {err2}")}}}");
                                                return;
                                            }
                                            Plugin.WriteLog($"Swap completed: {nameA} ({clubNameA}) <-> {nameB} ({clubNameB})");
                                            onDone($"{{\"ok\":true,\"personAName\":{MiniJson.Esc(nameA)},\"personBName\":{MiniJson.Esc(nameB)},\"clubAName\":{MiniJson.Esc(clubNameA)},\"clubBName\":{MiniJson.Esc(clubNameB)}}}");
                                        });
                                    });
                                });
                            };

                            BindObjProps(clubA, cProps, 450, false, (cv, _) => { cValsA = cv; if (Interlocked.Decrement(ref remC) == 0) afterBothClubs(); });
                            BindObjProps(clubB, cProps, 450, false, (cv, _) => { cValsB = cv; if (Interlocked.Decrement(ref remC) == 0) afterBothClubs(); });
                        };

                        BindObjProps(personA, pProps, 450, false, (pv, _) => { valsA = pv; if (Interlocked.Decrement(ref remP) == 0) afterBothPersons(); });
                        BindObjProps(personB, pProps, 450, false, (pv, _) => { valsB = pv; if (Interlocked.Decrement(ref remP) == 0) afterBothPersons(); });
                    });
                });
            });
        }

        // ==================== /api/person/stats (Season Stats & Performance Analytics) ====================
        private void HandlePersonStats(string refKey, string target, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            string keyArg = string.IsNullOrWhiteSpace(refKey) ? null : refKey.Trim();
            string tgtArg = !string.IsNullOrWhiteSpace(keyArg) ? "" : (!string.IsNullOrWhiteSpace(target) ? target.Trim() : "viewed");

            ResolveEntity(tgtArg, keyArg, (personRef, rErr) =>
            {
                if (personRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Could not resolve person")}}}");
                    return;
                }

                // All 0-context properties on PersonReference!
                var props = new List<string>
                {
                    "UniqueId", "Name", "NameSortOrder", "IsGoalkeeper",
                    "ClubAppearancesThisSeason", "ClubGoalsThisSeason", "ClubAssistsThisSeason", "ClubAverageRatingThisSeason",
                    "InternationalAppearancesThisSeason", "InternationalGoalsThisSeason",
                    "TotalCareerAppearances", "TotalCareerGoals",
                    "PlayerNationalTeamAppearances", "PlayerNationalTeamGoals",
                    "SeasonStatsCombinedRow", "LastFiveClubMatchesForm",
                    "Minutes", "KeyPasses", "Interceptions", "TotalSaves", "TotalSavePercentage",
                    "ExpectedGoalsPrevented", "GoalsPer90", "AssistsPer90", "DistanceRanPer90", "ChancesCreated"
                };

                BindObjProps(personRef, props, 550, false, (vals, _) =>
                {
                    try
                    {
                        long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                        string name = TvToStr(vals.GetValueOrDefault("Name"));
                        if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                        bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                        long clubApps = TvToLong(vals.GetValueOrDefault("ClubAppearancesThisSeason")) ?? 0;
                        long clubGoals = TvToLong(vals.GetValueOrDefault("ClubGoalsThisSeason")) ?? 0;
                        long clubAssists = TvToLong(vals.GetValueOrDefault("ClubAssistsThisSeason")) ?? 0;
                        double clubAvgRating = TvToDouble(vals.GetValueOrDefault("ClubAverageRatingThisSeason")) ?? 0;
                        long seasonIntlApps = TvToLong(vals.GetValueOrDefault("InternationalAppearancesThisSeason")) ?? 0;
                        long seasonIntlGoals = TvToLong(vals.GetValueOrDefault("InternationalGoalsThisSeason")) ?? 0;
                        long careerApps = TvToLong(vals.GetValueOrDefault("TotalCareerAppearances")) ?? 0;
                        long careerGoals = TvToLong(vals.GetValueOrDefault("TotalCareerGoals")) ?? 0;
                        long intlCaps = TvToLong(vals.GetValueOrDefault("PlayerNationalTeamAppearances")) ?? 0;
                        long intlGoals = TvToLong(vals.GetValueOrDefault("PlayerNationalTeamGoals")) ?? 0;

                        long minutes = TvToStatLong(vals.GetValueOrDefault("Minutes")) ?? 0;
                        long keyPasses = TvToStatLong(vals.GetValueOrDefault("KeyPasses")) ?? 0;
                        long interceptions = TvToStatLong(vals.GetValueOrDefault("Interceptions")) ?? 0;
                        long totalSaves = TvToStatLong(vals.GetValueOrDefault("TotalSaves")) ?? 0;
                        double savePct = TvToStatDouble(vals.GetValueOrDefault("TotalSavePercentage")) ?? 0;
                        double xgPrevented = TvToStatDouble(vals.GetValueOrDefault("ExpectedGoalsPrevented")) ?? 0;
                        double goalsPer90 = TvToStatDouble(vals.GetValueOrDefault("GoalsPer90")) ?? 0;
                        double assistsPer90 = TvToStatDouble(vals.GetValueOrDefault("AssistsPer90")) ?? 0;
                        double distanceRanPer90 = TvToStatDouble(vals.GetValueOrDefault("DistanceRanPer90")) ?? 0;
                        long chancesCreated = TvToStatLong(vals.GetValueOrDefault("ChancesCreated")) ?? 0;

                        var rowTv = vals.GetValueOrDefault("SeasonStatsCombinedRow");
                        var formTv = vals.GetValueOrDefault("LastFiveClubMatchesForm");

                        var rowProps = new List<string>
                        {
                            "Appearances", "StartingAppearances", "SubAppearances",
                            "Goals", "Assists", "AverageRating", "CleanSheets", "Conceded",
                            "YellowCards", "RedCards", "PlayerOfTheMatchAwards",
                            "ExpectedGoals", "ExpectedAssists",
                            "PassCompletionPercentage", "ShotsOnTargetPercentage",
                            "TackleCompletionPercentage", "HeaderCompletionPercentage",
                            "DribblesMade", "Clearances",
                            "SavesHeld", "SavesParried", "SavesTipped",
                            "PenaltiesScored", "PenaltiesSaved"
                        };
                        var formProps = new List<string>
                        {
                            "LastFiveMatchesRating", "LastFiveMatchesGoals",
                            "LastFiveMatchesAssists", "LastFiveMatchesCleanSheets"
                        };

                        Dictionary<string, TypedValue> rowDict = null;
                        Dictionary<string, TypedValue> formDict = null;
                        int subRem = 2;

                        Action emitStats = () =>
                        {
                            long apps = TvToStatLong(rowDict?.GetValueOrDefault("Appearances")) ?? clubApps;
                            long starts = TvToStatLong(rowDict?.GetValueOrDefault("StartingAppearances")) ?? 0;
                            long subs = TvToStatLong(rowDict?.GetValueOrDefault("SubAppearances")) ?? 0;
                            long goals = TvToStatLong(rowDict?.GetValueOrDefault("Goals")) ?? clubGoals;
                            long assists = TvToStatLong(rowDict?.GetValueOrDefault("Assists")) ?? clubAssists;
                            double avgRating = TvToStatDouble(rowDict?.GetValueOrDefault("AverageRating")) ?? clubAvgRating;
                            double xg = TvToStatDouble(rowDict?.GetValueOrDefault("ExpectedGoals")) ?? 0;
                            double xa = TvToStatDouble(rowDict?.GetValueOrDefault("ExpectedAssists")) ?? 0;
                            long potm = TvToStatLong(rowDict?.GetValueOrDefault("PlayerOfTheMatchAwards")) ?? 0;
                            long yellows = TvToStatLong(rowDict?.GetValueOrDefault("YellowCards")) ?? 0;
                            long reds = TvToStatLong(rowDict?.GetValueOrDefault("RedCards")) ?? 0;
                            double passPct = TvToStatDouble(rowDict?.GetValueOrDefault("PassCompletionPercentage")) ?? 0;
                            double shotOnTargetPct = TvToStatDouble(rowDict?.GetValueOrDefault("ShotsOnTargetPercentage")) ?? 0;
                            double tacklePct = TvToStatDouble(rowDict?.GetValueOrDefault("TackleCompletionPercentage")) ?? 0;
                            double headerPct = TvToStatDouble(rowDict?.GetValueOrDefault("HeaderCompletionPercentage")) ?? 0;
                            long dribbles = TvToStatLong(rowDict?.GetValueOrDefault("DribblesMade")) ?? 0;
                            long clearances = TvToStatLong(rowDict?.GetValueOrDefault("Clearances")) ?? 0;
                            long cleanSheets = TvToStatLong(rowDict?.GetValueOrDefault("CleanSheets")) ?? 0;
                            long conceded = TvToStatLong(rowDict?.GetValueOrDefault("Conceded")) ?? 0;
                            long savesHeld = TvToStatLong(rowDict?.GetValueOrDefault("SavesHeld")) ?? 0;
                            long savesParried = TvToStatLong(rowDict?.GetValueOrDefault("SavesParried")) ?? 0;
                            long savesTipped = TvToStatLong(rowDict?.GetValueOrDefault("SavesTipped")) ?? 0;
                            if (totalSaves == 0 && (savesHeld > 0 || savesParried > 0 || savesTipped > 0))
                                totalSaves = savesHeld + savesParried + savesTipped;
                            long penScored = TvToStatLong(rowDict?.GetValueOrDefault("PenaltiesScored")) ?? 0;
                            long penSaved = TvToStatLong(rowDict?.GetValueOrDefault("PenaltiesSaved")) ?? 0;

                            double l5Rating = TvToStatDouble(formDict?.GetValueOrDefault("LastFiveMatchesRating")) ?? 0;
                            long l5Goals = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesGoals")) ?? 0;
                            long l5Assists = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesAssists")) ?? 0;
                            long l5CleanSheets = TvToStatLong(formDict?.GetValueOrDefault("LastFiveMatchesCleanSheets")) ?? 0;

                            var sb = new StringBuilder(1024);
                            sb.Append("{");
                            sb.Append("\"ok\":true,");
                            sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                            sb.Append($"\"name\":{MiniJson.Esc(name)},");
                            sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                            sb.Append("\"season\":{");
                            sb.Append($"\"apps\":{MiniJson.Num(apps)},");
                            sb.Append($"\"starts\":{MiniJson.Num(starts)},");
                            sb.Append($"\"subs\":{MiniJson.Num(subs)},");
                            sb.Append($"\"minutes\":{MiniJson.Num(minutes)},");
                            sb.Append($"\"goals\":{MiniJson.Num(goals)},");
                            sb.Append($"\"assists\":{MiniJson.Num(assists)},");
                            sb.Append($"\"avgRating\":{MiniJson.Num(avgRating)},");
                            sb.Append($"\"xg\":{MiniJson.Num(xg)},");
                            sb.Append($"\"xa\":{MiniJson.Num(xa)},");
                            sb.Append($"\"goalsPer90\":{MiniJson.Num(goalsPer90)},");
                            sb.Append($"\"assistsPer90\":{MiniJson.Num(assistsPer90)},");
                            sb.Append($"\"distanceRanPer90\":{MiniJson.Num(distanceRanPer90)},");
                            sb.Append($"\"potm\":{MiniJson.Num(potm)},");
                            sb.Append($"\"yellowCards\":{MiniJson.Num(yellows)},");
                            sb.Append($"\"redCards\":{MiniJson.Num(reds)},");
                            sb.Append($"\"passPct\":{MiniJson.Num(passPct)},");
                            sb.Append($"\"shotOnTargetPct\":{MiniJson.Num(shotOnTargetPct)},");
                            sb.Append($"\"tacklePct\":{MiniJson.Num(tacklePct)},");
                            sb.Append($"\"headerPct\":{MiniJson.Num(headerPct)},");
                            sb.Append($"\"keyPasses\":{MiniJson.Num(keyPasses)},");
                            sb.Append($"\"chancesCreated\":{MiniJson.Num(chancesCreated)},");
                            sb.Append($"\"dribbles\":{MiniJson.Num(dribbles)},");
                            sb.Append($"\"interceptions\":{MiniJson.Num(interceptions)},");
                            sb.Append($"\"clearances\":{MiniJson.Num(clearances)},");
                            sb.Append($"\"cleanSheets\":{MiniJson.Num(cleanSheets)},");
                            sb.Append($"\"conceded\":{MiniJson.Num(conceded)},");
                            sb.Append($"\"totalSaves\":{MiniJson.Num(totalSaves)},");
                            sb.Append($"\"savePct\":{MiniJson.Num(savePct)},");
                            sb.Append($"\"xgPrevented\":{MiniJson.Num(xgPrevented)},");
                            sb.Append($"\"penaltiesScored\":{MiniJson.Num(penScored)},");
                            sb.Append($"\"penaltiesSaved\":{MiniJson.Num(penSaved)}");
                            sb.Append("},\"lastFive\":{");
                            sb.Append($"\"rating\":{MiniJson.Num(l5Rating)},");
                            sb.Append($"\"goals\":{MiniJson.Num(l5Goals)},");
                            sb.Append($"\"assists\":{MiniJson.Num(l5Assists)},");
                            sb.Append($"\"cleanSheets\":{MiniJson.Num(l5CleanSheets)}");
                            sb.Append("},\"career\":{");
                            sb.Append($"\"apps\":{MiniJson.Num(careerApps)},");
                            sb.Append($"\"goals\":{MiniJson.Num(careerGoals)},");
                            sb.Append($"\"intlCaps\":{MiniJson.Num(intlCaps)},");
                            sb.Append($"\"intlGoals\":{MiniJson.Num(intlGoals)},");
                            sb.Append($"\"seasonIntlApps\":{MiniJson.Num(seasonIntlApps)},");
                            sb.Append($"\"seasonIntlGoals\":{MiniJson.Num(seasonIntlGoals)}");
                            sb.Append("}}");
                            onDone(sb.ToString());
                        };

                        ReadDynamicOrInteropProps(rowTv, rowProps, 350, d => { rowDict = d; if (Interlocked.Decrement(ref subRem) == 0) emitStats(); });
                        ReadDynamicOrInteropProps(formTv, formProps, 350, d => { formDict = d; if (Interlocked.Decrement(ref subRem) == 0) emitStats(); });
                    }
                    catch (Exception ex)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                    }
                });
            });
        }

        // ==================== /api/youth-intake (Club Youth Intake Preview & Status) ====================
        private void HandleYouthIntake(string refKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}"); return; }

            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", refKey, (clubRef, rErr) =>
                {
                    if (clubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")}}}");
                        return;
                    }
                    CaptureSaveGuid(clubRef);

                    Action<InteropReference> bindYouthOnClub = effTeamRef =>
                    {
                        var yProps = new List<string>
                        {
                            "UniqueId", "Name", "DaysUntilYouthIntake", "IntakeDate",
                            "YouthIntakeFeedbackString", "YouthIntakeLevel", "YouthIntakeRating",
                            "YouthSetupCategory", "YouthCandidatesPreview",
                            "YouthCandidatesCount", "YouthCandidatesRanked"
                        };

                        BindObjPropsWithContext(clubRef, yProps, 550, false, _cachedMgrRef, effTeamRef ?? _cachedTeamRef, clubRef, (vals, _) =>
                        {
                            try
                            {
                                string clubName = TvToStr(vals.GetValueOrDefault("Name"));
                                long daysUntil = TvToLong(vals.GetValueOrDefault("DaysUntilYouthIntake")) ?? -1;
                                string intakeDate = FormatDateOrStr(vals.GetValueOrDefault("IntakeDate"));
                                string feedback = TvToStr(vals.GetValueOrDefault("YouthIntakeFeedbackString"));
                                long level = TvToLong(vals.GetValueOrDefault("YouthIntakeLevel")) ?? 0;
                                long rating = TvToLong(vals.GetValueOrDefault("YouthIntakeRating")) ?? 0;
                                string setupCategory = TvToStr(vals.GetValueOrDefault("YouthSetupCategory"));
                                long candidatesCount = TvToLong(vals.GetValueOrDefault("YouthCandidatesCount")) ?? 0;

                                var previewTv = vals.GetValueOrDefault("YouthCandidatesPreview");
                                var rankedTv = vals.GetValueOrDefault("YouthCandidatesRanked");

                                Dictionary<string, TypedValue> previewDict = null;
                                Dictionary<string, TypedValue> rankedDict = null;
                                int subRem = 2;

                                Action emitYouth = () =>
                                {
                                    string previewTitle = TvToStrOrDyn(previewDict?.GetValueOrDefault("Title"));
                                    string previewDesc = TvToStrOrDyn(previewDict?.GetValueOrDefault("YouthIntakeDescription"));
                                    string previewStatus = TvToStrOrDyn(previewDict?.GetValueOrDefault("YouthIntakeStatus"));

                                    string grade = TvToStrOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeGrade"));
                                    long rankedRating = TvToLongOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeRating")) ?? rating;
                                    string rankedStatus = TvToStrOrDyn(rankedDict?.GetValueOrDefault("YouthIntakeStatus"));
                                    string status = !string.IsNullOrEmpty(rankedStatus) ? rankedStatus : previewStatus;
                                    if (string.IsNullOrEmpty(intakeDate))
                                        intakeDate = FormatDateOrStr(rankedDict?.GetValueOrDefault("EndDate"));

                                    var sb = new StringBuilder(512);
                                    sb.Append("{");
                                    sb.Append("\"ok\":true,");
                                    sb.Append($"\"clubName\":{MiniJson.Esc(clubName)},");
                                    sb.Append($"\"daysUntilIntake\":{MiniJson.Num(daysUntil)},");
                                    sb.Append($"\"intakeDate\":{MiniJson.Esc(intakeDate)},");
                                    sb.Append($"\"feedback\":{MiniJson.Esc(feedback)},");
                                    sb.Append($"\"level\":{MiniJson.Num(level)},");
                                    sb.Append($"\"rating\":{MiniJson.Num(rankedRating)},");
                                    sb.Append($"\"setupCategory\":{MiniJson.Esc(setupCategory)},");
                                    sb.Append($"\"candidatesCount\":{MiniJson.Num(candidatesCount)},");
                                    sb.Append($"\"grade\":{MiniJson.Esc(grade)},");
                                    sb.Append($"\"status\":{MiniJson.Esc(status)},");
                                    sb.Append($"\"previewTitle\":{MiniJson.Esc(previewTitle)},");
                                    sb.Append($"\"previewDescription\":{MiniJson.Esc(previewDesc)}");
                                    sb.Append("}");
                                    onDone(sb.ToString());
                                };

                                ReadDynamicOrInteropProps(previewTv, new List<string> { "Title", "YouthIntakeDescription", "YouthIntakeStatus" }, 300, d =>
                                {
                                    previewDict = d;
                                    if (Interlocked.Decrement(ref subRem) == 0) emitYouth();
                                });
                                ReadDynamicOrInteropProps(rankedTv, new List<string> { "YouthIntakeGrade", "YouthIntakeRating", "YouthIntakeStatus", "EndDate" }, 300, d =>
                                {
                                    rankedDict = d;
                                    if (Interlocked.Decrement(ref subRem) == 0) emitYouth();
                                });
                            }
                            catch (Exception ex)
                            {
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        });
                    };

                    if (string.IsNullOrWhiteSpace(refKey) && _cachedTeamRef != null)
                    {
                        bindYouthOnClub(_cachedTeamRef);
                    }
                    else
                    {
                        BindObjProps(clubRef, new List<string> { "MainTeam" }, 350, false, (cv, _) =>
                        {
                            var mt = cv.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            bindYouthOnClub(mt ?? _cachedTeamRef);
                        });
                    }
                });
            });
        }

        // ==================== /api/shortlists (In-Game Player & Staff Shortlists) ====================
        private void HandleShortlists(string kind, int? requestedIndex, Func<bool> isCancelled, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"shortlists\":[],\"items\":[]}}"); return; }

            bool isPlayer = !string.Equals((kind ?? "player").Trim(), "staff", StringComparison.OrdinalIgnoreCase);
            string normKind = isPlayer ? "player" : "staff";

            Action run = () =>
            {
                int doneFlag = 0;
                Action<string> finishSl = json =>
                {
                    if (Interlocked.Exchange(ref doneFlag, 1) != 0) return;
                    try { onDone(json); } catch { }
                    if (_shortlistQueue.Count > 0)
                    {
                        var next = _shortlistQueue.Dequeue();
                        _mainQueue.Enqueue(next);
                    }
                    else
                    {
                        _shortlistBusy = false;
                    }
                };

                if (isCancelled != null && isCancelled())
                {
                    finishSl($"{{\"ok\":false,\"error\":\"Request cancelled\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                    return;
                }

                RunShortlistsInternal(isPlayer, normKind, requestedIndex, isCancelled, finishSl);
            };

            if (_shortlistBusy)
                _shortlistQueue.Enqueue(run);
            else
            {
                _shortlistBusy = true;
                run();
            }
        }

        private void RunShortlistsInternal(bool isPlayer, string normKind, int? requestedIndex, Func<bool> isCancelled, Action<string> onDone)
        {
            Func<bool> aborted = () => isCancelled != null && isCancelled();
            Action replyCancelled = () =>
                onDone($"{{\"ok\":false,\"error\":\"Request cancelled\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");

            EnsureContextRefsThen(() =>
            {
                if (aborted()) { replyCancelled(); return; }

                var mgrRef = _cachedMgrRef;
                var teamRef = _cachedTeamRef;
                if (mgrRef == null)
                {
                    onDone($"{{\"ok\":false,\"error\":\"No active manager loaded\",\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                    return;
                }

                var slCtx = new Dictionary<string, TypedValue>
                {
                    ["IsPlayerRecruitment"] = TypedValue.Create(isPlayer)
                };
                var mgrProps = new List<string> { "HumanShortlists", "HumanSelectedShortlist", "HumanShortlistSearchType" };

                BindObjPropsWithContextCore(
                    mgrRef,
                    mgrProps,
                    500,
                    false,
                    mgrRef,
                    teamRef,
                    _cachedClubRef,
                    slCtx,
                    null,
                    SettleDebounceMs,
                    (vals, _, __) =>
                    {
                        if (aborted()) { replyCancelled(); return; }

                        try
                        {
                            var slListTv = vals.GetValueOrDefault("HumanShortlists");
                            var origSelTv = vals.GetValueOrDefault("HumanSelectedShortlist");
                            var searchTypeTv = vals.GetValueOrDefault("HumanShortlistSearchType");

                            var rawSummaries = slListTv?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                            int slCount = rawSummaries != null ? rawSummaries.Count : 0;

                            var parsedLists = new (int index, string name, string countText, bool isActive, bool isDefault, TypedValue rawTv)[slCount];
                            var summaryProps = new List<string> { "DisplayString", "CountString", "Index", "HumanShortlistIsActive", "IsDefault" };

                            int origIdx = -1;
                            if (origSelTv != null && !origSelTv.IsNull)
                            {
                                var origDyn = origSelTv.Get()?.TryCast<DynamicReference>();
                                if (origDyn != null)
                                    origIdx = (int)(TvToLong(ReadDynamicProp(origDyn, "Index")) ?? -1);
                            }

                            Action afterSummariesParsed = () =>
                            {
                                if (aborted()) { replyCancelled(); return; }

                                int activeIdx = origIdx;
                                TypedValue origFallbackTv = null;
                                TypedValue targetSummaryTv = null;
                                var slJsons = new List<string>(slCount);

                                for (int i = 0; i < parsedLists.Length; i++)
                                {
                                    var s = parsedLists[i];
                                    if (s.rawTv == null) continue;
                                    if (s.isActive)
                                    {
                                        if (activeIdx < 0) activeIdx = s.index;
                                        if (origFallbackTv == null) origFallbackTv = s.rawTv;
                                    }
                                    if (requestedIndex.HasValue && s.index == requestedIndex.Value)
                                        targetSummaryTv = s.rawTv;
                                    slJsons.Add($"{{\"index\":{MiniJson.Num(s.index)},\"name\":{MiniJson.Esc(s.name)},\"countText\":{MiniJson.Esc(s.countText)},\"isActive\":{(s.isActive ? "true" : "false")},\"isDefault\":{(s.isDefault ? "true" : "false")}}}");
                                }

                                int selectedIndex = requestedIndex.HasValue && targetSummaryTv != null ? requestedIndex.Value : activeIdx;
                                TypedValue restoreTv = (origSelTv != null && !origSelTv.IsNull) ? origSelTv : origFallbackTv;

                                if (searchTypeTv == null || searchTypeTv.IsNull || teamRef == null)
                                {
                                    onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}");
                                    return;
                                }

                                var psScope = new BindingScope();
                                var psCtx = new Dictionary<string, TypedValue> { ["Type"] = searchTypeTv };
                                BindObjPropsWithContextCore(
                                    mgrRef,
                                    new List<string> { "HumanPersonSearch" },
                                    500,
                                    true,
                                    mgrRef,
                                    teamRef,
                                    _cachedClubRef,
                                    psCtx,
                                    psScope,
                                    SettleDebounceMs,
                                    (psVals, ___, ____) =>
                                    {
                                        if (aborted())
                                        {
                                            psScope.Dispose(_bindings);
                                            replyCancelled();
                                            return;
                                        }

                                        var personSearchRef = psVals.GetValueOrDefault("HumanPersonSearch")?.Get()?.TryCast<InteropReference>();
                                        if (personSearchRef == null)
                                        {
                                            psScope.Dispose(_bindings);
                                            onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}");
                                            return;
                                        }

                                        bool switched = requestedIndex.HasValue && targetSummaryTv != null && requestedIndex.Value != activeIdx;

                                        Action<Action> restoreShortlistAndDispose = afterRestore =>
                                        {
                                            bool dispatchedRestore = false;
                                            if (switched && restoreTv != null && !restoreTv.IsNull)
                                            {
                                                try
                                                {
                                                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSelectShortlist, personSearchRef, restoreTv);
                                                    dispatchedRestore = true;
                                                }
                                                catch { }
                                            }
                                            if (dispatchedRestore)
                                            {
                                                // [HIGH-5] Delay psScope disposal 150ms so C++ finishes processing the restore EventFmxSelectShortlist
                                                RunDelayed(150, () =>
                                                {
                                                    try { psScope.Dispose(_bindings); } catch { }
                                                    afterRestore?.Invoke();
                                                });
                                            }
                                            else
                                            {
                                                try { psScope.Dispose(_bindings); } catch { }
                                                afterRestore?.Invoke();
                                            }
                                        };

                                        Action readPersonList = () =>
                                        {
                                            if (aborted())
                                            {
                                                restoreShortlistAndDispose(replyCancelled);
                                                return;
                                            }

                                            BindObjProps(personSearchRef, new List<string> { "PersonList" }, 500, false, (plVals, _____) =>
                                            {
                                                var people = plVals.GetValueOrDefault("PersonList")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();

                                                if (aborted())
                                                {
                                                    restoreShortlistAndDispose(replyCancelled);
                                                    return;
                                                }

                                                if (people == null || people.Count == 0)
                                                {
                                                    restoreShortlistAndDispose(() =>
                                                        onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":0,\"items\":[]}}"));
                                                    return;
                                                }

                                                int take = Math.Min(people.Count, 150);
                                                var itemJsons = new string[take];
                                                int rem = take + 1; // +1 gate ensures restore + delayed psScope.Dispose settle before completion
                                                var pProps = new List<string>
                                                {
                                                    "UniqueId", "Name", "NameSortOrder", "Age",
                                                    "PositionCombinedString", "NaturalPositionShortString", "NationalityText",
                                                    "PlayerCurrentAbility", "PlayerPotentialAbility",
                                                    "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                                                    "ContextContractWeeklyWage", "TransferValueRange",
                                                    "IsPlayer", "IsNonPlayer", "IsInjured",
                                                    "ContractClub", "FullContract"
                                                };

                                                Action finishItem = () =>
                                                {
                                                    if (Interlocked.Decrement(ref rem) == 0)
                                                    {
                                                        if (aborted())
                                                        {
                                                            replyCancelled();
                                                            return;
                                                        }
                                                        var valid = itemJsons.Where(x => x != null).ToList();
                                                        onDone($"{{\"ok\":true,\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[{string.Join(",", slJsons)}],\"selectedIndex\":{MiniJson.Num(selectedIndex)},\"count\":{MiniJson.Num(valid.Count)},\"items\":[{string.Join(",", valid)}]}}");
                                                    }
                                                };

                                                // Restore original active shortlist immediately after reading PersonList (psScope stays alive 150ms)
                                                restoreShortlistAndDispose(finishItem);

                                                for (int pi = 0; pi < take; pi++)
                                                {
                                                    int slot = pi;
                                                    if (aborted()) { finishItem(); continue; }
                                                    var pref = people[pi]?.Get()?.TryCast<InteropReference>();
                                                    if (pref == null) { finishItem(); continue; }
                                                    CaptureSaveGuid(pref);

                                                    BindObjPropsWithContext(pref, pProps, 500, false, mgrRef, teamRef, _cachedClubRef, (pv, ______) =>
                                                    {
                                                        bool delegatedSub = false;
                                                        try
                                                        {
                                                            if (aborted()) return;

                                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"sl_{MiniJson.Num(slot)}");
                                                            CacheEntity(refKey, pref);
                                                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                                            string name = TvToStr(pv.GetValueOrDefault("Name"));
                                                            if (string.IsNullOrEmpty(name)) name = TvToStr(pv.GetValueOrDefault("NameSortOrder"));
                                                            long age = TvToLong(pv.GetValueOrDefault("Age")) ?? 0;
                                                            string pos = TvToStr(pv.GetValueOrDefault("PositionCombinedString"));
                                                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(pv.GetValueOrDefault("NaturalPositionShortString"));
                                                            string nat = TvToStr(pv.GetValueOrDefault("NationalityText"));

                                                            long pca = TvToLong(pv.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                            long ppa = TvToLong(pv.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                            long nca = TvToLong(pv.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                                            long npa = TvToLong(pv.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                                            bool isP = TvToBool(pv.GetValueOrDefault("IsPlayer")) || IsPlayerAbilities(pca, ppa);
                                                            bool isNp = TvToBool(pv.GetValueOrDefault("IsNonPlayer")) || !isP;
                                                            bool usePlayerVals = isPlayer ? isP : !isNp;
                                                            long ca = usePlayerVals ? pca : nca;
                                                            long pa = usePlayerVals ? ppa : npa;
                                                            long wage = TvToLongOrDyn(pv.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                                            string valRange = TvToTransferValueRange(pv.GetValueOrDefault("TransferValueRange"));
                                                            bool isInjured = TvToBool(pv.GetValueOrDefault("IsInjured"));

                                                            var clubRef = pv.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                                            var contractRef = pv.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                                                            bool isUnemployed = clubRef == null;

                                                            Action<string, string> emitEntry = (clubName, contractExpiry) =>
                                                            {
                                                                var sb = new StringBuilder(448);
                                                                sb.Append("{");
                                                                sb.Append($"\"index\":{MiniJson.Num(dbIdx)},");
                                                                sb.Append($"\"kind\":{(usePlayerVals ? "\"player\"" : "\"staff\"")},");
                                                                sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                                                sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                                sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                                sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                                sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                                sb.Append($"\"nationality\":{MiniJson.Esc(nat)},");
                                                                sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
                                                                sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                                sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                                sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                                                                sb.Append($"\"value\":{MiniJson.Esc(valRange)},");
                                                                sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                                                                sb.Append($"\"isPlayer\":{(isP ? "true" : "false")},");
                                                                sb.Append($"\"isNonPlayer\":{(isNp ? "true" : "false")},");
                                                                sb.Append($"\"isUnemployed\":{(isUnemployed ? "true" : "false")},");
                                                                sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")}");
                                                                sb.Append("}");
                                                                itemJsons[slot] = sb.ToString();
                                                                finishItem();
                                                            };

                                                            int subRem = (clubRef != null ? 1 : 0) + (contractRef != null ? 1 : 0);
                                                            if (subRem == 0)
                                                            {
                                                                delegatedSub = true;
                                                                emitEntry("", "");
                                                                return;
                                                            }

                                                            delegatedSub = true;
                                                            string cName = "";
                                                            string cExp = "";
                                                            Action subDone = () =>
                                                            {
                                                                if (Interlocked.Decrement(ref subRem) == 0)
                                                                    emitEntry(cName, cExp);
                                                            };
                                                            if (clubRef != null)
                                                            {
                                                                BindObjProps(clubRef, new List<string> { "Name" }, 220, false, (cv, _______) =>
                                                                {
                                                                    try { cName = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                                                                    subDone();
                                                                });
                                                            }
                                                            if (contractRef != null)
                                                            {
                                                                BindObjPropsWithContext(contractRef, new List<string> { "EndDateShortText" }, 220, false, mgrRef, teamRef, _cachedClubRef, (fv, _______) =>
                                                                {
                                                                    try { cExp = TvToStrOrDyn(fv.GetValueOrDefault("EndDateShortText")); } catch { }
                                                                    subDone();
                                                                });
                                                            }
                                                        }
                                                        catch { }
                                                        finally { if (!delegatedSub) finishItem(); }
                                                    });
                                                }
                                            });
                                        };

                                        if (switched)
                                        {
                                            if (aborted())
                                            {
                                                psScope.Dispose(_bindings);
                                                replyCancelled();
                                                return;
                                            }
                                            try
                                            {
                                                _interop.SendEvent((uint)InteropEventIDs.EventFmxSelectShortlist, personSearchRef, targetSummaryTv);
                                                RunDelayed(180, readPersonList);
                                            }
                                            catch
                                            {
                                                switched = false;
                                                readPersonList();
                                            }
                                        }
                                        else
                                        {
                                            readPersonList();
                                        }
                                    });
                            };

                            if (slCount == 0)
                            {
                                afterSummariesParsed();
                                return;
                            }

                            int sumRem = slCount;
                            for (int i = 0; i < slCount; i++)
                            {
                                int slot = i;
                                var sumTv = rawSummaries[i];
                                if (aborted() || sumTv == null || sumTv.IsNull)
                                {
                                    if (Interlocked.Decrement(ref sumRem) == 0) afterSummariesParsed();
                                    continue;
                                }
                                ReadDynamicOrInteropProps(sumTv, summaryProps, 250, d =>
                                {
                                    try
                                    {
                                        string sName = TvToStrOrDyn(d.GetValueOrDefault("DisplayString"));
                                        string sCount = TvToStrOrDyn(d.GetValueOrDefault("CountString"));
                                        int sIdx = (int)(TvToLongOrDyn(d.GetValueOrDefault("Index")) ?? slot);
                                        bool sActive = TvToBool(d.GetValueOrDefault("HumanShortlistIsActive"));
                                        bool sDef = TvToBool(d.GetValueOrDefault("IsDefault"));
                                        parsedLists[slot] = (sIdx, sName, sCount, sActive, sDef, sumTv);
                                    }
                                    catch { }
                                    finally { if (Interlocked.Decrement(ref sumRem) == 0) afterSummariesParsed(); }
                                });
                            }
                        }
                        catch (Exception ex)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"kind\":{MiniJson.Esc(normKind)},\"shortlists\":[],\"items\":[]}}");
                        }
                    });
            });
        }

        // ==================== /api/club/audit (v5.0 Save Health & Squad Audit) ====================
        private void HandleClubAudit(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"clubName\":\"\",\"gameDate\":\"\",\"count\":0,\"players\":[]}}");
                return;
            }

            EnsureContextRefsThen(() =>
            {
                EnsureGameDateIsoThen(gameDate =>
                {
                    ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "No active club found")},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                            return;
                        }
                        CaptureSaveGuid(clubRef);

                        bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                        var clubProps = new List<string> { "Name", "UniqueId", "MainTeam", "Teams" };
                        BindObjPropsWithContext(clubRef, clubProps, 500, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                        {
                            try
                            {
                                string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                                var teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                                if (teamRef == null)
                                {
                                    var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    if (teams != null && teams.Count > 0)
                                        teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                                }
                                if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

                                if (teamRef == null)
                                {
                                    onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                    return;
                                }

                                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, __) =>
                                {
                                    try
                                    {
                                        var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                        int rawCount = list != null ? list.Count : 0;
                                        int count = ClubAuditHelper.ClampPlayerCount(rawCount);
                                        if (count == 0)
                                        {
                                            onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                            return;
                                        }

                                        var items = new string[count];
                                        int rem = count;
                                        var pProps = new List<string>(ClubAuditHelper.AuditPlayerProps);
                                        var cProps = new List<string>(ClubAuditHelper.AuditContractProps);

                                        Action finishAuditIfDone = () =>
                                        {
                                            if (Interlocked.Decrement(ref rem) == 0)
                                            {
                                                var valid = items.Where(x => x != null).ToList();
                                                onDone($"{{\"ok\":true,\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":{MiniJson.Num(valid.Count)},\"players\":[{string.Join(",", valid)}]}}");
                                            }
                                        };

                                        for (int i = 0; i < count; i++)
                                        {
                                            int idx = i;
                                            InteropReference pref = null;
                                            try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                            if (pref == null)
                                            {
                                                finishAuditIfDone();
                                                continue;
                                            }
                                            CaptureSaveGuid(pref);

                                            BindObjPropsWithContext(pref, pProps, 550, false, _cachedMgrRef, teamRef, clubRef, (vals, ___) =>
                                            {
                                                try
                                                {
                                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                    int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"audit_{MiniJson.Num(idx)}");
                                                    CacheEntity(refKey, pref);
                                                    if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                                    string name = TvToStr(vals.GetValueOrDefault("Name"));
                                                    if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                                    long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                                    string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                                    if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                                                    bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                                                    long ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                    long pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                    long condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                                                    long sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                                                    long fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                                                    long morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;
                                                    string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                                                    if (string.IsNullOrEmpty(moraleText)) moraleText = TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                                                    bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                                                    long suspensions = TvToLong(vals.GetValueOrDefault("SuspensionsCount")) ?? 0;
                                                    int injuryProneness = CoachingAttrHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")));
                                                    long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

                                                    var tvrTv = vals.GetValueOrDefault("TransferValueRange");
                                                    string valueText = TvToTransferValueRange(tvrTv);
                                                    long marketValue = TvToTransferValueMax(tvrTv, valueText);

                                                    long? hierHappiness = TvToLongOrDyn(vals.GetValueOrDefault("HierarchyOverallHappinessLevel"));
                                                    long negCount = TvToLongOrDyn(vals.GetValueOrDefault("HappinessNegativesCount")) ?? 0;
                                                    bool unhappy = ClubAuditHelper.ComputeIsUnhappy(hierHappiness, negCount, morale);

                                                    var contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>();
                                                    InteropReference injuryRef = null;
                                                    string syncInjuryText = isInjured
                                                        ? ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out injuryRef)
                                                        : "";

                                                    Action<string, int, long, bool, string> emitAuditPlayer = (contractExpiry, contractMonthsLeft, releaseClause, willLeave, injuryText) =>
                                                    {
                                                        var sb = new StringBuilder(512);
                                                        sb.Append("{");
                                                        sb.Append($"\"refKey\":{MiniJson.Esc(refKey)},");
                                                        sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                        sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                        sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                        sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                        sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                                        sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                        sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                        sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                                        sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                                        sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                                        sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                                                        sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                                                        sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                                                        sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                                                        sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                                                        sb.Append($"\"injuryProneness\":{MiniJson.Num(injuryProneness)},");
                                                        sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                                                        sb.Append($"\"marketValue\":{MiniJson.Num(marketValue)},");
                                                        sb.Append($"\"valueText\":{MiniJson.Esc(valueText)},");
                                                        sb.Append($"\"releaseClause\":{MiniJson.Num(releaseClause)},");
                                                        sb.Append($"\"contractExpiry\":{MiniJson.Esc(contractExpiry ?? "")},");
                                                        sb.Append($"\"contractMonthsLeft\":{MiniJson.Num(contractMonthsLeft)},");
                                                        sb.Append($"\"willLeave\":{(willLeave ? "true" : "false")},");
                                                        sb.Append($"\"unhappy\":{(unhappy ? "true" : "false")}");
                                                        sb.Append("}");
                                                        items[idx] = sb.ToString();
                                                        finishAuditIfDone();
                                                    };

                                                    int subPending = (contractRef != null ? 1 : 0) + (injuryRef != null ? 1 : 0);
                                                    if (subPending == 0)
                                                    {
                                                        emitAuditPlayer("", -1, 0, false, syncInjuryText);
                                                        return;
                                                    }

                                                    string resolvedExpiry = "";
                                                    int resolvedMonthsLeft = -1;
                                                    long resolvedReleaseClause = 0;
                                                    bool resolvedWillLeave = false;
                                                    string resolvedInjText = syncInjuryText;

                                                    Action subDone = () =>
                                                    {
                                                        if (Interlocked.Decrement(ref subPending) == 0)
                                                            emitAuditPlayer(resolvedExpiry, resolvedMonthsLeft, resolvedReleaseClause, resolvedWillLeave, resolvedInjText);
                                                    };

                                                    if (contractRef != null)
                                                    {
                                                        BindObjPropsWithContext(contractRef, cProps, 280, false, _cachedMgrRef, teamRef, clubRef, (cv, ____) =>
                                                        {
                                                            try
                                                            {
                                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                                if (GameDateFormatHelper.TryParseToIsoDate(endRaw, out string parsedEndIso))
                                                                    resolvedExpiry = parsedEndIso;
                                                                else if (GameDateFormatHelper.TryParseToIsoDate(shortText, out string parsedShortIso))
                                                                    resolvedExpiry = parsedShortIso;
                                                                else
                                                                    resolvedExpiry = !string.IsNullOrEmpty(shortText) ? shortText : endRaw;

                                                                bool expSoon = TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                                resolvedMonthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(resolvedExpiry, gameDate, expSoon);
                                                                resolvedReleaseClause = TvToMoneyLong(cv.GetValueOrDefault("MinimumFeeReleaseClauseValue"));
                                                                resolvedWillLeave = TvToBool(cv.GetValueOrDefault("WillLeaveAtEndOfContract"));
                                                            }
                                                            catch { }
                                                            subDone();
                                                        });
                                                    }

                                                    if (injuryRef != null)
                                                    {
                                                        BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, _cachedMgrRef, teamRef, clubRef, (iv, ____) =>
                                                        {
                                                            try { resolvedInjText = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                                            subDone();
                                                        });
                                                    }
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"HandleClubAudit player[{idx}] error: {ex.Message}");
                                                    items[idx] = null;
                                                    finishAuditIfDone();
                                                }
                                            });
                                        }
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("HandleClubAudit players error: " + ex);
                                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":{MiniJson.Esc(clubName)},\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleClubAudit club error: " + ex);
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"count\":0,\"players\":[]}}");
                            }
                        });
                    });
                });
            });
        }

        private sealed class SimilarCandidate
        {
            public int DbIdx;
            public InteropReference PersonRef;
            public string RefKey;
            public long Uid;
            public string Name;
            public long Age;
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
                                "IsGoalkeeper", "PositionCombinedString", "NaturalPositionShortString",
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
                                    string srcPos = TvToStr(srcMeta.GetValueOrDefault("PositionCombinedString"));
                                    if (string.IsNullOrEmpty(srcPos)) srcPos = TvToStr(srcMeta.GetValueOrDefault("NaturalPositionShortString"));
                                    long srcCa = TvToLong(srcMeta.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                    long srcPa = TvToLong(srcMeta.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                    var srcClubRef = srcMeta.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                    int effectiveMaxAge = SimilarityHelper.ResolveEffectiveMaxAge(maxAgeRaw, srcAge);

                                    string[] attrKeys = srcIsGk ? SimilarityHelper.GkAttrKeys : SimilarityHelper.OutfieldAttrKeys;
                                    var attrProps = new List<string>(attrKeys);

                                    string sourceJson = $"{{\"refKey\":{MiniJson.Esc(srcRefKey)},\"uid\":{MiniJson.Num(srcUid)},\"name\":{MiniJson.Esc(srcName)},\"age\":{MiniJson.Num(srcAge)},\"position\":{MiniJson.Esc(srcPos)},\"isGoalkeeper\":{(srcIsGk ? "true" : "false")},\"ca\":{MiniJson.Num(srcCa)},\"pa\":{MiniJson.Num(srcPa)}}}";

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
                                                "IsPlayer", "IsGoalkeeper", "IsUnemployed",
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
                                                            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                                            long effPa = ScoutFilterHelper.EffectivePotential(pa);

                                                            if (isPlayer
                                                                && (ca > 0 || effPa > 0)
                                                                && isGk == srcIsGk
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

        // ==================== /api/opposition (v5.0 Opposition Scout + v6.3.2 RAM Turbo Read) ====================
        private void HandleOpposition(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"players\":[]}}");
                return;
            }

            var sw = Stopwatch.StartNew();
            EnsureContextRefsThen(() =>
            {
                ResolveEntity("club", clubRefKey, (oppClubRef, rErr) =>
                {
                    if (oppClubRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Club not found")},\"count\":0,\"players\":[]}}");
                        return;
                    }
                    CaptureSaveGuid(oppClubRef);

                    var clubProps = new List<string>(OppositionHelper.OppositionClubProps);
                    BindObjPropsWithContext(oppClubRef, clubProps, 500, false, _cachedMgrRef, _cachedTeamRef, oppClubRef, (cVals, _) =>
                    {
                        try
                        {
                            long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;
                            string clubName = TvToStr(cVals.GetValueOrDefault("Name"));
                            long clubRep = TvToLongOrDyn(cVals.GetValueOrDefault("Reputation")) ?? 0;
                            int clubDbIdx = ExtractCategoryDbIndex(oppClubRef, EntityCategory.Club);
                            string resolvedClubRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Club, clubUid, clubDbIdx, string.IsNullOrWhiteSpace(clubRefKey) ? "club" : clubRefKey.Trim());
                            CacheEntity(resolvedClubRefKey, oppClubRef);
                            if (clubUid > 0) CacheEntity($"c_{MiniJson.Num(clubUid)}", oppClubRef);

                            var oppMainTeam = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                            if (oppMainTeam == null)
                            {
                                var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                if (teams != null && teams.Count > 0)
                                    oppMainTeam = teams[0]?.Get()?.TryCast<InteropReference>();
                            }

                            if (oppMainTeam == null)
                            {
                                string emptyClubJson = $"{{\"refKey\":{MiniJson.Esc(resolvedClubRefKey)},\"uid\":{MiniJson.Num(clubUid)},\"name\":{MiniJson.Esc(clubName)},\"reputation\":{MiniJson.Num(clubRep)},\"managerName\":\"\",\"managerCa\":0}}";
                                onDone($"{{\"ok\":true,\"club\":{emptyClubJson},\"count\":0,\"players\":[]}}");
                                return;
                            }

                            var teamProps = new List<string>(OppositionHelper.OppositionTeamProps);
                            BindObjPropsWithContext(oppMainTeam, teamProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (tVals, __) =>
                            {
                                try
                                {
                                    var mgrRef = tVals.GetValueOrDefault("Manager")?.Get()?.TryCast<InteropReference>();
                                    var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                                    int count = OppositionHelper.ClampPlayerCount(list != null ? list.Count : 0);

                                    string managerName = "";
                                    long managerCa = 0;
                                    var playerJsons = new string[count];
                                    int ramHits = 0;

                                    int totalPending = (mgrRef != null ? 1 : 0) + count;
                                    Action emitOpposition = () =>
                                    {
                                        sw.Stop();
                                        var valid = playerJsons.Where(x => x != null).ToList();
                                        int finalRamHits = Volatile.Read(ref ramHits);
                                        string ramJson = $"{{\"used\":{(finalRamHits > 0 ? "true" : "false")},\"ramHits\":{MiniJson.Num(finalRamHits)},\"total\":{MiniJson.Num(valid.Count)},\"elapsedMs\":{MiniJson.Num(sw.ElapsedMilliseconds)}}}";
                                        string clubJson = $"{{\"refKey\":{MiniJson.Esc(resolvedClubRefKey)},\"uid\":{MiniJson.Num(clubUid)},\"name\":{MiniJson.Esc(clubName)},\"reputation\":{MiniJson.Num(clubRep)},\"managerName\":{MiniJson.Esc(managerName)},\"managerCa\":{MiniJson.Num(managerCa)}}}";
                                        onDone($"{{\"ok\":true,\"club\":{clubJson},\"count\":{MiniJson.Num(valid.Count)},\"ramTurbo\":{ramJson},\"players\":[{string.Join(",", valid)}]}}");
                                    };

                                    if (totalPending == 0)
                                    {
                                        emitOpposition();
                                        return;
                                    }

                                    Action partDone = () =>
                                    {
                                        if (Interlocked.Decrement(ref totalPending) == 0)
                                            emitOpposition();
                                    };

                                    if (mgrRef != null)
                                    {
                                        var mgrProps = new List<string>(OppositionHelper.OppositionManagerProps);
                                        BindObjPropsWithContext(mgrRef, mgrProps, 400, false, _cachedMgrRef, oppMainTeam, oppClubRef, (mv, ___) =>
                                        {
                                            try
                                            {
                                                long mUid = TvToLong(mv.GetValueOrDefault("UniqueId")) ?? 0;
                                                string mName = TvToStr(mv.GetValueOrDefault("Name"));
                                                if (string.IsNullOrEmpty(mName)) mName = TvToStr(mv.GetValueOrDefault("NameSortOrder"));
                                                managerName = mName;
                                                managerCa = TvToLong(mv.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                                int mDbIdx = ExtractCategoryDbIndex(mgrRef, EntityCategory.Person);
                                                if (mDbIdx >= 0) CacheEntity(RefKeyHelper.BuildRefKey(EntityCategory.Person, mUid, mDbIdx), mgrRef);
                                                if (mUid > 0) CacheEntity($"p_{MiniJson.Num(mUid)}", mgrRef);
                                            }
                                            catch { }
                                            finally { partDone(); }
                                        });
                                    }

                                    Action<int, InteropReference, Dictionary<string, TypedValue>, RamOppositionPlayerSnapshot, Action> finishOppositionPlayer = (idx, pref, vals, ramSnap, completeItem) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                            string pRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"opp_{MiniJson.Num(idx)}");
                                            CacheEntity(pRefKey, pref);
                                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                            string name = TvToStr(vals.GetValueOrDefault("Name"));
                                            if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                            long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                            string pos = TvToStr(vals.GetValueOrDefault("PositionCombinedString"));
                                            if (string.IsNullOrEmpty(pos)) pos = TvToStr(vals.GetValueOrDefault("NaturalPositionShortString"));
                                            bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                                            long ca, pa, condition, sharpness, fatigue, morale;
                                            int composure, bravery, concentration, anticipation, pace, acceleration, finishing;
                                            int importantMatches, consistency, dirtiness, injuryProneness;

                                            if (ramSnap != null)
                                            {
                                                ca = ramSnap.Ca;
                                                pa = ramSnap.Pa;
                                                condition = ramSnap.Condition;
                                                sharpness = ramSnap.Sharpness;
                                                fatigue = ramSnap.Fatigue;
                                                morale = ramSnap.Morale;
                                                composure = ramSnap.Composure;
                                                bravery = ramSnap.Bravery;
                                                concentration = ramSnap.Concentration;
                                                anticipation = ramSnap.Anticipation;
                                                pace = ramSnap.Pace;
                                                acceleration = ramSnap.Acceleration;
                                                finishing = ramSnap.Finishing;
                                                importantMatches = ramSnap.ImportantMatches;
                                                consistency = ramSnap.Consistency;
                                                dirtiness = ramSnap.Dirtiness;
                                                injuryProneness = ramSnap.InjuryProneness;
                                            }
                                            else
                                            {
                                                ca = TvToLong(vals.GetValueOrDefault("PlayerCurrentAbility")) ?? 0;
                                                pa = TvToLong(vals.GetValueOrDefault("PlayerPotentialAbility")) ?? 0;
                                                condition = TvToLongOrDyn(vals.GetValueOrDefault("Condition")) ?? 0;
                                                sharpness = TvToLongOrDyn(vals.GetValueOrDefault("Sharpness")) ?? 0;
                                                fatigue = TvToLongOrDyn(vals.GetValueOrDefault("Fatigue")) ?? 0;
                                                morale = TvToLongOrDyn(vals.GetValueOrDefault("Morale")) ?? 0;

                                                composure = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeComposure")));
                                                bravery = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeBravery")));
                                                concentration = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeConcentration")));
                                                anticipation = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeAnticipation")));
                                                pace = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributePace")));
                                                acceleration = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeAcceleration")));
                                                finishing = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("AttributeFinishing")));
                                                importantMatches = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")));
                                                consistency = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Consistency")));
                                                dirtiness = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("Dirtiness")));
                                                injuryProneness = OppositionHelper.ClampAttr(TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")));
                                            }

                                            string moraleText = TvToStrOrDyn(vals.GetValueOrDefault("MoraleString"));
                                            if (string.IsNullOrEmpty(moraleText))
                                            {
                                                moraleText = ramSnap != null
                                                    ? morale.ToString(CultureInfo.InvariantCulture)
                                                    : TvToStrOrDyn(vals.GetValueOrDefault("Morale"));
                                            }
                                            bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                                            long suspensions = TvToLong(vals.GetValueOrDefault("SuspensionsCount")) ?? 0;

                                            InteropReference injuryRef = null;
                                            string syncInjText = isInjured
                                                ? ExtractSyncInjuryText(vals.GetValueOrDefault("CurrentInjury"), out injuryRef)
                                                : "";

                                            Action<string> emitOppPlayer = injuryText =>
                                            {
                                                var sb = new StringBuilder(512);
                                                sb.Append("{");
                                                sb.Append($"\"refKey\":{MiniJson.Esc(pRefKey)},");
                                                sb.Append($"\"uid\":{MiniJson.Num(uid)},");
                                                sb.Append($"\"name\":{MiniJson.Esc(name)},");
                                                sb.Append($"\"age\":{MiniJson.Num(age)},");
                                                sb.Append($"\"position\":{MiniJson.Esc(pos)},");
                                                sb.Append($"\"isGoalkeeper\":{(isGk ? "true" : "false")},");
                                                sb.Append($"\"ca\":{MiniJson.Num(ca)},");
                                                sb.Append($"\"pa\":{MiniJson.Num(pa)},");
                                                sb.Append($"\"condition\":{MiniJson.Num(condition)},");
                                                sb.Append($"\"sharpness\":{MiniJson.Num(sharpness)},");
                                                sb.Append($"\"fatigue\":{MiniJson.Num(fatigue)},");
                                                sb.Append($"\"morale\":{MiniJson.Num(morale)},");
                                                sb.Append($"\"moraleText\":{MiniJson.Esc(moraleText)},");
                                                sb.Append($"\"isInjured\":{(isInjured ? "true" : "false")},");
                                                sb.Append($"\"injuryText\":{MiniJson.Esc(injuryText ?? "")},");
                                                sb.Append($"\"suspensions\":{MiniJson.Num(suspensions)},");
                                                sb.Append($"\"composure\":{MiniJson.Num(composure)},");
                                                sb.Append($"\"bravery\":{MiniJson.Num(bravery)},");
                                                sb.Append($"\"concentration\":{MiniJson.Num(concentration)},");
                                                sb.Append($"\"anticipation\":{MiniJson.Num(anticipation)},");
                                                sb.Append($"\"pace\":{MiniJson.Num(pace)},");
                                                sb.Append($"\"acceleration\":{MiniJson.Num(acceleration)},");
                                                sb.Append($"\"finishing\":{MiniJson.Num(finishing)},");
                                                sb.Append($"\"importantMatches\":{MiniJson.Num(importantMatches)},");
                                                sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
                                                sb.Append($"\"dirtiness\":{MiniJson.Num(dirtiness)},");
                                                sb.Append($"\"injuryProneness\":{MiniJson.Num(injuryProneness)}");
                                                sb.Append("}");
                                                playerJsons[idx] = sb.ToString();
                                                completeItem();
                                            };

                                            if (injuryRef != null)
                                            {
                                                BindObjPropsWithContext(injuryRef, new List<string> { "InjuryDescription" }, 220, false, _cachedMgrRef, oppMainTeam, oppClubRef, (iv, ____) =>
                                                {
                                                    string txt = syncInjText;
                                                    try { txt = TvToStrOrDyn(iv.GetValueOrDefault("InjuryDescription")); } catch { }
                                                    emitOppPlayer(txt);
                                                });
                                            }
                                            else
                                            {
                                                emitOppPlayer(syncInjText);
                                            }
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandleOpposition player[{idx}] error: {ex.Message}");
                                            playerJsons[idx] = null;
                                            completeItem();
                                        }
                                    };

                                    bool useRamTurbo = _ramEngine != null && _ramEngine.IsReady;
                                    var liteProps = useRamTurbo ? new List<string>(OppositionHelper.OppositionPlayerLiteMetaProps) : null;
                                    List<string> fullProps = useRamTurbo ? null : new List<string>(OppositionHelper.OppositionPlayerProps);

                                    for (int i = 0; i < count; i++)
                                    {
                                        int idx = i;
                                        InteropReference pref = null;
                                        try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                                        if (pref == null)
                                        {
                                            partDone();
                                            continue;
                                        }

                                        int itemDone = 0;
                                        Action completeItem = () =>
                                        {
                                            if (Interlocked.Exchange(ref itemDone, 1) == 0)
                                                partDone();
                                        };

                                        CaptureSaveGuid(pref);
                                        if (useRamTurbo)
                                        {
                                            BindObjPropsWithContext(pref, liteProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (vals, ___) =>
                                            {
                                                bool handedOff = false;
                                                try
                                                {
                                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                                    int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                                    if (_ramEngine != null && _ramEngine.IsReady && uid > 0
                                                        && _ramEngine.TryReadOppositionPlayerRam(dbIdx, uid, out var ramSnap))
                                                    {
                                                        Interlocked.Increment(ref ramHits);
                                                        handedOff = true;
                                                        finishOppositionPlayer(idx, pref, vals, ramSnap, completeItem);
                                                    }
                                                    else
                                                    {
                                                        var fallbackProps = fullProps ?? (fullProps = new List<string>(OppositionHelper.OppositionPlayerProps));
                                                        handedOff = true;
                                                        BindObjPropsWithContext(pref, fallbackProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (fVals, ____) =>
                                                        {
                                                            finishOppositionPlayer(idx, pref, fVals, null, completeItem);
                                                        });
                                                    }
                                                }
                                                catch (Exception ex)
                                                {
                                                    handedOff = false;
                                                    Plugin.WriteLog($"HandleOpposition RAM player[{idx}] error: {ex.Message}");
                                                    playerJsons[idx] = null;
                                                }
                                                finally
                                                {
                                                    if (!handedOff)
                                                        completeItem();
                                                }
                                            });
                                        }
                                        else
                                        {
                                            BindObjPropsWithContext(pref, fullProps, 550, false, _cachedMgrRef, oppMainTeam, oppClubRef, (vals, ___) =>
                                            {
                                                finishOppositionPlayer(idx, pref, vals, null, completeItem);
                                            });
                                        }
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleOpposition team error: " + ex);
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"players\":[]}}");
                                }
                            });
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleOpposition club error: " + ex);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"players\":[]}}");
                        }
                    });
                });
            });
        }

        // ==================== HTTP Server ====================
        private void StartHttpServer()
        {
            _http = new HttpListener();
            _http.Prefixes.Add("http://127.0.0.1:27027/");
            _http.Start();
            _httpThread = new Thread(HttpLoop) { IsBackground = true, Name = "FM27StudioHttp" };
            _httpThread.Start();
        }

        private void HttpLoop()
        {
            while (_running && _http != null && _http.IsListening)
            {
                try
                {
                    var ctx = _http.GetContext();
                    ThreadPool.QueueUserWorkItem(HandleHttpCallback, ctx);
                }
                catch (HttpListenerException hex)
                {
                    if (!_running || _http == null || !_http.IsListening) break;
                    Plugin.WriteLog($"HttpLoop transient HttpListenerException ({hex.ErrorCode}): {hex.Message}");
                    continue;
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    if (!_running || _http == null || !_http.IsListening) break;
                    Plugin.WriteLog("HttpLoop error: " + ex.Message);
                    continue;
                }
            }
        }

        private void HandleHttpCallback(object state)
        {
            HandleHttp((HttpListenerContext)state);
        }

        private static bool TryReadRequestBodyCapped(HttpListenerRequest req, int maxBytes, out string body, out string err)
        {
            body = "";
            err = null;
            if (!req.HasEntityBody) return true;

            if (req.ContentLength64 > maxBytes)
            {
                err = $"Request body exceeds {maxBytes} byte limit";
                return false;
            }

            using (var ms = new MemoryStream())
            {
                byte[] buf = new byte[16384];
                int total = 0;
                int read;
                while ((read = req.InputStream.Read(buf, 0, buf.Length)) > 0)
                {
                    total += read;
                    if (total > maxBytes)
                    {
                        err = $"Request body exceeds {maxBytes} byte limit";
                        return false;
                    }
                    ms.Write(buf, 0, read);
                }
                body = Encoding.UTF8.GetString(ms.ToArray());
                return true;
            }
        }

        private static void WriteJsonResponseWithStatus(HttpListenerResponse resp, int statusCode, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json ?? "{}");
            resp.StatusCode = statusCode;
            resp.ContentType = "application/json; charset=utf-8";
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private static void WriteJsonResponse(HttpListenerResponse resp, string json)
        {
            WriteJsonResponseWithStatus(resp, 200, json);
        }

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
                MinConsistency = ScoutFilterHelper.ParseOptionalLong(qs?["minConsistency"]),
                MinImportantMatches = ScoutFilterHelper.ParseOptionalLong(qs?["minImportantMatches"]),
                MinProfessionalism = ScoutFilterHelper.ParseOptionalLong(qs?["minProfessionalism"]),
                MaxInjuryProneness = ScoutFilterHelper.ParseOptionalLong(qs?["maxInjuryProneness"]),
                AttrFilters = parsedAttrs.Count > 0 ? parsedAttrs : null
            };
            return true;
        }

        private void HandleHttp(HttpListenerContext ctx)
        {
            try
            {
                // [M-1 + v6.3.1] Restrict CORS strictly to localhost / 127.0.0.1 / tauri.localhost & block evil cross-origin CSRF
                string origin = ctx.Request.Headers["Origin"];
                if (CorsHelper.ShouldBlockCrossOrigin(origin))
                {
                    WriteJsonResponseWithStatus(
                        ctx.Response,
                        403,
                        "{\"ok\":false,\"code\":\"origin_forbidden\",\"error\":\"Blocked cross-origin request\"}");
                    return;
                }
                if (CorsHelper.IsAllowedOrigin(origin))
                {
                    ctx.Response.Headers.Add("Access-Control-Allow-Origin", origin);
                    ctx.Response.Headers.Add("Vary", "Origin");
                    ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                    ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type");
                    ctx.Response.Headers.Add("Access-Control-Allow-Private-Network", "true");
                }

                if (string.Equals(ctx.Request.HttpMethod, "OPTIONS", StringComparison.OrdinalIgnoreCase))
                {
                    ctx.Response.StatusCode = 204;
                    return;
                }

                string rawPath = ctx.Request.Url != null ? (ctx.Request.Url.AbsolutePath ?? "/") : "/";
                string path = rawPath.TrimEnd('/').ToLowerInvariant();
                if (path.Length == 0) path = "/";

                var qs = ctx.Request.QueryString;

                if (TryHandleImageRequest(ctx, path, qs))
                    return;

                // [v6.3.0 + v6.3.1] Handle lightweight /api/cancel, /api/logs, and /api/safety directly off-main-thread
                // so cancelling a long scan, viewing logs, or toggling safety locks NEVER blocks behind Unity main-thread work!
                if (path == "/api/cancel")
                {
                    string cancelId = (qs["id"] ?? qs["reqId"] ?? "").Trim();
                    WriteJsonResponse(ctx.Response, RegisterCooperativeCancel(cancelId));
                    return;
                }
                if (path == "/api/logs")
                {
                    int tail = int.TryParse(qs["tail"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int tl) ? tl : 60;
                    WriteJsonResponse(ctx.Response, BuildBridgeLogsJson(tail));
                    return;
                }
                if (path == "/api/safety")
                {
                    if (string.Equals(ctx.Request.HttpMethod, "POST", StringComparison.OrdinalIgnoreCase))
                    {
                        if (!TryReadRequestBodyCapped(ctx.Request, MaxRequestBodyBytes, out string safetyBody, out string safetyBodyErr))
                        {
                            WriteJsonResponse(ctx.Response, $"{{\"ok\":false,\"error\":{MiniJson.Esc(safetyBodyErr)}}}");
                            return;
                        }
                        WriteJsonResponse(ctx.Response, HandlePostSafety(safetyBody));
                    }
                    else
                    {
                        WriteJsonResponse(ctx.Response, BuildSafetyJson());
                    }
                    return;
                }

                if (_readOnlyMode && IsMutatingEndpointPath(path))
                {
                    WriteJsonResponse(ctx.Response, ReadOnlyModeErrorJson);
                    return;
                }

                if (!TryReadRequestBodyCapped(ctx.Request, MaxRequestBodyBytes, out string body, out string bodyErr))
                {
                    WriteJsonResponse(ctx.Response, $"{{\"ok\":false,\"error\":{MiniJson.Esc(bodyErr)}}}");
                    return;
                }

                string reqId = (qs["reqId"] ?? "").Trim();
                var tcs = new TaskCompletionSource<string>();
                int callerCancelled = 0;
                Func<bool> isCancelled = () => Volatile.Read(ref callerCancelled) != 0
                    || (!string.IsNullOrEmpty(reqId) && _cancelledReqIds.ContainsKey(reqId));

                _mainQueue.Enqueue(() =>
                {
                    if (isCancelled())
                    {
                        tcs.TrySetResult("{\"ok\":false,\"error\":\"Request timed out\"}");
                        return;
                    }
                    try
                    {
                        if (IsMutatingEndpointPath(path))
                        {
                            if (_readOnlyMode)
                            {
                                tcs.TrySetResult(ReadOnlyModeErrorJson);
                                return;
                            }
                            if (!TryCheckWriteSaveGuid(body, out string saveGuidErr))
                            {
                                tcs.TrySetResult(saveGuidErr);
                                return;
                            }
                        }

                        switch (path)
                        {
                            case "/":
                            case "/status":
                            case "/api/status":
                                HandleStatus(res => tcs.TrySetResult(res));
                                break;
                            case "/api/teams":
                                HandleTeams(qs["refKey"] ?? qs["clubRefKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/squad":
                                int? teamIdx = int.TryParse(qs["teamIndex"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int ti) ? ti : (int?)null;
                                HandleSquad(teamIdx, qs["scope"] ?? "first", qs["clubRefKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/staff":
                                HandleStaff(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/nations":
                                HandleNations(res => tcs.TrySetResult(res));
                                break;
                            case "/api/viewed":
                                HandleViewed(res => tcs.TrySetResult(res));
                                break;
                            case "/api/entity":
                                HandleLoadEntity(qs["target"] ?? "club", qs["refKey"], qs["sections"] ?? "all", isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/scan":
                                int start = int.TryParse(qs["start"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int s) ? s : 0;
                                int cnt = int.TryParse(qs["count"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int c) ? c : 40;
                                if (!ParseScoutFilterCriteria(qs, out var scanFilter, out string scanAttrsErr))
                                {
                                    tcs.TrySetResult($"{{\"ok\":false,\"error\":{MiniJson.Esc(scanAttrsErr)},\"items\":[]}}");
                                    break;
                                }
                                HandleScan(qs["type"] ?? "person", start, cnt, scanFilter, res => tcs.TrySetResult(res));
                                break;
                            case "/api/scout":
                                if (!ParseScoutFilterCriteria(qs, out var scoutFilter, out string scoutAttrsErr))
                                {
                                    tcs.TrySetResult($"{{\"ok\":false,\"error\":{MiniJson.Esc(scoutAttrsErr)},\"type\":\"person\",\"smart\":true,\"scanned\":0,\"eliteClubsScanned\":0,\"bandsScanned\":0,\"start\":0,\"count\":0,\"items\":[]}}");
                                    break;
                                }
                                int? scoutLimitRaw = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int scl) ? scl : (int?)null;
                                int scoutLimit = SmartScoutHelper.ClampLimit(scoutLimitRaw);
                                HandleSmartScout(scoutFilter, scoutLimit, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/search":
                                int lim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int l) ? l : 60;
                                HandleSearch(qs["q"] ?? qs["query"] ?? "", lim, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/db-search":
                                if (!int.TryParse(qs["tableType"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int dbTt))
                                {
                                    tcs.TrySetResult("{\"ok\":false,\"error\":\"Missing or invalid 'tableType' query parameter\",\"count\":0,\"results\":[]}");
                                    break;
                                }
                                int dbLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int dl) ? dl : 40;
                                HandleDbSearch(dbTt, qs["q"] ?? qs["query"] ?? "", dbLim, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/table":
                                HandleTable(qs["id"] ?? qs["tableId"], isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/table/row":
                                HandleTableRow(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/field/meta":
                                HandleFieldMeta(qs["id"] ?? qs["fieldId"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/field/optional":
                                HandleFieldOptional(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/field/set":
                                HandleSetField(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/field/set-record":
                                HandleSetFieldRecord(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/fields/batch":
                                HandleBatchFields(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/action":
                                HandleAction(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/event":
                                HandleEvent(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/move":
                                HandleMove(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/swap":
                                HandleSwap(body, res => tcs.TrySetResult(res));
                                break;
                            case "/api/person/stats":
                                HandlePersonStats(qs["refKey"], qs["target"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/youth-intake":
                                HandleYouthIntake(qs["refKey"] ?? qs["clubRefKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/shortlists":
                                int? slIdx = int.TryParse(qs["index"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sli) ? sli : (int?)null;
                                HandleShortlists(qs["kind"] ?? "player", slIdx, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/club/audit":
                                HandleClubAudit(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/similar":
                                int? simMaxAge = int.TryParse(qs["maxAge"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sma) ? sma : (int?)null;
                                int? simMinPa = int.TryParse(qs["minPa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int smpa) ? smpa : (int?)null;
                                bool simFree = ScoutFilterHelper.ParseBoolFlag(qs["freeAgent"]);
                                int? simContractMonths = int.TryParse(qs["contractMonths"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int scm) ? scm : (int?)null;
                                int? simLimit = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int slm) ? slm : (int?)null;
                                int? simScanLimit = int.TryParse(qs["scanLimit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int ssl) ? ssl : (int?)null;
                                int? simStart = int.TryParse(qs["start"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int sst) ? sst : (int?)null;
                                HandleSimilar(qs["refKey"], simMaxAge, simMinPa, simFree, simContractMonths, simLimit, simScanLimit, simStart, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/opposition":
                                HandleOpposition(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/bargains":
                                int bMaxAge = int.TryParse(qs["maxAge"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bma) ? bma : 32;
                                int bMinPa = int.TryParse(qs["minPa"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bmp) ? bmp : 135;
                                long bMaxFee = long.TryParse(qs["maxFee"], NumberStyles.Integer, CultureInfo.InvariantCulture, out long bmf) ? bmf : 0L;
                                int bMonths = int.TryParse(qs["contractMonths"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int bcm) ? bcm : 12;
                                int bLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int blm) ? blm : 60;
                                HandleBargains(qs["mode"] ?? "all", bMaxAge, bMinPa, bMaxFee, bMonths, bLim, isCancelled, res => tcs.TrySetResult(res));
                                break;
                            case "/api/db-tables":
                                HandleExtendedDbTables(res => tcs.TrySetResult(res));
                                break;
                            case "/api/tactics":
                                HandleTactics(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/datahub":
                                HandleDataHub(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/match/live":
                                HandleLiveMatch(res => tcs.TrySetResult(res));
                                break;
                            case "/api/finances":
                                HandleFinances(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/dynamics":
                                HandleDynamics(qs["clubRefKey"] ?? qs["refKey"], res => tcs.TrySetResult(res));
                                break;
                            case "/api/fixtures":
                                int fixLim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int fl) ? fl : 15;
                                HandleFixtures(qs["clubRefKey"] ?? qs["refKey"], fixLim, res => tcs.TrySetResult(res));
                                break;
                            case "/api/image/status":
                                HandleImageStatus(res => tcs.TrySetResult(res));
                                break;
                            case "/api/ram/diag":
                                HandleRamDiag(res => tcs.TrySetResult(res));
                                break;
                            case "/api/ram/reset":
                                HandleRamReset(res => tcs.TrySetResult(res));
                                break;
                            case "/api/ram/batch":
                                HandleRamBatch(body, res => tcs.TrySetResult(res));
                                break;
                            default:
                                tcs.TrySetResult("{\"ok\":false,\"error\":\"Unknown endpoint\"}");
                                break;
                        }
                    }
                    catch (Exception ex) { tcs.TrySetResult($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}"); }
                });

                string resp;
                if (tcs.Task.Wait(30000))
                {
                    resp = tcs.Task.Result;
                }
                else
                {
                    Interlocked.Exchange(ref callerCancelled, 1);
                    resp = "{\"ok\":false,\"error\":\"Request timed out\"}";
                }

                WriteJsonResponse(ctx.Response, resp);
                if (!string.IsNullOrEmpty(reqId))
                    _cancelledReqIds.TryRemove(reqId, out _);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleHttp error: " + ex.Message);
            }
            finally
            {
                try { ctx.Response.Close(); } catch { }
            }
        }
    }
}
