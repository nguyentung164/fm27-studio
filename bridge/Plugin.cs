using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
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
    [BepInPlugin("com.nqt.fm27.studiobridge", "FM27 Studio Bridge", "3.0.1")]
    public class Plugin : BasePlugin
    {
        internal const string BridgeVersion = "3.0.1";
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
            sessionId = 0;
            if (string.IsNullOrEmpty(fieldId)) return false;
            if (fieldId.Length < 5 || fieldId[0] != 's') return false;

            int sep = fieldId.IndexOf("_f", 1, StringComparison.Ordinal);
            if (sep <= 1 || sep + 2 >= fieldId.Length) return false;

            for (int i = 1; i < sep; i++)
            {
                char c = fieldId[i];
                if (c < '0' || c > '9') return false;
            }
            for (int i = sep + 2; i < fieldId.Length; i++)
            {
                char c = fieldId[i];
                if (c < '0' || c > '9') return false;
            }

            if (!long.TryParse(fieldId.Substring(1, sep - 1), NumberStyles.None, CultureInfo.InvariantCulture, out long sid) || sid <= 0)
                return false;
            if (!long.TryParse(fieldId.Substring(sep + 2), NumberStyles.None, CultureInfo.InvariantCulture, out long seq) || seq <= 0)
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

            // Fallback invariant parse only when string contains a 4-digit year (avoids ambiguous short numbers)
            if (s.Length >= 8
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
            fee = null;
            err = null;
            if (string.IsNullOrWhiteSpace(raw)) return true;

            if (!long.TryParse(raw.Trim(), NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long parsed)
                || parsed < 0)
            {
                err = $"Invalid 'fee': {raw}";
                return false;
            }
            fee = parsed;
            return true;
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
            if (!string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase)) return false;
            if (!string.IsNullOrEmpty(uri.UserInfo)) return false;
            if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment)) return false;
            if (!string.Equals(uri.AbsolutePath, "/", StringComparison.Ordinal)) return false;

            string authority = uri.GetLeftPart(UriPartial.Authority);
            if (!string.Equals(origin, authority, StringComparison.OrdinalIgnoreCase)) return false;

            return string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)
                || string.Equals(uri.Host, "127.0.0.1", StringComparison.Ordinal);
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

        public static bool ParseBoolFlag(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return false;
            string t = s.Trim();
            return t == "1" || t.Equals("true", StringComparison.OrdinalIgnoreCase) || t.Equals("yes", StringComparison.OrdinalIgnoreCase);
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

            if (f.MinCa.HasValue && ca < f.MinCa.Value) return false;
            if (f.MaxCa.HasValue && ca > f.MaxCa.Value) return false;
            if (f.MinPa.HasValue && pa < f.MinPa.Value) return false;
            if (f.MaxPa.HasValue && pa > f.MaxPa.Value) return false;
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

    internal sealed class EntitySession
    {
        private readonly object _lock = new object();
        private readonly HashSet<string> _fieldIds = new HashSet<string>(StringComparer.Ordinal);
        private volatile bool _disposed;

        public long SessionId { get; }
        public string CanonicalId { get; }
        public BindingScope Scope { get; }
        public bool IsDisposed => _disposed || Scope.IsDisposed;

        public EntitySession(long sessionId, string canonicalId, BindingScope scope)
        {
            SessionId = sessionId;
            CanonicalId = canonicalId;
            Scope = scope;
        }

        public bool TryAddField(string fieldId, FieldRecord rec, ConcurrentDictionary<string, FieldRecord> fieldMap, int maxFieldMapSize)
        {
            lock (_lock)
            {
                if (_disposed || Scope.IsDisposed) return false;
                if (fieldMap.Count >= maxFieldMapSize) return false;
                fieldMap[fieldId] = rec;
                _fieldIds.Add(fieldId);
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

        public void Dispose(BindingSubsystem bindings, ConcurrentDictionary<string, FieldRecord> fieldMap)
        {
            List<string> ids;
            lock (_lock)
            {
                if (_disposed) return;
                _disposed = true;
                ids = new List<string>(_fieldIds);
                _fieldIds.Clear();
            }
            for (int i = 0; i < ids.Count; i++)
                fieldMap.TryRemove(ids[i], out _);
            try { Scope.Dispose(bindings); } catch { }
        }
    }

    internal sealed class FieldRecord
    {
        public string Id;
        public long Sequence;
        public string SectionGroup;
        public string PathLabel;
        public string Name;
        public string Kind; // number | boolean | string | cash | date | color | ref | null
        public string NumericKindName; // SignedWhole | UnsignedWhole | FloatingPoint | Invalid | ""
        public string NumericTypeName; // DynamicNumber | Single | Double | Int32 | Int64 | UInt32 | UInt64 | etc.
        public string DateTypeName; // GameDate | SI.Core.DateTime | ""
        public string FieldPersistentId;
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

    internal sealed class BridgeController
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
        private readonly ConcurrentDictionary<string, uint> _propIdCache = new ConcurrentDictionary<string, uint>(StringComparer.Ordinal);
        private readonly ConcurrentDictionary<int, InteropReference> _clubTeamsCache = new ConcurrentDictionary<int, InteropReference>();

        private readonly Queue<Action> _entityLoadQueue = new Queue<Action>();
        private bool _entityLoadBusy = false;

        private readonly Queue<Action> _searchQueue = new Queue<Action>();
        private bool _searchBusy = false;

        private int _tempCounter = 0;
        private long _entitySessionCounter = 0;
        private long _fieldCounter = 0;
        private int _saveGuid = 0;
        private int _saveGeneration = 0;
        private bool _wasInSave = false;

        private long _cachedClubUid = 0;
        private long _cachedManagerUid = 0;
        private long _cachedCaptainUid = 0;
        private InteropReference _cachedMgrRef = null;
        private InteropReference _cachedTeamRef = null;
        private InteropReference _cachedClubRef = null;

        private string _nationsCacheJson = null;
        private int _nationsCacheSaveGuid = 0;
        private List<Action<string>> _nationsInFlight = null;
        private int _clubTeamsCacheSaveGuid = 0;

        public void OnStart()
        {
            Plugin.WriteLog($"BridgeController.OnStart() v{Plugin.BridgeVersion}");
            try
            {
                _ownerToken = new Il2CppSystem.Object();
                StartHttpServer();
            }
            catch (Exception ex) { Plugin.WriteLog("OnStart error: " + ex); }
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
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            _nationsCacheJson = null;
            _nationsCacheSaveGuid = 0;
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
                    toDispose[i].Dispose(_bindings, _fieldMap);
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
            session.Dispose(_bindings, _fieldMap);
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
                all[i].Dispose(_bindings, _fieldMap);
            }
        }

        private bool IsEvictedFieldId(string fieldId)
        {
            return SessionEvictionTracker.TryParseFieldSessionId(fieldId, out long sid)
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
            _cachedClubUid = 0;
            _cachedManagerUid = 0;
            _cachedCaptainUid = 0;
            _cachedMgrRef = null;
            _cachedTeamRef = null;
            _cachedClubRef = null;
            // NEVER reset _fieldCounter or _entitySessionCounter so stale field IDs never collide!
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
                if (r.TryGetValue(1685218662u, out int dref) && dref != 0)
                {
                    tableType = (int)(((uint)dref >> 24) & 0xFFu);
                    dbIdx = dref & 0x00FFFFFF;
                    return tableType > 0 && dbIdx >= 0 && dbIdx <= RefKeyHelper.MaxDbIndex;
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

        private long? TvToAttrInt(TypedValue tv)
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
                onDone($"{{\"connected\":true,\"ready\":false,\"version\":{MiniJson.Esc(Plugin.BridgeVersion)},\"error\":{MiniJson.Esc(err)}}}");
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
            sb.Append("\"capabilities\":[\"date\",\"color\",\"dynamic_ref\",\"batch_set\",\"reactive_readback\",\"nations\",\"teams\",\"staff\",\"search\",\"field_meta\",\"field_optional\",\"event\",\"move\",\"national_team\"],");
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

        // ==================== /api/staff ====================
        private void HandleStaff(string clubRefKey, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)},\"count\":0,\"staff\":[]}}"); return; }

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

                        var props = new List<string>
                        {
                            "UniqueId", "Name", "NameSortOrder", "Age", "NationalityText",
                            "JobString", "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                            "NonPlayerWorldReputation", "ContextContractWeeklyWage", "IsNonPlayer"
                        };

                        var parsed = new (long uid, string json, bool isBoard)[snapshot.Count];
                        int rem = snapshot.Count;

                        for (int i = 0; i < snapshot.Count; i++)
                        {
                            int idx = i;
                            var item = snapshot[i];
                            CaptureSaveGuid(item.pref);
                            // [CRITICAL-3] JobString requires [team, human] sibling contexts!
                            BindObjPropsWithContext(item.pref, props, 500, false, _cachedMgrRef, effTeamCtx, effClubCtx, (vals, _) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int dbIdx = ExtractCategoryDbIndex(item.pref, EntityCategory.Person);
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"staff_{MiniJson.Num(idx)}");
                                    CacheEntity(refKey, item.pref);
                                    if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", item.pref);

                                    string name = TvToStr(vals.GetValueOrDefault("Name"));
                                    if (string.IsNullOrEmpty(name)) name = TvToStr(vals.GetValueOrDefault("NameSortOrder"));
                                    long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                    string nat = TvToStr(vals.GetValueOrDefault("NationalityText"));
                                    string job = TvToStr(vals.GetValueOrDefault("JobString"));
                                    long ca = TvToLong(vals.GetValueOrDefault("NonPlayerCurrentAbility")) ?? 0;
                                    long pa = TvToLong(vals.GetValueOrDefault("NonPlayerPotentialAbility")) ?? 0;
                                    long rep = TvToLongOrDyn(vals.GetValueOrDefault("NonPlayerWorldReputation")) ?? 0;
                                    long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;

                                    if (uid > 0 || !string.IsNullOrEmpty(name))
                                    {
                                        string json = $"{{\"refKey\":{MiniJson.Esc(refKey)},\"uid\":{MiniJson.Num(uid)},\"name\":{MiniJson.Esc(name)},\"age\":{MiniJson.Num(age)},\"nationality\":{MiniJson.Esc(nat)},\"job\":{MiniJson.Esc(job)},\"ca\":{MiniJson.Num(ca)},\"pa\":{MiniJson.Num(pa)},\"reputation\":{MiniJson.Num(rep)},\"wage\":{MiniJson.Num(wage)},\"isBoard\":{(item.isBoard ? "true" : "false")}}}";
                                        parsed[idx] = (uid, json, item.isBoard);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"HandleStaff person[{idx}] error: {ex.Message}");
                                }
                                finally
                                {
                                    if (Interlocked.Decrement(ref rem) == 0)
                                    {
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
                                        onDone($"{{\"ok\":true,\"count\":{MiniJson.Num(deduped.Count)},\"staff\":[{string.Join(",", deduped)}]}}");
                                    }
                                }
                            });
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

        private void HandleScan(string kind, int startIdx, int count, ScoutFilterCriteria filter, Action<string> onDone)
        {
            if (!EnsureSubsystems(out var err)) { onDone($"{{\"error\":{MiniJson.Esc(err)}}}"); return; }
            EnsureSaveGuidThen(
                () => EnsureContextRefsThen(() => RunScanInternal(kind, startIdx, count, filter, onDone)),
                guidErr => onDone($"{{\"error\":{MiniJson.Esc(guidErr)}}}"));
        }

        private void RunScanInternal(string kind, int startIdx, int count, ScoutFilterCriteria filter, Action<string> onDone)
        {
            EntityCategory cat = ParseScanCategory(kind);
            count = Math.Max(1, Math.Min(count, 80));
            startIdx = Math.Max(0, Math.Min(startIdx, RefKeyHelper.MaxDbIndex));
            if (startIdx + count - 1 > RefKeyHelper.MaxDbIndex)
                count = Math.Max(1, RefKeyHelper.MaxDbIndex - startIdx + 1);
            string q = (filter?.Query ?? "").Trim();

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
                default:
                    props = new List<string>
                    {
                        "UniqueId", "Name", "NameSortOrder",
                        "PlayerCurrentAbility", "PlayerPotentialAbility",
                        "NonPlayerCurrentAbility", "NonPlayerPotentialAbility",
                        "Age", "PositionCombinedString", "NaturalPositionShortString", "NationalityText",
                        "IsPlayer", "IsNonPlayer", "IsUnemployed", "IsInjured", "IsGoalkeeper",
                        "TransferValueRange", "ContextContractWeeklyWage",
                        "PlayerWorldReputation", "NonPlayerWorldReputation",
                        "Personality", "Consistency", "ImportantMatches",
                        "InjuryProneness", "AttributeProfessionalism",
                        "ContractClub"
                    };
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

                Action<Dictionary<string, TypedValue>> handleScanVals = vals =>
                {
                    bool delegatedClubName = false;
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
                            else
                            {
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
                                var clubRef = vals.GetValueOrDefault("ContractClub")?.Get()?.TryCast<InteropReference>();
                                bool isUnemployed = TvToBool(vals.GetValueOrDefault("IsUnemployed")) || clubRef == null;
                                bool isInjured = TvToBool(vals.GetValueOrDefault("IsInjured"));
                                bool isGk = TvToBool(vals.GetValueOrDefault("IsGoalkeeper"));

                                if (ScoutFilterHelper.MatchesPerson(filter, dbIdx, uid, name, effCa, effPa, age, pos, nat, isPlayer, isNonPlayer, isUnemployed, isGk))
                                {
                                    // [HIGH-6] Decode DynamicReference TransferValueRange + hidden AttributeValueReference properties properly
                                    string valRange = TvToTransferValueRange(vals.GetValueOrDefault("TransferValueRange"));
                                    long wage = TvToLongOrDyn(vals.GetValueOrDefault("ContextContractWeeklyWage")) ?? 0;
                                    long pRep = TvToLongOrDyn(vals.GetValueOrDefault("PlayerWorldReputation")) ?? 0;
                                    long npRep = TvToLongOrDyn(vals.GetValueOrDefault("NonPlayerWorldReputation")) ?? 0;
                                    long rep = isPlayer ? pRep : npRep;
                                    string personality = TvToStrOrDyn(vals.GetValueOrDefault("Personality"));
                                    long consistency = TvToAttrInt(vals.GetValueOrDefault("Consistency")) ?? 0;
                                    long impMatches = TvToAttrInt(vals.GetValueOrDefault("ImportantMatches")) ?? 0;
                                    long injProne = TvToAttrInt(vals.GetValueOrDefault("InjuryProneness")) ?? 0;
                                    long prof = TvToAttrInt(vals.GetValueOrDefault("AttributeProfessionalism")) ?? 0;

                                    Action<string> emitPerson = clubName =>
                                    {
                                        var sb = new StringBuilder(420);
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
                                        sb.Append($"\"value\":{MiniJson.Esc(valRange)},");
                                        sb.Append($"\"wage\":{MiniJson.Num(wage)},");
                                        sb.Append($"\"reputation\":{MiniJson.Num(rep)},");
                                        sb.Append($"\"personality\":{MiniJson.Esc(personality)},");
                                        sb.Append($"\"consistency\":{MiniJson.Num(consistency)},");
                                        sb.Append($"\"importantMatches\":{MiniJson.Num(impMatches)},");
                                        sb.Append($"\"injuryProneness\":{MiniJson.Num(injProne)},");
                                        sb.Append($"\"professionalism\":{MiniJson.Num(prof)}");
                                        sb.Append("}");
                                        results[slot] = sb.ToString();
                                    };

                                    if (clubRef != null)
                                    {
                                        delegatedClubName = true;
                                        BindObjProps(clubRef, new List<string> { "Name" }, 220, false, (cv, ___) =>
                                        {
                                            try { emitPerson(TvToStr(cv.GetValueOrDefault("Name"))); }
                                            catch { emitPerson(""); }
                                            finally { finishScanIfReady(); }
                                        });
                                    }
                                    else
                                    {
                                        emitPerson("");
                                    }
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
                        if (!delegatedClubName) finishScanIfReady();
                    }
                };

                if (cat == EntityCategory.Person)
                {
                    // [CRITICAL-3] TransferValueRange / IsUnemployed require [human] sibling context!
                    BindObjPropsWithContext(r, props, 500, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (vals, __) => handleScanVals(vals));
                }
                else
                {
                    BindObjProps(r, props, 500, false, (vals, __) => handleScanVals(vals));
                }
            }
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
            BindPathAsync("game.Search", 450, false, (_, stv) =>
            {
                if (isCancelled != null && isCancelled())
                {
                    onDone("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                    return;
                }

                var searchRef = stv?.Get()?.TryCast<InteropReference>();
                if (searchRef == null)
                {
                    onDone("{\"ok\":false,\"error\":\"game.Search reference unavailable\",\"count\":0,\"results\":[]}");
                    return;
                }

                var searchScope = new BindingScope();
                int phaseDone = 0;
                DelayedTask maxTimer = null;
                DelayedTask settleTimer = null;
                long querySentTicks = 0;

                Action readSearchResults = () =>
                {
                    if (Interlocked.Exchange(ref phaseDone, 1) != 0) return;
                    if (maxTimer != null) maxTimer.Cancelled = true;
                    var ps = Interlocked.Exchange(ref settleTimer, null);
                    if (ps != null) ps.Cancelled = true;
                    searchScope.Dispose(_bindings);

                    if (isCancelled != null && isCancelled())
                    {
                        onDone("{\"ok\":false,\"error\":\"Search cancelled\",\"count\":0,\"results\":[]}");
                        return;
                    }

                    var bucketProps = new List<string> { "PersonList", "Clubs", "Competitions", "Nations", "NationalTeamContainers" };
                    BindObjProps(searchRef, bucketProps, 500, false, (bVals, __) =>
                    {
                        try
                        {
                            var rawItems = new List<(InteropReference srRef, EntityCategory fallbackCat)>();
                            var buckets = new (string prop, EntityCategory cat)[]
                            {
                                ("PersonList", EntityCategory.Person),
                                ("Clubs", EntityCategory.Club),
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

                            if (rawItems.Count == 0)
                            {
                                onDone($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":0,\"results\":[]}}");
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
                                    onDone($"{{\"ok\":true,\"query\":{MiniJson.Esc(q)},\"count\":{MiniJson.Num(valid.Count)},\"results\":[{string.Join(",", valid)}]}}");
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
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandleSearch buckets error: " + ex);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        }
                    });
                };

                // Mount searchRef and watch SearchIsFinished
                try
                {
                    string rootName = $"fm27s_srch_{Interlocked.Increment(ref _tempCounter)}";
                    var rootSpan = Il2CppSystem.MemoryExtensions.AsSpan(rootName);
                    var rootKey = _bindings.Set(ref rootSpan, TypedValue.Create(searchRef), Bindings.NodeFlags.None, Bindings.SetFlags.Default);
                    searchScope.AddRoot(rootKey);

                    Bindings.ValueChangedCallback finCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) =>
                    {
                        if (Volatile.Read(ref phaseDone) != 0) return;
                        long sentAt = Volatile.Read(ref querySentTicks);
                        if (sentAt == 0) return;
                        if (TvToBool(v))
                        {
                            long elapsedMs = (System.DateTime.UtcNow.Ticks - sentAt) / TimeSpan.TicksPerMillisecond;
                            int waitAfter = elapsedMs < 100 ? (int)(120 - elapsedMs) : 80;
                            var next = RunDelayed(waitAfter, readSearchResults);
                            var prev = Interlocked.Exchange(ref settleTimer, next);
                            if (prev != null) prev.Cancelled = true;
                            if (Volatile.Read(ref phaseDone) != 0) next.Cancelled = true;
                        }
                    });

                    var relFin = Il2CppSystem.MemoryExtensions.AsSpan("SearchIsFinished");
                    var finKey = _bindings.Bind(ref rootKey, ref relFin, _ownerToken, finCb);
                    searchScope.AddHandle(finKey, finCb);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleSearch bind SearchIsFinished warning: " + ex.Message);
                }

                try
                {
                    _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchReset, searchRef, TypedValue.Null);
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("EventFmxSearchReset warning: " + ex.Message);
                }

                RunDelayed(40, () =>
                {
                    if (Volatile.Read(ref phaseDone) != 0) return;
                    try
                    {
                        Volatile.Write(ref querySentTicks, System.DateTime.UtcNow.Ticks);
                        _interop.SendEvent((uint)InteropEventIDs.EventFmxSearchSetName, searchRef, TypedValue.Create(q));
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("EventFmxSearchSetName error: " + ex.Message);
                        if (Interlocked.Exchange(ref phaseDone, 1) == 0)
                        {
                            searchScope.Dispose(_bindings);
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)},\"count\":0,\"results\":[]}}");
                        }
                        return;
                    }

                    // Bounded timeout 2500ms
                    maxTimer = RunDelayed(2500, readSearchResults);
                    if (Volatile.Read(ref phaseDone) != 0) maxTimer.Cancelled = true;
                });
            });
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
                        uncommitted.Dispose(_bindings, _fieldMap);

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

                    BindObjProps(ownerRef, metaProps, 550, false, (metaVals, _) =>
                    {
                        if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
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

                            // [C-2] Keep session LOCAL until EmitEntityJson succeeds; DO NOT RegisterSession yet!
                            long sessionId = Interlocked.Increment(ref _entitySessionCounter);
                            string pid = SafePersistentId(ownerRef);
                            string canonicalId = uid > 0
                                ? $"{RefKeyHelper.CategoryKindString(cat)}:{MiniJson.Num(uid)}"
                                : (!string.IsNullOrEmpty(pid) ? $"pid:{pid}" : $"session:{MiniJson.Num(sessionId)}");

                            var scope = new BindingScope();
                            var session = new EntitySession(sessionId, canonicalId, scope);
                            onSessionCreated(session);

                            try
                            {
                                _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, editorRef, TypedValue.Create((uint)EditorMode.AllSections));
                            }
                            catch (Exception ex) { Plugin.WriteLog("RefreshIgeProperties warning: " + ex.Message); }

                            RunDelayed(250, () =>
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

                                    // [H-4] pin: false for structural Editor.*Sections reads!
                                    BindObjProps(editorRef, secProps, 600, false, (edVals, __) =>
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
                                            var workItems = new List<(string groupName, List<EditorFieldReference> topList)>();

                                            foreach (var sp in secProps)
                                            {
                                                var rawList = edVals.TryGetValue(sp, out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                                                if (rawList.Count > 0)
                                                    workItems.Add((sp, rawList));
                                            }

                                            if (workItems.Count == 0)
                                            {
                                                EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, isAborted, onSessionCommitted, onDone);
                                                return;
                                            }

                                            int workRem = workItems.Count;
                                            Action workDone = () =>
                                            {
                                                if (Interlocked.Decrement(ref workRem) == 0)
                                                {
                                                    if (isAborted()) { onDone("{\"error\":\"Entity load aborted\"}"); return; }
                                                    try
                                                    {
                                                        EmitEntityJson(ownerRef, cat, target, refKey, metaVals, session, loadSaveGen, multiGroup, allRecords, isAborted, onSessionCommitted, onDone);
                                                    }
                                                    catch (Exception ex)
                                                    {
                                                        Plugin.WriteLog("EmitEntityJson error: " + ex);
                                                        onDone($"{{\"error\":{MiniJson.Esc(ex.Message)}}}");
                                                    }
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
                                    }, null, SectionsSettleDebounceMs);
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
                    });
                });
            });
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
            Func<bool> isAborted,
            Action onDone)
        {
            if (sections == null || sections.Count == 0 || session.IsDisposed || isAborted())
            {
                onDone();
                return;
            }

            var sectionsToWalk = new List<(EditorFieldReference secRef, string spid)>(sections.Count);
            for (int i = 0; i < sections.Count; i++)
            {
                var secRef = sections[i];
                if (secRef == null) continue;
                string spid = SafePersistentId(secRef);
                if (!string.IsNullOrEmpty(spid) && ancestorSectionIds.Contains(spid))
                    continue;
                sectionsToWalk.Add((secRef, spid));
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
                try
                {
                    // [H-4] pin: false for structural section Name/Fields/Sections/SegmentedSections!
                    BindObjProps(secRef, new List<string> { "Name", "Fields", "Sections", "SegmentedSections" }, 450, false, (vals, _) =>
                    {
                        bool sectionDelegated = false;
                        try
                        {
                            if (session.IsDisposed || isAborted()) return;

                            string secName = TvToStr(vals.GetValueOrDefault("Name"));
                            string curPath = string.IsNullOrEmpty(pathPrefix) ? secName : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                            var fields = vals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                            var subSecs = vals.TryGetValue("Sections", out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                            var segSecs = vals.TryGetValue("SegmentedSections", out var sgtv) ? ExtractRefList(sgtv) : new List<EditorFieldReference>();

                            var children = new List<EditorFieldReference>(subSecs.Count + segSecs.Count);
                            children.AddRange(subSecs);
                            children.AddRange(segSecs);

                            int maxLeaves = Math.Min(fields.Count, MaxLeavesPerSection);
                            var leavesToBind = new List<(EditorFieldReference fRef, string pid)>(maxLeaves);
                            for (int j = 0; j < maxLeaves; j++)
                            {
                                var fRef = fields[j];
                                if (fRef == null) continue;
                                leavesToBind.Add((fRef, SafePersistentId(fRef)));
                            }

                            bool doLeaves = leavesToBind.Count > 0;
                            bool doChildren = children.Count > 0 && depth < maxDepth;
                            int branches = (doLeaves ? 1 : 0) + (doChildren ? 1 : 0);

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
                                    try
                                    {
                                        BindLeafField(fRef, editorRef, ownerRef, session, groupName, curPath, fPid, bag, isAborted, leafDone);
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog("WalkSectionsCollect leaf dispatch error: " + ex.Message);
                                        leafDone();
                                    }
                                }
                            }

                            if (doChildren)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkSectionsCollect(children, editorRef, ownerRef, session, groupName, curPath, depth + 1, maxDepth, childAncestors, bag, isAborted, branchDone);
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("WalkSectionsCollect child dispatch error: " + ex.Message);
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
                    });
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

        // [H-4 + C-1 + H-2] Minimal-pinning leaf binder with direct child-path DynamicReference binding under PropKey
        private void BindLeafField(
            EditorFieldReference fRef,
            EditorReference editorRef,
            InteropReference ownerRef,
            EntitySession session,
            string groupName,
            string curPath,
            string fPid,
            ConcurrentBag<FieldRecord> bag,
            Func<bool> isAborted,
            Action onDone)
        {
            if (fRef == null || session.IsDisposed || isAborted() || !EnsureSubsystems(out _))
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

            var sync = new object();
            var vals = new Dictionary<string, TypedValue>(3);
            var settled = new HashSet<string>(StringComparer.Ordinal);
            var delivered = new HashSet<string>(StringComparer.Ordinal);
            int phase1Finished = 0;
            int failedCount = 0;
            bool setupDone = false;
            DelayedTask maxTimer = null;
            DelayedTask settleTimer = null;
            Action doneCb = onDone;

            Bindings.Key nameKey = default, roKey = default, propKey = default;
            bool hasNameKey = false, hasRoKey = false, hasPropKey = false;
            Bindings.ValueChangedCallback nameCb = null, roCb = null, propCb = null;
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

                TypedValue nameTv, roTv, pv;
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

                    vals.TryGetValue("Name", out nameTv);
                    vals.TryGetValue("IsReadOnly", out roTv);
                    vals.TryGetValue("PropertyValue", out pv);
                    vals.Clear();
                    settled.Clear();
                    delivered.Clear();
                }

                // [H-4] ALWAYS unbind Name and IsReadOnly immediately!
                if (hasNameKey && nameCb != null)
                {
                    try { var k = nameKey; _bindings.Unbind(ref k, nameCb); } catch { }
                    hasNameKey = false;
                    nameCb = null;
                }
                if (hasRoKey && roCb != null)
                {
                    try { var k = roKey; _bindings.Unbind(ref k, roCb); } catch { }
                    hasRoKey = false;
                    roCb = null;
                }

                if (session.IsDisposed || isAborted())
                {
                    cleanupRootAndProp();
                    completeLeaf();
                    return;
                }

                string fName = TvToStr(nameTv);
                bool isRo = TvToBool(roTv);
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
                    IsReadOnly = isRo,
                    FieldRef = fRef,
                    EditorRef = editorRef,
                    OwnerRef = ownerRef,
                    OwnerSession = session,
                    OwnerScope = session.Scope,
                    PropKey = propKey,
                    HasPropKey = hasPropKey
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

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        if (session.Scope.AddRoot(rootKey) && session.Scope.AddHandle(propKey, propCb))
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

                    if (!session.IsDisposed && !isAborted())
                        bag.Add(rec);
                    completeLeaf();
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
                    rec.HasPropKey = false;
                    rec.HasRootKey = false;
                    if (!session.IsDisposed && !isAborted()) bag.Add(rec);
                    completeLeaf();
                    return;
                }

                int childPhaseDone = 0;
                var childSync = new object();
                TypedValue childPvVal = directPv;
                TypedValue childDvVal = directDv;
                bool childPvSettled = !hasPvKey || IsSettledValue(directPv);
                bool childDvSettled = !hasDvKey || IsSettledValue(directDv);
                bool childPvDelivered = !hasPvKey;
                bool childDvDelivered = !hasDvKey;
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

                    if (session.IsDisposed || isAborted())
                    {
                        unbindAll();
                        completeLeaf();
                        return;
                    }

                    ClassifyLeafTypedValue(rec, finalPv, true, finalDv);
                    rec.InnerValueKey = innerPvKey;
                    rec.HasInnerValueKey = hasInnerPvKey;
                    rec.InnerDisplayKey = innerDvKey;
                    rec.HasInnerDisplayKey = hasInnerDvKey;

                    bool shouldPin = !rec.IsReadOnly
                        && rec.Kind != "null"
                        && rec.Kind != "ref"
                        && rec.HasPropKey
                        && !session.IsDisposed
                        && !isAborted();

                    if (shouldPin)
                    {
                        bool registered = session.Scope.AddRoot(rootKey)
                            && session.Scope.AddHandle(propKey, propCb)
                            && (!hasInnerPvKey || session.Scope.AddHandle(innerPvKey, innerPvCb))
                            && (!hasInnerDvKey || session.Scope.AddHandle(innerDvKey, innerDvCb));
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

                    if (!session.IsDisposed && !isAborted())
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
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childPvDelivered = true;
                            if (v != null && !v.IsNull)
                            {
                                childPvVal = v;
                                childPvSettled = IsSettledValue(v);
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(EmptyCallbackSettleMs);
                    });

                    try
                    {
                        var relPv = Il2CppSystem.MemoryExtensions.AsSpan("PropertyValue");
                        innerPvKey = _bindings.Bind(ref propKey, ref relPv, _ownerToken, innerPvCb);
                        hasInnerPvKey = true;
                        var immPv = _bindings.Get(ref innerPvKey);
                        if (immPv != null && !immPv.IsNull)
                        {
                            lock (childSync)
                            {
                                childPvVal = immPv;
                                if (IsSettledValue(immPv)) childPvSettled = true;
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
                        bool readyStrict, readyDeliv;
                        lock (childSync)
                        {
                            if (Volatile.Read(ref childPhaseDone) != 0) return;
                            childDvDelivered = true;
                            if (v != null && !v.IsNull)
                            {
                                childDvVal = v;
                                childDvSettled = IsSettledValue(v);
                            }
                            readyStrict = childPvSettled && childDvSettled;
                            readyDeliv = (childPvSettled || childPvDelivered) && (childDvSettled || childDvDelivered);
                        }
                        if (readyStrict) scheduleChildSettle(SettleDebounceMs);
                        else if (readyDeliv) scheduleChildSettle(EmptyCallbackSettleMs);
                    });

                    try
                    {
                        var relDv = Il2CppSystem.MemoryExtensions.AsSpan("DisplayValue");
                        innerDvKey = _bindings.Bind(ref propKey, ref relDv, _ownerToken, innerDvCb);
                        hasInnerDvKey = true;
                        var immDv = _bindings.Get(ref innerDvKey);
                        if (immDv != null && !immDv.IsNull)
                        {
                            lock (childSync)
                            {
                                childDvVal = immDv;
                                if (IsSettledValue(immDv)) childDvSettled = true;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"BindLeafField child DisplayValue error: {ex.Message}");
                        lock (childSync) { childDvDelivered = true; childDvSettled = true; }
                    }
                }

                bool childReadyNow;
                lock (childSync) { childReadyNow = childPvSettled && childDvSettled; }
                if (childReadyNow || (!hasInnerPvKey && !hasInnerDvKey))
                {
                    scheduleChildSettle(hasInnerPvKey || hasInnerDvKey ? SettleDebounceMs : 0);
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
                bool allStrict = false;
                bool allDeliv = false;
                lock (sync)
                {
                    if (Volatile.Read(ref phase1Finished) != 0) return;
                    delivered.Add(p);
                    if (v != null && !v.IsNull)
                    {
                        vals[p] = v;
                        if (IsSettledValue(v)) settled.Add(p);
                        else settled.Remove(p);
                    }
                    if (setupDone)
                    {
                        allStrict = settled.Count + failedCount >= 3;
                        if (!allStrict)
                        {
                            int rc = settled.Count;
                            foreach (var dp in delivered)
                            {
                                if (!settled.Contains(dp)) rc++;
                            }
                            allDeliv = rc + failedCount >= 3;
                        }
                    }
                }
                if (allStrict) schedulePhase1Settle(SettleDebounceMs);
                else if (allDeliv) schedulePhase1Settle(EmptyCallbackSettleMs);
            };

            nameCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("Name", v));
            roCb = (Bindings.ValueChangedCallback)new Action<Bindings.Key, TypedValue>((k, v) => onPhase1Prop("IsReadOnly", v));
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
                if (imm != null && !imm.IsNull) { lock (sync) { vals["PropertyValue"] = imm; if (IsSettledValue(imm)) settled.Add("PropertyValue"); } }
            }
            catch { lock (sync) { failedCount++; } }

            bool readyStrictNow;
            bool readyDelivNow = false;
            bool allFailedNow;
            lock (sync)
            {
                setupDone = true;
                allFailedNow = failedCount >= 3;
                readyStrictNow = settled.Count + failedCount >= 3;
                if (!readyStrictNow && !allFailedNow)
                {
                    int rc = settled.Count;
                    foreach (var dp in delivered)
                    {
                        if (!settled.Contains(dp)) rc++;
                    }
                    readyDelivNow = rc + failedCount >= 3;
                }
            }

            if (allFailedNow)
            {
                finishPhase1();
                return;
            }
            if (readyStrictNow) schedulePhase1Settle(SettleDebounceMs);
            else if (readyDelivNow) schedulePhase1Settle(EmptyCallbackSettleMs);

            maxTimer = RunDelayed(450, finishPhase1);
            if (Volatile.Read(ref phase1Finished) != 0) maxTimer.Cancelled = true;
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
                var r = deduped[i];
                if (i > 0) sb.Append(",");
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(r.Id)},");
                sb.Append($"\"group\":{MiniJson.Esc(r.SectionGroup)},");
                sb.Append($"\"path\":{MiniJson.Esc(r.PathLabel)},");
                sb.Append($"\"name\":{MiniJson.Esc(r.Name)},");
                sb.Append($"\"kind\":{MiniJson.Esc(r.Kind)},");
                sb.Append($"\"value\":{MiniJson.Esc(r.Value)},");
                sb.Append($"\"displayValue\":{MiniJson.Esc(r.DisplayValue)},");
                sb.Append($"\"isReadOnly\":{(r.IsReadOnly ? "true" : "false")}");
                sb.Append("}");
            }
            sb.Append("]}");
            string payloadJson = sb.ToString();

            // [C-2] Final atomic commit! Only register session & populate _fieldMap AFTER JSON is fully built!
            if (session.IsDisposed || isAborted() || Volatile.Read(ref _saveGeneration) != loadSaveGen)
            {
                onDone("{\"error\":\"Entity session expired during load\"}");
                return;
            }

            RegisterSession(session);
            onSessionCommitted(session);
            for (int i = 0; i < deduped.Count; i++)
                session.TryAddField(deduped[i].Id, deduped[i], _fieldMap, MaxFieldMapSize);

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

            if (!ApplySingleFieldWrite(rec, val, out var err, out var errCode))
            {
                if (!string.IsNullOrEmpty(errCode))
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":{MiniJson.Esc(errCode)},\"error\":{MiniJson.Esc(err)}}}");
                else
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            WaitForWriteSettle(new List<FieldRecord> { rec }, () =>
            {
                try
                {
                    ReadBackFieldSync(rec, val, out string currentVal, out string currentDisplay);
                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(currentVal)},\"displayValue\":{MiniJson.Esc(currentDisplay)}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"value\":{MiniJson.Esc(val)},\"displayValue\":{MiniJson.Esc(val)},\"warning\":{MiniJson.Esc(ex.Message)}}}");
                }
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

            var applied = new List<(string id, string rawVal, FieldRecord rec, bool ok, string err, string code)>(edits.Count);
            var writtenRecs = new List<FieldRecord>(edits.Count);

            // [H-2] Wrap multi-field writes in _bindings.BeginBatchSet() / EndBatchSet()
            bool batchStarted = false;
            try
            {
                _bindings.BeginBatchSet();
                batchStarted = true;

                foreach (var e in edits)
                {
                    string id = e.GetValueOrDefault("id") ?? e.GetValueOrDefault("fieldId");
                    if (string.IsNullOrEmpty(id))
                    {
                        applied.Add(("", "", null, false, "Missing 'id'", null));
                        continue;
                    }
                    if (!e.TryGetValue("value", out string val) || val == null)
                    {
                        applied.Add((id, "", null, false, "Missing 'value'", null));
                        continue;
                    }
                    if (!_fieldMap.TryGetValue(id, out var rec))
                    {
                        if (IsEvictedFieldId(id))
                            applied.Add((id, val, null, false, "Entity session expired; reload the entity", "session_evicted"));
                        else
                            applied.Add((id, val, null, false, "Unknown field", null));
                        continue;
                    }

                    bool ok = ApplySingleFieldWrite(rec, val, out var err, out var code);
                    applied.Add((id, val, rec, ok, err, code));
                    if (ok) writtenRecs.Add(rec);
                }
            }
            finally
            {
                if (batchStarted)
                {
                    try { _bindings.EndBatchSet(); }
                    catch (Exception ex) { Plugin.WriteLog("EndBatchSet warning: " + ex.Message); }
                }
            }

            int okCount = applied.Count(a => a.ok);
            var curVals = new string[applied.Count];
            var curDisps = new string[applied.Count];

            Action emitBatch = () =>
            {
                var sb = new StringBuilder();
                sb.Append($"{{\"ok\":{(okCount > 0 ? "true" : "false")},\"applied\":{MiniJson.Num(okCount)},\"total\":{MiniJson.Num(applied.Count)},\"results\":[");
                for (int i = 0; i < applied.Count; i++)
                {
                    var a = applied[i];
                    if (i > 0) sb.Append(",");
                    sb.Append($"{{\"id\":{MiniJson.Esc(a.id)},\"ok\":{(a.ok ? "true" : "false")},\"value\":{MiniJson.Esc(curVals[i] ?? "")},\"displayValue\":{MiniJson.Esc(curDisps[i] ?? "")},\"error\":{MiniJson.Esc(a.err)}");
                    if (!string.IsNullOrEmpty(a.code))
                        sb.Append($",\"code\":{MiniJson.Esc(a.code)}");
                    sb.Append("}");
                }
                sb.Append("]}");
                onDone(sb.ToString());
            };

            if (okCount == 0)
            {
                emitBatch();
                return;
            }

            WaitForWriteSettle(writtenRecs, () =>
            {
                for (int i = 0; i < applied.Count; i++)
                {
                    var a = applied[i];
                    if (!a.ok || a.rec == null) continue;
                    try
                    {
                        ReadBackFieldSync(a.rec, a.rawVal, out curVals[i], out curDisps[i]);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleBatchFields readback[{i}] error: {ex.Message}");
                        curVals[i] = a.rawVal;
                        curDisps[i] = a.rawVal;
                    }
                }
                emitBatch();
            });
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

            if ((rec.OwnerSession != null && rec.OwnerSession.IsDisposed) || (rec.OwnerScope != null && rec.OwnerScope.IsDisposed))
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"code\":\"session_evicted\",\"error\":\"Entity session expired; reload the entity\"}}");
                return;
            }

            if (rec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                return;
            }

            TouchSession(rec.OwnerSession);

            var metaProps = new List<string> { "Options", "MinValue", "MaxValue", "Hint", "IsOptional", "IsOptionalFieldTicked" };
            BindObjProps(rec.FieldRef, metaProps, 450, false, (vals, _) =>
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
                        onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[]}}");
                        return;
                    }

                    int optCount = Math.Min(optList.Count, MaxFieldMetaOptions);
                    var optJsons = new string[optCount];
                    var asyncPending = new List<(int slot, Il2CppSystem.Object obj)>();
                    uint pvId = GetCachedPropertyId("PropertyValue");
                    uint dvId = GetCachedPropertyId("DisplayValue");

                    for (int i = 0; i < optCount; i++)
                    {
                        var itemTv = optList[i];
                        if (itemTv == null || itemTv.IsNull) continue;

                        // Fast synchronous path for DynamicReference / DisplayValuePair
                        DynamicReference dynOpt = null;
                        try { dynOpt = itemTv.Get()?.TryCast<DynamicReference>(); } catch { }
                        if (dynOpt != null && pvId != 0)
                        {
                            dynOpt.TryGetValue(pvId, out var opv);
                            TypedValue odv = null;
                            if (dvId != 0) dynOpt.TryGetValue(dvId, out odv);
                            string vStr = TvToStr(opv);
                            string lStr = TvToStr(odv);
                            if (string.IsNullOrEmpty(lStr)) lStr = vStr;
                            optJsons[i] = $"{{\"value\":{MiniJson.Esc(vStr)},\"label\":{MiniJson.Esc(lStr)}}}";
                            continue;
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
                            optJsons[i] = $"{{\"value\":{MiniJson.Esc(s)},\"label\":{MiniJson.Esc(s)}}}";
                            continue;
                        }

                        var rawObj = itemTv.Get();
                        if (rawObj != null)
                            asyncPending.Add((i, rawObj));
                    }

                    Action emitMeta = () =>
                    {
                        var valid = optJsons.Where(x => x != null).ToList();
                        onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"hint\":{MiniJson.Esc(hint)},\"minValue\":{MiniJson.Esc(minVal)},\"maxValue\":{MiniJson.Esc(maxVal)},\"isOptional\":{(isOptional ? "true" : "false")},\"isOptionalFieldTicked\":{(isTicked ? "true" : "false")},\"options\":[{string.Join(",", valid)}]}}");
                    };

                    if (asyncPending.Count == 0)
                    {
                        emitMeta();
                        return;
                    }

                    int rem = asyncPending.Count;
                    var pairProps = new List<string> { "PropertyValue", "DisplayValue" };
                    for (int i = 0; i < asyncPending.Count; i++)
                    {
                        var entry = asyncPending[i];
                        BindObjProps(entry.obj, pairProps, 300, false, (ov, __) =>
                        {
                            try
                            {
                                string vStr = TvToStr(ov.GetValueOrDefault("PropertyValue"));
                                string lStr = TvToStr(ov.GetValueOrDefault("DisplayValue"));
                                if (string.IsNullOrEmpty(lStr)) lStr = vStr;
                                if (!string.IsNullOrEmpty(vStr) || !string.IsNullOrEmpty(lStr))
                                    optJsons[entry.slot] = $"{{\"value\":{MiniJson.Esc(vStr)},\"label\":{MiniJson.Esc(lStr)}}}";
                            }
                            finally
                            {
                                if (Interlocked.Decrement(ref rem) == 0) emitMeta();
                            }
                        });
                    }
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HandleFieldMeta error: " + ex);
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            });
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

            if (rec.FieldRef == null)
            {
                onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Field reference unavailable\"}}");
                return;
            }

            TouchSession(rec.OwnerSession);

            var tmpScope = new BindingScope();
            BindObjProps(rec.FieldRef, new List<string> { "IsOptionalFieldTicked" }, 350, true, (_, keys) =>
            {
                try
                {
                    if (!keys.TryGetValue("IsOptionalFieldTicked", out var k))
                    {
                        tmpScope.Dispose(_bindings);
                        onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":\"Failed to bind IsOptionalFieldTicked\"}}");
                        return;
                    }

                    var setKey = k;
                    _bindings.Set(ref setKey, TypedValue.Create(ticked), Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue);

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
                        onDone($"{{\"ok\":true,\"id\":{MiniJson.Esc(id)},\"ticked\":{(readBack ? "true" : "false")}}}");
                    });
                }
                catch (Exception ex)
                {
                    tmpScope.Dispose(_bindings);
                    onDone($"{{\"ok\":false,\"id\":{MiniJson.Esc(id)},\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            }, tmpScope);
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

        // ==================== /api/action (1-Click FMRTE Actions!) ====================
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

            bool isTeamContainerDefault = string.IsNullOrWhiteSpace(refKey)
                && actionId.ToString().StartsWith("TeamContainer", StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrEmpty(target) || target.Equals("team", StringComparison.OrdinalIgnoreCase));

            if (isTeamContainerDefault)
                target = "club";

            TypedValue payload = TypedValue.Null;
            if (dict.TryGetValue("value", out string valRaw))
                payload = BuildTypedValueFromPayload(valRaw, payloadType);

            Action<InteropReference> dispatch = targetRef =>
            {
                try
                {
                    _interop.SendEvent((uint)actionId, targetRef, payload);
                    Plugin.WriteLog($"Action executed: {actionName} ({MiniJson.Num((uint)actionId)}) on {SafePersistentId(targetRef)}");
                    onDone($"{{\"ok\":true,\"action\":{MiniJson.Esc(actionName)},\"actionId\":{MiniJson.Num((uint)actionId)}}}");
                }
                catch (Exception ex)
                {
                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                }
            };

            ResolveEntity(target, refKey, (targetRef, rErr) =>
            {
                if (targetRef != null)
                {
                    dispatch(targetRef);
                    return;
                }

                // Fallback for TeamContainer* actions when club is null (e.g. managing a national team)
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

        // ==================== /api/move (Transfer / Loan Person to Any Club) ====================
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

            if (string.IsNullOrEmpty(personRefKey))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'personRefKey'\"}");
                return;
            }
            if (string.IsNullOrEmpty(clubRefKey))
            {
                onDone("{\"ok\":false,\"error\":\"Missing 'clubRefKey'\"}");
                return;
            }
            if (mode != "permanent" && mode != "loan")
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc("Invalid 'mode' (expected 'permanent' or 'loan'): " + mode)}}}");
                return;
            }

            dict.TryGetValue("fee", out string feeStr);
            if (!MoveValidationHelper.TryParseOptionalFee(feeStr, out long? fee, out string feeErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(feeErr)}}}");
                return;
            }

            dict.TryGetValue("squadNumber", out string sqStr);
            if (!MoveValidationHelper.TryParseOptionalSquadNumber(sqStr, out int? squadNumber, out string sqErr))
            {
                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(sqErr)}}}");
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

                ResolveEntity("", personRefKey, (personRef, pErr) =>
                {
                    if (personRef == null)
                    {
                        onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(pErr ?? "Could not resolve personRefKey")}}}");
                        return;
                    }

                    string clubTarget = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? "club" : "";
                    string clubKeyArg = clubRefKey.Equals("club", StringComparison.OrdinalIgnoreCase) ? null : clubRefKey;

                    ResolveEntity(clubTarget, clubKeyArg, (clubRef, cErr) =>
                    {
                        if (clubRef == null)
                        {
                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(cErr ?? "Could not resolve clubRefKey")}}}");
                            return;
                        }

                        Action<InteropReference> executeWithDestTeam = destTeamRef =>
                        {
                            if (destTeamRef == null)
                            {
                                onDone("{\"ok\":false,\"error\":\"Could not resolve destination club MainTeam\"}");
                                return;
                            }

                            var moveEventId = mode == "loan"
                                ? InteropEventIDs.EventFmxMoveToTeamOnLoan
                                : InteropEventIDs.EventFmxMoveToTeam;

                            var moveScope = new BindingScope();

                            Action<InteropReference> dispatchMoveEvent = moveRef =>
                            {
                                try
                                {
                                    // [CRITICAL-2] Dispatch EventFmxMoveToTeam / EventFmxMoveToTeamOnLoan on moveRef with TypedValue.Null!
                                    _interop.SendEvent((uint)moveEventId, moveRef, TypedValue.Null);
                                    Plugin.WriteLog($"Move dispatched ({mode}, {moveEventId}): {personRefKey} -> {clubRefKey}");
                                }
                                catch (Exception ex)
                                {
                                    moveScope.Dispose(_bindings);
                                    onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                    return;
                                }

                                RunDelayed(180, () =>
                                {
                                    moveScope.Dispose(_bindings);
                                    onDone($"{{\"ok\":true,\"personRefKey\":{MiniJson.Esc(personRefKey)},\"clubRefKey\":{MiniJson.Esc(clubRefKey)},\"mode\":{MiniJson.Esc(mode)}}}");
                                });
                            };

                            Action<InteropReference> runMoveSession = moveRef =>
                            {
                                if (moveRef == null)
                                {
                                    moveScope.Dispose(_bindings);
                                    onDone("{\"ok\":false,\"error\":\"IGEMovePerson session not available for this person\"}");
                                    return;
                                }

                                bool setSq = squadNumber.HasValue && MoveValidationHelper.IsValidSquadNumber(squadNumber.Value);
                                bool setFee = fee.HasValue && fee.Value >= 0;

                                if (!setSq && !setFee)
                                {
                                    dispatchMoveEvent(moveRef);
                                    return;
                                }

                                var moveProps = new List<string>(3);
                                if (setSq)
                                {
                                    moveProps.Add("SquadNumberEnabled");
                                    moveProps.Add("SquadNumber");
                                }
                                if (setFee)
                                {
                                    moveProps.Add("TransferFee");
                                }

                                InteropReference moveClubCtx = IsTeamReference(clubRef) ? _cachedClubRef : clubRef;
                                BindObjPropsWithContextCore(
                                    moveRef,
                                    moveProps,
                                    400,
                                    true,
                                    mgrRef,
                                    destTeamRef,
                                    moveClubCtx,
                                    null,
                                    moveScope,
                                    SettleDebounceMs,
                                    (mVals, mKeys, _) =>
                                    {
                                        try
                                        {
                                            var writeFlags = Bindings.SetFlags.UpdateHandler | Bindings.SetFlags.ForceUpdateValue;
                                            uint pvId = GetCachedPropertyId("PropertyValue");

                                            if (setSq)
                                            {
                                                if (mKeys.TryGetValue("SquadNumberEnabled", out var sqEnKey))
                                                {
                                                    var ek = sqEnKey;
                                                    DynamicReference enDyn = null;
                                                    try { enDyn = mVals.GetValueOrDefault("SquadNumberEnabled")?.Get()?.TryCast<DynamicReference>(); } catch { }
                                                    if (enDyn != null && pvId != 0)
                                                    {
                                                        var updEn = new DynamicReference(enDyn);
                                                        updEn[pvId] = TypedValue.Create(true);
                                                        _bindings.Set(ref ek, TypedValue.Create(updEn), writeFlags);
                                                    }
                                                    else
                                                    {
                                                        _bindings.Set(ref ek, TypedValue.Create(true), writeFlags);
                                                    }
                                                }
                                                if (mKeys.TryGetValue("SquadNumber", out var sqKey))
                                                {
                                                    var sk = sqKey;
                                                    DynamicReference sqDyn = null;
                                                    try { sqDyn = mVals.GetValueOrDefault("SquadNumber")?.Get()?.TryCast<DynamicReference>(); } catch { }
                                                    if (sqDyn != null && pvId != 0)
                                                    {
                                                        var updSq = new DynamicReference(sqDyn);
                                                        updSq[pvId] = TypedValue.Create((int)squadNumber.Value);
                                                        _bindings.Set(ref sk, TypedValue.Create(updSq), writeFlags);
                                                    }
                                                    else
                                                    {
                                                        _bindings.Set(ref sk, TypedValue.Create((int)squadNumber.Value), writeFlags);
                                                    }
                                                }
                                            }

                                            if (setFee && mKeys.TryGetValue("TransferFee", out var feeKey))
                                            {
                                                var fk = feeKey;
                                                var curFeeTv = mVals.GetValueOrDefault("TransferFee");
                                                DynamicReference feeDyn = null;
                                                try { feeDyn = curFeeTv?.Get()?.TryCast<DynamicReference>(); } catch { }
                                                if (feeDyn != null && pvId != 0)
                                                {
                                                    feeDyn.TryGetValue(pvId, out var existingInnerPv);
                                                    var updFee = new DynamicReference(feeDyn);
                                                    updFee[pvId] = CreateFeeTypedValue(fee.Value, existingInnerPv);
                                                    _bindings.Set(ref fk, TypedValue.Create(updFee), writeFlags);
                                                }
                                                else
                                                {
                                                    _bindings.Set(ref fk, CreateFeeTypedValue(fee.Value, curFeeTv), writeFlags);
                                                }
                                            }

                                            RunDelayed(120, () => dispatchMoveEvent(moveRef));
                                        }
                                        catch (Exception ex)
                                        {
                                            moveScope.Dispose(_bindings);
                                            onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                                        }
                                    });
                            };

                            // [CRITICAL-2] Mount container fm27s_move_N with sibling contexts [team, human] + person,
                            // then bind fm27s_move_N.person.IGEMovePerson and wait for non-null moveRef!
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
                                onDone($"{{\"ok\":false,\"error\":{MiniJson.Esc(ex.Message)}}}");
                            }
                        };

                        if (IsTeamReference(clubRef))
                        {
                            executeWithDestTeam(clubRef);
                        }
                        else
                        {
                            BindObjProps(clubRef, new List<string> { "MainTeam", "Teams" }, 450, false, (cVals, _) =>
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

        private static void WriteJsonResponse(HttpListenerResponse resp, string json)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(json ?? "{}");
            resp.StatusCode = 200;
            resp.ContentType = "application/json; charset=utf-8";
            resp.ContentLength64 = bytes.Length;
            resp.OutputStream.Write(bytes, 0, bytes.Length);
        }

        private void HandleHttp(HttpListenerContext ctx)
        {
            try
            {
                // [M-1] Restrict CORS strictly to http://localhost:* / http://127.0.0.1:* (reflect Origin; no wildcard *)
                string origin = ctx.Request.Headers["Origin"];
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

                if (!TryReadRequestBodyCapped(ctx.Request, MaxRequestBodyBytes, out string body, out string bodyErr))
                {
                    WriteJsonResponse(ctx.Response, $"{{\"ok\":false,\"error\":{MiniJson.Esc(bodyErr)}}}");
                    return;
                }

                var tcs = new TaskCompletionSource<string>();
                int callerCancelled = 0;
                Func<bool> isCancelled = () => Volatile.Read(ref callerCancelled) != 0;

                _mainQueue.Enqueue(() =>
                {
                    if (isCancelled())
                    {
                        tcs.TrySetResult("{\"ok\":false,\"error\":\"Request timed out\"}");
                        return;
                    }
                    try
                    {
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
                                var filter = new ScoutFilterCriteria
                                {
                                    Query = (qs["query"] ?? "").Trim(),
                                    MinCa = ScoutFilterHelper.ParseOptionalLong(qs["minCa"]),
                                    MaxCa = ScoutFilterHelper.ParseOptionalLong(qs["maxCa"]),
                                    MinPa = ScoutFilterHelper.ParseOptionalLong(qs["minPa"]),
                                    MaxPa = ScoutFilterHelper.ParseOptionalLong(qs["maxPa"]),
                                    MinAge = ScoutFilterHelper.ParseOptionalLong(qs["minAge"]),
                                    MaxAge = ScoutFilterHelper.ParseOptionalLong(qs["maxAge"]),
                                    FreeAgentOnly = ScoutFilterHelper.ParseBoolFlag(qs["freeAgent"]),
                                    Role = (qs["role"] ?? "").Trim(),
                                    Position = (qs["position"] ?? "").Trim()
                                };
                                HandleScan(qs["type"] ?? "person", start, cnt, filter, res => tcs.TrySetResult(res));
                                break;
                            case "/api/search":
                                int lim = int.TryParse(qs["limit"], NumberStyles.Integer, CultureInfo.InvariantCulture, out int l) ? l : 60;
                                HandleSearch(qs["q"] ?? qs["query"] ?? "", lim, isCancelled, res => tcs.TrySetResult(res));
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
