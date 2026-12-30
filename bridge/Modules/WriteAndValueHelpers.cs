using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace FM27StudioBridge
{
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

            // Guard against any CLR proxy ToString() namespace dump (no whitespace, starts with engine/collection namespace)
            if (t.StartsWith("System.Collections.Generic.List", StringComparison.Ordinal)
                || t.StartsWith("System.Collections.", StringComparison.Ordinal)
                || t.StartsWith("Il2CppSystem.Collections.", StringComparison.Ordinal))
            {
                return true;
            }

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
            // WebKit on macOS and Linux uses Tauri's custom scheme.
            if (string.Equals(origin, "tauri://localhost", StringComparison.OrdinalIgnoreCase)) return true;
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

    internal static class SearchBucketQuotaHelper
    {
        // Preferred shares for [PersonList, Clubs, Competitions, Nations, NationalTeamContainers]
        private static readonly int[] DefaultWeightPermille = new[] { 500, 250, 100, 80, 70 };

        public static int[] AllocateCounts(int[] available, int limit)
        {
            if (available == null || available.Length == 0)
                return Array.Empty<int>();

            int n = available.Length;
            var taken = new int[n];
            if (limit <= 0) return taken;

            int remaining = limit;

            // Pass 1: allocate balanced reserved quotas so no single bucket (e.g. 60 fuzzy Clubs on "Yamal")
            // can starve PersonList or other categories to 0.
            for (int i = 0; i < n && remaining > 0; i++)
            {
                int avail = available[i] > 0 ? available[i] : 0;
                if (avail == 0) continue;

                int weight = i < DefaultWeightPermille.Length ? DefaultWeightPermille[i] : 50;
                int quota = (int)((long)limit * weight / 1000L);
                if (quota < 1) quota = 1;

                int take = Math.Min(avail, Math.Min(quota, remaining));
                taken[i] = take;
                remaining -= take;
            }

            // Pass 2: fill any unused capacity from buckets that still have remaining items (in priority order).
            for (int i = 0; i < n && remaining > 0; i++)
            {
                int avail = available[i] > 0 ? available[i] : 0;
                int extraAvail = avail - taken[i];
                if (extraAvail <= 0) continue;

                int take = Math.Min(extraAvail, remaining);
                taken[i] += take;
                remaining -= take;
            }

            return taken;
        }
    }

    internal static class GenderFlagHelper
    {
        public static bool IsFemaleValue(
            bool? isPersonFemale,
            bool? isWomenFootballRelated,
            bool? genderBool,
            long? genderNum,
            string genderStr,
            bool isPersonCategory)
        {
            if (isPersonCategory && isPersonFemale.HasValue)
                return isPersonFemale.Value;
            if (!isPersonCategory && isWomenFootballRelated.HasValue)
                return isWomenFootballRelated.Value;
            if (isPersonFemale == true)
                return true;
            if (isWomenFootballRelated == true)
                return true;
            if (genderBool.HasValue)
                return genderBool.Value;
            // NOTE: In FM27, numeric Gender enum uses 0=Unspecified, 1=Male, 2=Female (never treat 1 as Female!).
            if (genderNum.HasValue)
                return genderNum.Value == 2L;
            if (!string.IsNullOrWhiteSpace(genderStr))
            {
                string g = genderStr.Trim().ToLowerInvariant();
                if (g == "female" || g == "women" || g == "woman" || g == "womens" || g == "f" || g == "nu" || g == "nữ" || g == "true")
                    return true;
            }
            return false;
        }

        public static bool MatchesGenderFilter(bool isFemale, string genderFilter)
        {
            if (string.IsNullOrWhiteSpace(genderFilter)) return true;
            string g = genderFilter.Trim().ToLowerInvariant();
            if (g == "all") return true;
            if (g == "female" || g == "f" || g == "women" || g == "woman" || g == "womens" || g == "nu" || g == "nữ")
                return isFemale;
            if (g == "male" || g == "m" || g == "men" || g == "man" || g == "mens" || g == "nam")
                return !isFemale;
            return true;
        }

        public static bool MatchesSimilarGender(bool candIsFemale, bool srcIsFemale, string genderFilter)
        {
            if (string.IsNullOrWhiteSpace(genderFilter))
                return candIsFemale == srcIsFemale;
            string g = genderFilter.Trim().ToLowerInvariant();
            if (g == "same") return candIsFemale == srcIsFemale;
            return MatchesGenderFilter(candIsFemale, g);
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
}
