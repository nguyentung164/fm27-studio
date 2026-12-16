using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace FM27StudioBridge
{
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

        private static bool LooksLikeControlMetadata(string raw, int start, int end)
        {
            int len = end - start;
            if (len <= 0) return true;
            if (len > 2048) return false;

            for (int k = start; k < end; k++)
            {
                if (raw[k] >= 0x80) return false;
            }

            char first = raw[start];
            if (first == '<')
            {
                if (raw[end - 1] == '>') return true;
                for (int k = start; k < end; k++)
                    if (char.IsWhiteSpace(raw[k])) return false;
                return len >= 2;
            }
            if (first == '{')
            {
                if (raw[end - 1] == '}') return true;
                for (int k = start; k < end; k++)
                    if (char.IsWhiteSpace(raw[k])) return false;
                return len >= 2;
            }
            if (first == '[')
            {
                if (raw[end - 1] == ']') return true;
                for (int k = start; k < end; k++)
                    if (char.IsWhiteSpace(raw[k])) return false;
                return len >= 2;
            }
            if (first == '#' || first == '/' || first == '%' || first == '@')
            {
                if (len < 2) return false;
                for (int k = start; k < end; k++)
                    if (char.IsWhiteSpace(raw[k])) return false;
                return true;
            }

            bool firstIsAlphaNum = (first >= 'a' && first <= 'z')
                || (first >= 'A' && first <= 'Z')
                || (first >= '0' && first <= '9');
            if (!firstIsAlphaNum)
                return false;

            for (int k = start; k < end; k++)
            {
                char ch = raw[k];
                if (char.IsWhiteSpace(ch)) return false;
                bool ok = (ch >= 'a' && ch <= 'z')
                    || (ch >= 'A' && ch <= 'Z')
                    || (ch >= '0' && ch <= '9')
                    || ch == '+' || ch == '/'
                    || ch == '_' || ch == '-' || ch == '.' || ch == ';'
                    || ch == ':' || ch == '=' || ch == '#' || ch == '<' || ch == '>';
                if (!ok) return false;
            }
            return true;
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
                    int next01 = raw.IndexOf('\x01', i + 1);
                    if (end > i && (next01 < 0 || next01 > end) && LooksLikeControlMetadata(raw, i + 1, end))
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
}
