using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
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
    internal enum FinanceTableKind
    {
        Unknown = 0,
        Sponsor = 1,
        Clause = 2,
        Debt = 3
    }

    internal sealed class FinanceSponsorItemData
    {
        public string Name = "";
        public string Category = "";
        public long AnnualAmount;
        public string EndDate = "";
    }

    internal sealed class FinanceClauseItemData
    {
        public string Id = "";
        public string PlayerName = "";
        public string PlayerRefKey = "";
        public string OtherClub = "";
        public string ClauseType = "";
        public double Percentage;
        public long Amount;
        public long BuyoutValue;
        public string Direction = "incoming";
        public bool HasExplicitDirection;
        public string ExpiryDate = "";
        public string Notes = "";
    }

    internal sealed class FinanceDebtItemData
    {
        public string Type = "";
        public string Source = "";
        public long RemainingAmount;
        public long MonthlyPayment;
        public double InterestRate;
        public string EndDate = "";
        public string Notes = "";
    }

    internal static class FinanceEditorTableHelper
    {
        public const int MaxFinanceSponsors = 32;
        public const int MaxFinanceClauses = 96;
        public const int MaxFinanceDebts = 32;

        private static readonly string[] ExcludedNonFinanceTableTokens = new[]
        {
            "affiliated", "affiliates", "affiliate",
            "rival", "rivals", "rivalries",
            "favoured personnel", "favored personnel",
            "club legends", "legends", "icons",
            "honours", "honors", "trophies",
            "club records", "records",
            "tactical", "tactics",
            "injuries", "injury", "bans", "suspensions",
            "spoken languages", "languages",
            "second nationalities", "nationalities",
            "playing history", "career history", "history",
            "relations", "relationships",
            "stadium details", "facilities",
            "staff", "coaches", "scouts",
            "notes"
        };

        private static readonly string[] PlayerLoanTableTokens = new[]
        {
            "players out on loan", "loaned players", "loan players",
            "player loans", "player loan", "on loan", "loan list",
            "cau thu cho muon", "cho muon"
        };

        private static readonly string[] SponsorNameTokens = new[]
        {
            "sponsor", "sponsorship", "sponsorships",
            "commercial deal", "commercial deals", "kit deal",
            "stadium naming", "naming rights",
            "other income", "thu nhap khac",
            "nha tai tro", "tai tro", "hop dong tai tro"
        };

        private static readonly string[] ClauseNameTokens = new[]
        {
            "transfer clause", "transfer clauses", "clauses", "clause",
            "sell on", "sell-on", "sellon",
            "contingent", "buy-back", "buyback", "buy back",
            "future fee", "future fees", "add-on", "add on",
            "installment", "instalment", "installments", "instalments",
            "dieu khoan", "ban lai", "mua lai", "phi phu", "phi co dieu kien", "tra sau"
        };

        private static readonly string[] DebtNameTokens = new[]
        {
            "debt", "debts",
            "bank loan", "bank loans", "club loan", "club loans",
            "director loan", "director loans", "owner loan", "owner loans",
            "stadium loan", "state loan", "gift loan", "transfer debt",
            "cva", "mortgage", "borrowing", "liabilities", "liability",
            "repayment", "repayments", "lender",
            "khoan no", "khoan vay", "tien no", "du no",
            "no ngan hang", "no chuyen nhuong", "tra no"
        };

        private static readonly string[] FinanceCandidateContextTokens = new[]
        {
            "finance", "finances", "financial",
            "income", "revenue", "commercial", "budget",
            "transfer", "transfers", "deal", "deals",
            "loan", "loans", "fee", "fees",
            "tai chinh", "thu nhap", "thuong mai", "ngan sach",
            "chuyen nhuong", "vay", "phi", "hop dong"
        };

        private static readonly string[] DefinitelyNonFinanceSectionTokens = new[]
        {
            "kit", "kits", "shirt", "shirts",
            "affiliated", "affiliates", "rivals", "rivalries",
            "favoured personnel", "favored personnel",
            "legends", "icons", "honours", "honors", "trophies",
            "records", "tactical", "tactics", "history",
            "relations", "relationships", "injuries", "bans",
            "languages", "nationalities"
        };

        internal static string FoldVietnamese(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string clean = DynamicValueHelper.SanitizeText(raw);
            if (string.IsNullOrEmpty(clean)) return "";
            string norm = clean.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder(norm.Length);
            for (int i = 0; i < norm.Length; i++)
            {
                char c = norm[i];
                var cat = CharUnicodeInfo.GetUnicodeCategory(c);
                if (cat == UnicodeCategory.NonSpacingMark) continue;
                if (c == '\u0111' || c == '\u0110') sb.Append('d');
                else sb.Append(char.ToLowerInvariant(c));
            }
            return sb.ToString();
        }

        private static bool ContainsAnyPhrase(string haystack, string[] phrases)
        {
            if (string.IsNullOrEmpty(haystack) || phrases == null) return false;
            for (int i = 0; i < phrases.Length; i++)
            {
                if (haystack.IndexOf(phrases[i], StringComparison.Ordinal) >= 0)
                    return true;
            }
            return false;
        }

        private static bool ContainsWholeWord(string text, string word)
        {
            if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(word)) return false;
            int idx = 0;
            while (idx <= text.Length - word.Length)
            {
                int found = text.IndexOf(word, idx, StringComparison.OrdinalIgnoreCase);
                if (found < 0) return false;
                bool leftOk = found == 0 || !char.IsLetterOrDigit(text[found - 1]);
                int end = found + word.Length;
                bool rightOk = end >= text.Length || !char.IsLetterOrDigit(text[end]);
                if (leftOk && rightOk) return true;
                idx = found + 1;
            }
            return false;
        }

        private static bool ContainsVietnameseAccentedNoWord(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string clean = DynamicValueHelper.SanitizeText(raw).ToLowerInvariant();
            if (string.IsNullOrEmpty(clean)) return false;
            return ContainsWholeWord(clean, "n\u1EE3");
        }

        private static bool IsGenericLoanLabel(string folded)
        {
            if (string.IsNullOrEmpty(folded)) return false;
            return ContainsWholeWord(folded, "loan")
                || ContainsWholeWord(folded, "loans")
                || ContainsWholeWord(folded, "vay");
        }

        private static bool IsPlayerLoanTable(string foldedPath, string foldedName, IReadOnlyList<string> foldedCols)
        {
            if (ContainsAnyPhrase(foldedName, PlayerLoanTableTokens) || ContainsAnyPhrase(foldedPath, PlayerLoanTableTokens))
                return true;

            if (IsGenericLoanLabel(foldedName) && foldedCols != null && foldedCols.Count > 0)
            {
                bool hasPlayerCol = false;
                bool hasDebtSignalCol = false;
                for (int i = 0; i < foldedCols.Count; i++)
                {
                    string c = foldedCols[i];
                    if (c.Contains("player") || c.Contains("cau thu") || c.Contains("position") || c.Contains("wage"))
                        hasPlayerCol = true;
                    if (c.Contains("interest") || c.Contains("repayment") || c.Contains("monthly")
                        || c.Contains("lender") || c.Contains("remaining") || c.Contains("debt")
                        || c.Contains("lai suat") || c.Contains("tra hang thang") || c.Contains("con lai"))
                        hasDebtSignalCol = true;
                }
                if (hasPlayerCol && !hasDebtSignalCol) return true;
            }
            return false;
        }

        private static bool HasExplicitFinanceKeyword(string raw, string folded)
        {
            return ContainsAnyPhrase(folded, SponsorNameTokens)
                || ContainsAnyPhrase(folded, ClauseNameTokens)
                || ContainsAnyPhrase(folded, DebtNameTokens)
                || ContainsVietnameseAccentedNoWord(raw);
        }

        private static bool IsExcludedNonFinanceName(string rawName, string foldedName)
        {
            if (string.IsNullOrWhiteSpace(foldedName)) return false;
            if (HasExplicitFinanceKeyword(rawName, foldedName)) return false;
            for (int i = 0; i < ExcludedNonFinanceTableTokens.Length; i++)
            {
                string tok = ExcludedNonFinanceTableTokens[i];
                if (tok.IndexOf(' ') >= 0)
                {
                    if (foldedName.Contains(tok)) return true;
                }
                else
                {
                    if (ContainsWholeWord(foldedName, tok)) return true;
                }
            }
            return false;
        }

        private static FinanceTableKind ClassifyByLabelText(string raw, string folded, bool allowBareLoan)
        {
            if (string.IsNullOrWhiteSpace(folded)) return FinanceTableKind.Unknown;

            // Check Debt vs Clause carefully: "Transfer Debt" -> Debt, "Loan Clause" -> Clause
            bool isClause = ContainsAnyPhrase(folded, ClauseNameTokens);
            bool isDebt = ContainsAnyPhrase(folded, DebtNameTokens) || ContainsVietnameseAccentedNoWord(raw);
            bool isSponsor = ContainsAnyPhrase(folded, SponsorNameTokens);

            if (isClause && !folded.Contains("debt") && !ContainsVietnameseAccentedNoWord(raw))
                return FinanceTableKind.Clause;
            if (isSponsor)
                return FinanceTableKind.Sponsor;
            if (isDebt)
                return FinanceTableKind.Debt;
            if (isClause)
                return FinanceTableKind.Clause;
            if (allowBareLoan && IsGenericLoanLabel(folded))
                return FinanceTableKind.Debt;

            return FinanceTableKind.Unknown;
        }

        private static FinanceTableKind ClassifyByColumns(IReadOnlyList<string> rawCols, IReadOnlyList<string> foldedCols)
        {
            if (foldedCols == null || foldedCols.Count == 0) return FinanceTableKind.Unknown;

            bool hasSponsorCol = false;
            bool hasClauseCol = false;
            bool hasDebtCol = false;
            bool hasPlayerCol = false;
            bool hasClubCol = false;
            bool hasPercentCol = false;
            bool hasMoneyCol = false;
            bool hasAnnualCol = false;
            bool hasTypeCol = false;
            bool hasEndDateCol = false;

            for (int i = 0; i < foldedCols.Count; i++)
            {
                string c = foldedCols[i];
                string r = i < rawCols.Count ? rawCols[i] : "";
                if (string.IsNullOrEmpty(c)) continue;

                if (c.Contains("sponsor") || c.Contains("tai tro")
                    || c.Contains("loai thu nhap") || c.Contains("income type"))
                    hasSponsorCol = true;
                if (c.Contains("clause") || c.Contains("sell on") || c.Contains("sell-on")
                    || c.Contains("buyout") || c.Contains("buy-back") || c.Contains("buy back")
                    || c.Contains("dieu khoan") || c.Contains("mua lai") || c.Contains("ban lai"))
                    hasClauseCol = true;
                if (c.Contains("interest") || c.Contains("repayment") || c.Contains("monthly payment")
                    || c.Contains("monthly repayment") || c.Contains("lender") || c.Contains("debt")
                    || c.Contains("lai suat") || c.Contains("tra hang thang") || c.Contains("khoan vay")
                    || c.Contains("du no") || ContainsVietnameseAccentedNoWord(r))
                    hasDebtCol = true;

                if (c.Contains("player") || c.Contains("person") || c.Contains("cau thu"))
                    hasPlayerCol = true;
                if (c.Contains("club") || c.Contains("clb") || c.Contains("doi bong"))
                    hasClubCol = true;
                if (c.Contains("percent") || c.Contains("%") || c.Contains("ty le") || c.Contains("phan tram"))
                    hasPercentCol = true;
                if (c.Contains("amount") || c.Contains("value") || c.Contains("fee") || c.Contains("income")
                    || c.Contains("so tien") || c.Contains("gia tri") || c.Contains("phi"))
                    hasMoneyCol = true;
                if (c.Contains("annual") || c.Contains("per season") || c.Contains("yearly")
                    || c.Contains("hang nam") || c.Contains("moi mua"))
                    hasAnnualCol = true;
                if (c.Contains("type") || c.Contains("category") || c.Contains("loai"))
                    hasTypeCol = true;
                if (c.Contains("end date") || c.Contains("expiry") || c.Contains("expires")
                    || c.Contains("het han") || c.Contains("ket thuc"))
                    hasEndDateCol = true;
            }

            if (hasClauseCol) return FinanceTableKind.Clause;
            if (hasDebtCol) return FinanceTableKind.Debt;
            if (hasSponsorCol) return FinanceTableKind.Sponsor;
            if (hasPlayerCol && hasClubCol && (hasPercentCol || hasMoneyCol)) return FinanceTableKind.Clause;
            if (hasAnnualCol && hasTypeCol && hasEndDateCol && !hasPlayerCol) return FinanceTableKind.Sponsor;

            return FinanceTableKind.Unknown;
        }

        public static bool IsDefinitelyNonFinanceSection(string pathLabel, string sectionName)
        {
            string foldedName = FoldVietnamese(sectionName);
            string foldedPath = FoldVietnamese(pathLabel);
            if (string.IsNullOrEmpty(foldedName)) return false;
            if (HasExplicitFinanceKeyword(sectionName, foldedName) || ContainsAnyPhrase(foldedName, FinanceCandidateContextTokens))
                return false;
            if (HasExplicitFinanceKeyword(pathLabel, foldedPath) || ContainsAnyPhrase(foldedPath, FinanceCandidateContextTokens))
                return false;

            for (int i = 0; i < DefinitelyNonFinanceSectionTokens.Length; i++)
            {
                string tok = DefinitelyNonFinanceSectionTokens[i];
                if (tok.IndexOf(' ') >= 0)
                {
                    if (foldedName.Contains(tok)) return true;
                }
                else if (ContainsWholeWord(foldedName, tok))
                {
                    return true;
                }
            }
            return false;
        }

        public static bool CouldBeFinanceTableCandidate(string pathLabel, string tableName)
        {
            if (KitTableExclusionHelper.IsExcludedKitTable(null, null, pathLabel, tableName))
                return false;

            string foldedPath = FoldVietnamese(pathLabel);
            string foldedName = FoldVietnamese(tableName);

            if (IsPlayerLoanTable(foldedPath, foldedName, null))
                return false;
            if (IsExcludedNonFinanceName(tableName, foldedName))
                return false;
            if (ClassifyTable(pathLabel, tableName, null) != FinanceTableKind.Unknown)
                return true;

            if (string.IsNullOrWhiteSpace(foldedName))
                return string.IsNullOrWhiteSpace(foldedPath) || ContainsAnyPhrase(foldedPath, FinanceCandidateContextTokens);

            return ContainsAnyPhrase(foldedName, FinanceCandidateContextTokens)
                || ContainsAnyPhrase(foldedPath, FinanceCandidateContextTokens);
        }

        public static FinanceTableKind ClassifyTable(string pathLabel, string tableName, IReadOnlyList<string> columns)
        {
            if (KitTableExclusionHelper.IsExcludedKitTable(null, null, pathLabel, tableName))
                return FinanceTableKind.Unknown;

            string foldedPath = FoldVietnamese(pathLabel);
            string foldedName = FoldVietnamese(tableName);

            var rawCols = new List<string>();
            var foldedCols = new List<string>();
            if (columns != null)
            {
                for (int i = 0; i < columns.Count; i++)
                {
                    string rc = columns[i] ?? "";
                    string fc = FoldVietnamese(rc);
                    if (!string.IsNullOrEmpty(fc))
                    {
                        rawCols.Add(rc);
                        foldedCols.Add(fc);
                    }
                }
            }

            if (IsPlayerLoanTable(foldedPath, foldedName, foldedCols))
                return FinanceTableKind.Unknown;

            if (IsExcludedNonFinanceName(tableName, foldedName))
                return FinanceTableKind.Unknown;

            bool hasFinanceContext = foldedPath.Contains("finance")
                || foldedPath.Contains("tai chinh")
                || foldedPath.Contains("debt")
                || ContainsVietnameseAccentedNoWord(pathLabel);

            bool hasFinancialDebtColumns = false;
            for (int i = 0; i < foldedCols.Count; i++)
            {
                string c = foldedCols[i];
                if (c.Contains("interest") || c.Contains("repayment") || c.Contains("monthly")
                    || c.Contains("lender") || c.Contains("remaining") || c.Contains("source")
                    || c.Contains("balance") || c.Contains("debt")
                    || c.Contains("lai suat") || c.Contains("tra hang thang") || c.Contains("con lai") || c.Contains("nguon"))
                {
                    hasFinancialDebtColumns = true;
                    break;
                }
            }

            bool allowBareLoan = hasFinanceContext || hasFinancialDebtColumns;

            // 1. Table name is the strongest signal
            var byName = ClassifyByLabelText(tableName, foldedName, allowBareLoan);
            if (byName != FinanceTableKind.Unknown) return byName;

            // 2. Column headers (especially when table name is generic like "List" / "Deals" / "Items")
            var byCols = ClassifyByColumns(rawCols, foldedCols);
            if (byCols != FinanceTableKind.Unknown) return byCols;

            // 3. Path label fallback (e.g., "Finances > Sponsorships > List")
            if (!IsExcludedNonFinanceName(pathLabel, foldedPath))
            {
                var byPath = ClassifyByLabelText(pathLabel, foldedPath, hasFinanceContext && IsGenericLoanLabel(foldedPath));
                if (byPath != FinanceTableKind.Unknown) return byPath;
            }

            return FinanceTableKind.Unknown;
        }

        public static Dictionary<string, string> BuildRowDictionary(
            IReadOnlyList<string> columnHeaders,
            IReadOnlyList<(string cellName, string cellValue)> cells)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (cells == null || cells.Count == 0) return dict;

            for (int i = 0; i < cells.Count; i++)
            {
                string header = (columnHeaders != null && i < columnHeaders.Count)
                    ? DynamicValueHelper.SanitizeText(columnHeaders[i])
                    : "";
                string cellName = DynamicValueHelper.SanitizeText(cells[i].cellName);
                string val = DynamicValueHelper.SanitizeText(cells[i].cellValue);

                string key = !string.IsNullOrWhiteSpace(header)
                    ? header
                    : (!string.IsNullOrWhiteSpace(cellName) ? cellName : $"col_{MiniJson.Num(i)}");

                if (IsGenericColumnHeader(header) && !string.IsNullOrWhiteSpace(cellName) && !IsGenericColumnHeader(cellName))
                    key = cellName;

                if (!dict.ContainsKey(key) || (string.IsNullOrWhiteSpace(dict[key]) && !string.IsNullOrWhiteSpace(val)))
                {
                    dict[key] = val;
                }
                else if (!string.IsNullOrWhiteSpace(val))
                {
                    dict[$"{key}_{MiniJson.Num(i)}"] = val;
                }
            }
            return dict;
        }

        private static bool IsGenericColumnHeader(string header)
        {
            if (string.IsNullOrWhiteSpace(header)) return true;
            string h = header.Trim().ToLowerInvariant();
            return h == "field" || h == "column" || h == "col" || h == "item";
        }

        private static bool IsPlaceholderCellValue(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return true;
            string t = s.Trim();
            return t == "-" || t == "--" || t == "\u2014"
                || t.Equals("none", StringComparison.OrdinalIgnoreCase)
                || t.Equals("n/a", StringComparison.OrdinalIgnoreCase)
                || t.Equals("null", StringComparison.OrdinalIgnoreCase)
                || t.Equals("unknown", StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsMostlyTextLabel(string s)
        {
            if (string.IsNullOrWhiteSpace(s) || IsPlaceholderCellValue(s)) return false;
            if (GameDateFormatHelper.TryParseToIsoDate(s, out _)) return false;
            int letters = 0;
            for (int i = 0; i < s.Length; i++)
            {
                if (char.IsLetter(s[i])) letters++;
            }
            if (letters < 2) return false;
            string stripped = s.Trim();
            // Pure currency-code + number like "GBP 900M" is money, not a name label
            if (FindCurrencySymbolIndex(stripped) == 0 && ParseMoneyAmount(stripped) > 0)
            {
                // Check if there are words other than currency code & scale suffix
                int alphaAfterSpace = 0;
                bool inCode = true;
                for (int i = 0; i < stripped.Length; i++)
                {
                    char c = stripped[i];
                    if (inCode)
                    {
                        if (char.IsDigit(c)) inCode = false;
                        continue;
                    }
                    if (char.IsLetter(c)) alphaAfterSpace++;
                }
                if (alphaAfterSpace <= 2) return false;
            }
            return true;
        }

        public static long ExtractCurrencyAnchoredMoney(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s) || IsPlaceholderCellValue(s)) return 0;
            if (s.StartsWith("(", StringComparison.Ordinal) && s.EndsWith(")", StringComparison.Ordinal))
                return 0;
            if (s.StartsWith("-", StringComparison.Ordinal) || s.StartsWith("\u2212", StringComparison.Ordinal))
                return 0;

            string work = s.Replace("\u00A0", " ").Trim();
            int currencyIdx = FindCurrencySymbolIndex(work);
            if (currencyIdx < 0) return 0;
            if (currencyIdx > 0 && (work[currencyIdx - 1] == '-' || work[currencyIdx - 1] == '\u2212'))
                return 0;
            return ParseMoneyTokenFrom(work, currencyIdx, requireCleanTail: false);
        }

        public static long ParseMoneyAmount(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s) || IsPlaceholderCellValue(s)) return 0;

            // Reject accounting-negative whole strings like "(£500)" or "-£500" or "-500"
            if (s.StartsWith("(", StringComparison.Ordinal) && s.EndsWith(")", StringComparison.Ordinal))
                return 0;
            if (s.StartsWith("-", StringComparison.Ordinal) || s.StartsWith("\u2212", StringComparison.Ordinal))
                return 0;

            // Reject dates so "30/06/2035" or "2035-06-30" are never misread as £30 / £2035
            if (GameDateFormatHelper.TryParseToIsoDate(s, out _))
                return 0;

            string work = s.Replace("\u00A0", " ").Trim();

            // Check if a currency anchor exists inside descriptive text (e.g. "After 20 apps: £500K" or "Adidas (£900M)")
            int currencyIdx = FindCurrencySymbolIndex(work);
            if (currencyIdx >= 0)
            {
                if (currencyIdx > 0 && (work[currencyIdx - 1] == '-' || work[currencyIdx - 1] == '\u2212'))
                    return 0;
                return ParseMoneyTokenFrom(work, currencyIdx, requireCleanTail: false);
            }

            // No currency symbol: reject strings containing '%' (percentages like "20%" or "4.5%")
            if (work.IndexOf('%') >= 0) return 0;

            // Without a currency symbol, string must start with a digit so prose like "After 20 appearances" is rejected
            if (work.Length == 0 || work[0] < '0' || work[0] > '9') return 0;

            // Strip trailing frequency slash (e.g. "90M / year", "2.1M/m")
            int slashIdx = work.IndexOf('/');
            if (slashIdx > 0) work = work.Substring(0, slashIdx).Trim();

            return ParseMoneyTokenFrom(work, 0, requireCleanTail: true);
        }

        private static int FindCurrencySymbolIndex(string s)
        {
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\u00A3' || c == '\u20AC' || c == '$' || c == '\u00A5' || c == '\u20AB')
                    return i;
            }
            string[] codes = new[] { "GBP ", "EUR ", "USD ", "CHF " };
            for (int i = 0; i < codes.Length; i++)
            {
                int idx = s.IndexOf(codes[i], StringComparison.OrdinalIgnoreCase);
                if (idx >= 0) return idx;
            }
            return -1;
        }

        private static bool IsRecognizedFrequencyTail(string foldedTail)
        {
            if (string.IsNullOrWhiteSpace(foldedTail)) return true;
            string t = foldedTail.Trim();
            if (t.StartsWith("/", StringComparison.Ordinal)
                || t.StartsWith("p/", StringComparison.Ordinal)
                || t.StartsWith("per ", StringComparison.Ordinal)
                || t.StartsWith("a ", StringComparison.Ordinal)
                || t.StartsWith("yearly", StringComparison.Ordinal)
                || t.StartsWith("annual", StringComparison.Ordinal)
                || t.StartsWith("monthly", StringComparison.Ordinal)
                || t.StartsWith("weekly", StringComparison.Ordinal)
                || t.StartsWith("moi ", StringComparison.Ordinal)
                || t.StartsWith("hang ", StringComparison.Ordinal))
            {
                return true;
            }
            return false;
        }

        private static long ParseMoneyTokenFrom(string work, int startOffset, bool requireCleanTail)
        {
            int numStart = -1;
            int numEnd = -1;
            for (int i = startOffset; i < work.Length; i++)
            {
                char c = work[i];
                if (c >= '0' && c <= '9')
                {
                    if (numStart < 0)
                    {
                        numStart = i;
                        if (i > startOffset && (work[i - 1] == '-' || work[i - 1] == '\u2212'))
                            return 0;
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

            if (numStart < 0 || numEnd < numStart) return 0;

            int afterIdx = numEnd + 1;
            while (afterIdx < work.Length && work[afterIdx] == ' ') afterIdx++;
            if (afterIdx < work.Length && work[afterIdx] == '%') return 0;

            double multiplier = 1.0;
            int tailAfterSuffixIdx = afterIdx;
            if (afterIdx < work.Length)
            {
                string tailRaw = work.Substring(afterIdx);
                string tail = FoldVietnamese(tailRaw);
                bool singleCharBoundary = afterIdx + 1 >= work.Length || !char.IsLetter(work[afterIdx + 1]);
                char suf = char.ToUpperInvariant(work[afterIdx]);

                if ((suf == 'B' && singleCharBoundary)
                    || StartsWithWordPrefix(tail, "billion")
                    || StartsWithWordPrefix(tail, "bn")
                    || StartsWithWordPrefix(tail, "ty"))
                {
                    multiplier = 1_000_000_000.0;
                    tailAfterSuffixIdx = afterIdx + (suf == 'B' && singleCharBoundary ? 1 : MatchRawWordLen(tailRaw));
                }
                else if ((suf == 'M' && singleCharBoundary)
                    || StartsWithWordPrefix(tail, "million")
                    || StartsWithWordPrefix(tail, "mn")
                    || StartsWithWordPrefix(tail, "trieu"))
                {
                    multiplier = 1_000_000.0;
                    tailAfterSuffixIdx = afterIdx + (suf == 'M' && singleCharBoundary ? 1 : MatchRawWordLen(tailRaw));
                }
                else if ((suf == 'K' && singleCharBoundary)
                    || StartsWithWordPrefix(tail, "thousand")
                    || StartsWithWordPrefix(tail, "nghin")
                    || StartsWithWordPrefix(tail, "ngan"))
                {
                    multiplier = 1_000.0;
                    tailAfterSuffixIdx = afterIdx + (suf == 'K' && singleCharBoundary ? 1 : MatchRawWordLen(tailRaw));
                }
            }

            if (requireCleanTail && tailAfterSuffixIdx < work.Length)
            {
                string remTail = FoldVietnamese(work.Substring(tailAfterSuffixIdx));
                if (!IsRecognizedFrequencyTail(remTail))
                    return 0;
            }

            string numPart = work.Substring(numStart, numEnd - numStart + 1);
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

        private static bool StartsWithWordPrefix(string s, string word)
        {
            if (string.IsNullOrEmpty(s) || string.IsNullOrEmpty(word) || s.Length < word.Length)
                return false;
            if (!s.StartsWith(word, StringComparison.Ordinal))
                return false;
            if (s.Length > word.Length && char.IsLetter(s[word.Length]))
                return false;
            return true;
        }

        private static int MatchRawWordLen(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return 0;
            int i = 0;
            while (i < raw.Length && char.IsLetter(raw[i])) i++;
            return i;
        }

        public static double ParsePercentage(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return 0.0;
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s) || IsPlaceholderCellValue(s)) return 0.0;
            if (GameDateFormatHelper.TryParseToIsoDate(s, out _)) return 0.0;

            int pctIdx = s.IndexOf('%');
            if (pctIdx > 0)
            {
                // Scan backwards from '%' to capture the immediately preceding number (e.g. "After 20 apps, 15% sell-on" -> 15)
                int end = pctIdx - 1;
                while (end >= 0 && s[end] == ' ') end--;
                int start = end;
                while (start >= 0 && ((s[start] >= '0' && s[start] <= '9') || s[start] == '.' || s[start] == ','))
                    start--;
                start++;
                if (start > end) return 0.0;
                if (start > 0 && (s[start - 1] == '-' || s[start - 1] == '\u2212')) return 0.0;

                string token = s.Substring(start, end - start + 1).Replace(',', '.');
                if (double.TryParse(token, NumberStyles.Float, CultureInfo.InvariantCulture, out double val)
                    && !double.IsNaN(val) && !double.IsInfinity(val) && val > 0.0 && val <= 100.0)
                {
                    return val;
                }
                return 0.0;
            }

            // No '%': only accept pure numeric values (reject currency amounts like "£900M")
            if (FindCurrencySymbolIndex(s) >= 0) return 0.0;
            if (s.StartsWith("-", StringComparison.Ordinal) || s.StartsWith("\u2212", StringComparison.Ordinal))
                return 0.0;

            string cleanNum = s.Replace(',', '.');
            if (double.TryParse(cleanNum, NumberStyles.Float, CultureInfo.InvariantCulture, out double bare)
                && !double.IsNaN(bare) && !double.IsInfinity(bare) && bare > 0.0 && bare <= 100.0)
            {
                return bare;
            }
            return 0.0;
        }

        public static string ParseDate(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s) || IsPlaceholderCellValue(s)) return "";

            if (GameDateFormatHelper.TryParseToIsoDate(s, out string iso))
            {
                if (LeafSettleHelper.IsPlaceholderDateIso(iso)) return "";
                if (iso.Length >= 4 && int.TryParse(iso.Substring(0, 4), NumberStyles.Integer, CultureInfo.InvariantCulture, out int yr))
                {
                    if (yr < 1950 || yr > 2150) return "";
                }
                return iso;
            }

            // Preserve clean month-year strings like "Jun 2035" if valid year
            string sanitized = SimilarityHelper.SanitizeContractExpiry(s);
            if (!string.IsNullOrEmpty(sanitized))
            {
                // Ensure it contains a 4-digit year so arbitrary text isn't treated as a date
                for (int i = 0; i <= sanitized.Length - 4; i++)
                {
                    if (sanitized[i] >= '1' && sanitized[i] <= '2'
                        && sanitized[i + 1] >= '0' && sanitized[i + 1] <= '9'
                        && sanitized[i + 2] >= '0' && sanitized[i + 2] <= '9'
                        && sanitized[i + 3] >= '0' && sanitized[i + 3] <= '9')
                    {
                        return sanitized;
                    }
                }
            }
            return "";
        }

        public static string NormalizeClauseDirection(
            string rawDirection,
            string tableHint,
            string matchedClubHeader,
            string clauseType,
            string notes)
        {
            if (!string.IsNullOrWhiteSpace(rawDirection))
            {
                string low = FoldVietnamese(rawDirection);
                if (ContainsWholeWord(low, "out") || low.Contains("outgoing") || low.Contains("payable")
                    || low.Contains("pay") || low.Contains("owed_by") || low.Contains("owed by")
                    || low.Contains("debit") || low.Contains("phai tra") || low.Contains("chi tra"))
                    return "outgoing";
                if (ContainsWholeWord(low, "in") || low.Contains("incoming") || low.Contains("receivable")
                    || low.Contains("recv") || low.Contains("owed_to") || low.Contains("owed to")
                    || low.Contains("credit") || low.Contains("phai thu") || low.Contains("duoc nhan"))
                    return "incoming";
            }

            if (!string.IsNullOrWhiteSpace(tableHint))
            {
                string th = FoldVietnamese(tableHint);
                if (ContainsWholeWord(th, "out") || th.Contains("outgoing") || th.Contains("transferclausesout")
                    || th.Contains("payable") || th.Contains("owed by") || th.Contains("phai tra") || th.Contains("chi tra"))
                    return "outgoing";
                if (ContainsWholeWord(th, "in") || th.Contains("incoming") || th.Contains("transferclausesin")
                    || th.Contains("receivable") || th.Contains("owed to club") || th.Contains("owed to us")
                    || th.Contains("phai thu") || th.Contains("duoc nhan"))
                    return "incoming";
            }

            if (!string.IsNullOrWhiteSpace(matchedClubHeader))
            {
                string ch = FoldVietnamese(matchedClubHeader);
                if (ch.Contains("selling") || ch.Contains("owed to") || ch.Contains("payable to") || ch.Contains("clb ban"))
                    return "outgoing";
                if (ch.Contains("buying") || ch.Contains("owed by") || ch.Contains("receivable") || ch.Contains("clb mua"))
                    return "incoming";
            }

            string combined = FoldVietnamese((clauseType ?? "") + " " + (notes ?? ""));
            if (combined.Contains("payable") || combined.Contains("owed to selling")
                || combined.Contains("we owe") || combined.Contains("installment due")
                || combined.Contains("instalment due") || combined.Contains("outgoing")
                || combined.Contains("phai tra") || combined.Contains("chi tra"))
                return "outgoing";

            return "incoming";
        }

        public static string ClassifyClauseKind(string clauseType, string notes, double percentage)
        {
            string combined = FoldVietnamese((clauseType ?? "") + " " + (notes ?? ""));
            if (combined.Contains("buy-back") || combined.Contains("buy back") || combined.Contains("buyback") || combined.Contains("mua lai"))
                return "buy_back";
            if (combined.Contains("sell on") || combined.Contains("sell-on") || combined.Contains("sellon")
                || combined.Contains("next sale") || combined.Contains("profit") || combined.Contains("ban lai")
                || percentage > 0.0)
                return "sell_on";
            if (combined.Contains("contingent") || combined.Contains("appearance") || combined.Contains("apps")
                || combined.Contains("goal") || combined.Contains("international") || combined.Contains("cap")
                || combined.Contains("promotion") || combined.Contains("trophy") || combined.Contains("milestone")
                || combined.Contains("ra san") || combined.Contains("ban thang") || combined.Contains("phu phi"))
                return "contingent";
            if (combined.Contains("installment") || combined.Contains("instalment") || combined.Contains("future fee")
                || combined.Contains("tra gop") || combined.Contains("tra sau"))
                return "installment";
            return "other";
        }

        private static bool TryGetCellByHeaders(
            IReadOnlyDictionary<string, string> row,
            string[] includeTokens,
            string[] excludeTokens,
            out string value,
            out string matchedHeader)
        {
            value = "";
            matchedHeader = "";
            if (row == null || row.Count == 0 || includeTokens == null) return false;

            for (int t = 0; t < includeTokens.Length; t++)
            {
                string inc = includeTokens[t];
                foreach (var kv in row)
                {
                    string h = FoldVietnamese(kv.Key);
                    if (string.IsNullOrEmpty(h)) continue;
                    if (excludeTokens != null && ContainsAnyPhrase(h, excludeTokens)) continue;

                    bool matched = inc.Length <= 3
                        ? ContainsWholeWord(h, inc)
                        : h.Contains(inc);
                    if (!matched) continue;

                    string v = DynamicValueHelper.SanitizeText(kv.Value).Trim();
                    if (!string.IsNullOrEmpty(v) && !IsPlaceholderCellValue(v))
                    {
                        value = v;
                        matchedHeader = kv.Key;
                        return true;
                    }
                }
            }
            return false;
        }

        public static long ComputeAnnualizedSponsorAmount(long totalAmount, string startIso, string endIso)
        {
            if (totalAmount <= 0) return 0;
            if (string.IsNullOrWhiteSpace(startIso) || string.IsNullOrWhiteSpace(endIso))
                return totalAmount;
            if (!System.DateTime.TryParseExact(startIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var startDt)
                || !System.DateTime.TryParseExact(endIso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var endDt))
            {
                return totalAmount;
            }
            double days = (endDt - startDt).TotalDays;
            if (days <= 450.0) return totalAmount;
            double exactYears = days / 365.25;
            double nearestWhole = Math.Round(exactYears);
            double effectiveYears = (nearestWhole >= 1.0 && Math.Abs(exactYears - nearestWhole) <= 0.30)
                ? nearestWhole
                : exactYears;
            if (effectiveYears < 1.0) effectiveYears = 1.0;
            return (long)Math.Round(totalAmount / effectiveYears);
        }

        public static FinanceSponsorItemData ParseSponsorRow(
            IReadOnlyDictionary<string, string> row,
            string rowName = "",
            string rowString = "")
        {
            if ((row == null || row.Count == 0) && string.IsNullOrWhiteSpace(rowName) && string.IsNullOrWhiteSpace(rowString))
                return null;

            TryGetCellByHeaders(
                row,
                new[] { "sponsor name", "sponsor", "nha tai tro", "company", "partner", "doi tac", "title", "deal", "name", "ten" },
                new[] { "type", "category", "amount", "value", "date", "expiry", "loai", "gia tri", "so tien", "ngay" },
                out string name,
                out _);

            TryGetCellByHeaders(
                row,
                new[] { "income type", "loai thu nhap", "sponsor type", "sponsorship type", "deal type", "category", "type", "hang muc", "loai" },
                null,
                out string category,
                out _);

            string startDate = "";
            if (TryGetCellByHeaders(
                row,
                new[] { "start date", "begin date", "ngay bat dau", "bat dau" },
                new[] { "end", "expiry", "ket thuc", "het han" },
                out string startRaw,
                out _))
            {
                startDate = ParseDate(startRaw);
            }

            string endDate = "";
            if (TryGetCellByHeaders(
                row,
                new[] { "end date", "expiry", "expires", "until", "finish", "ngay ket thuc", "ket thuc", "het han" },
                new[] { "start", "begin", "bat dau" },
                out string endRaw,
                out _))
            {
                endDate = ParseDate(endRaw);
            }

            // Prefer annual/per-season value before generic/total amount
            long annual = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "annual", "per season", "yearly", "hang nam", "moi mua" },
                new[] { "date", "expiry", "ngay" },
                out string annualRaw,
                out _))
            {
                annual = ParseMoneyAmount(annualRaw);
            }
            if (annual <= 0 && TryGetCellByHeaders(
                row,
                new[] { "tong gia tri", "total value", "total", "income", "amount", "value", "fee", "so tien", "gia tri", "thu nhap" },
                new[] { "date", "expiry", "ngay", "loai", "type", "fixed", "co dinh" },
                out string amountRaw,
                out string matchedAmtHeader))
            {
                long rawMoney = ParseMoneyAmount(amountRaw);
                string foldedAmtHeader = FoldVietnamese(matchedAmtHeader);
                bool isTotalHeader = foldedAmtHeader.Contains("tong") || foldedAmtHeader.Contains("total");
                annual = isTotalHeader
                    ? ComputeAnnualizedSponsorAmount(rawMoney, startDate, endDate)
                    : rawMoney;
            }

            string cleanRowName = DynamicValueHelper.SanitizeText(rowName).Trim();
            string cleanRowStr = DynamicValueHelper.SanitizeText(rowString).Trim();

            if (string.IsNullOrEmpty(name))
            {
                if (!string.IsNullOrWhiteSpace(category) && IsMostlyTextLabel(category))
                {
                    name = category;
                }
                else if (IsMostlyTextLabel(cleanRowName))
                {
                    name = cleanRowName;
                }
                else if (IsMostlyTextLabel(cleanRowStr))
                {
                    name = cleanRowStr;
                }
            }

            if (annual <= 0)
            {
                long embedded = ExtractCurrencyAnchoredMoney(name);
                if (embedded <= 0) embedded = ExtractCurrencyAnchoredMoney(cleanRowStr);
                if (embedded > 0) annual = embedded;
            }

            if (string.IsNullOrWhiteSpace(name) && annual <= 0)
                return null;

            if (string.IsNullOrWhiteSpace(name))
                name = !string.IsNullOrWhiteSpace(category) ? category : "Nhà tài trợ";

            if (string.IsNullOrWhiteSpace(category) || string.Equals(category, name, StringComparison.OrdinalIgnoreCase))
                category = InferSponsorCategory(name, cleanRowStr);

            return new FinanceSponsorItemData
            {
                Name = name,
                Category = category,
                AnnualAmount = annual,
                EndDate = endDate
            };
        }

        private static string InferSponsorCategory(string name, string context)
        {
            string f = FoldVietnamese((name ?? "") + " " + (context ?? ""));
            if (f.Contains("kit") || f.Contains("shirt") || f.Contains("ao dau")) return "Kit Sponsor";
            if (f.Contains("stadium") || f.Contains("naming") || f.Contains("san van dong")) return "Stadium Sponsor";
            if (f.Contains("sleeve") || f.Contains("tay ao")) return "Sleeve Sponsor";
            if (f.Contains("training") || f.Contains("tap luyen")) return "Training Sponsor";
            if (f.Contains("main") || f.Contains("chinh")) return "Main Sponsor";
            return "Tài trợ";
        }

        public static FinanceClauseItemData ParseClauseRow(
            IReadOnlyDictionary<string, string> row,
            int index = 0,
            string rowName = "",
            string rowString = "",
            string playerRefKey = "",
            string tableHint = "")
        {
            if ((row == null || row.Count == 0) && string.IsNullOrWhiteSpace(rowName) && string.IsNullOrWhiteSpace(rowString))
                return null;

            TryGetCellByHeaders(
                row,
                new[] { "player name", "player", "person", "cau thu", "ten cau thu" },
                new[] { "club", "clb", "type", "clause" },
                out string playerName,
                out _);

            TryGetCellByHeaders(
                row,
                new[] { "other club", "selling club", "buying club", "target club", "from club", "to club", "club name", "club", "team", "counterparty", "clb", "doi bong", "cau lac bo" },
                null,
                out string otherClub,
                out string matchedClubHeader);

            TryGetCellByHeaders(
                row,
                new[] { "clause type", "clause description", "dieu kien", "condition", "trigger", "clause", "loai dieu khoan", "dieu khoan", "description", "type", "loai", "mo ta" },
                new[] { "buyout", "buy out", "buy-out", "sell clause", "value", "amount", "price", "phi" },
                out string clauseType,
                out _);

            double pct = 0.0;
            if (TryGetCellByHeaders(
                row,
                new[] { "sell on percentage", "sell-on percentage", "percentage", "percent", "%", "sell on", "sell-on", "ty le", "phan tram" },
                new[] { "buyout", "buy out", "buy-out" },
                out string pctRaw,
                out _))
            {
                pct = ParsePercentage(pctRaw);
            }

            long buyout = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "buyout value", "buyout price", "buyout", "buy out", "buy-out", "sell clause value", "sell clause", "sell-clause", "clause value", "gia mua dut", "mua dut" },
                null,
                out string buyoutRaw,
                out _))
            {
                buyout = ParseMoneyAmount(buyoutRaw);
            }

            long amount = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "buy-back price", "buy back price", "buy-back fee", "buy back fee", "phi mua lai", "gia mua lai", "buyback", "phi", "fee", "payment", "installment", "instalment", "phai tra", "luong", "price", "value", "amount", "so tien", "gia tri" },
                new[] { "buyout", "buy out", "buy-out", "sell clause", "sell-clause", "clause value", "gia mua dut", "mua dut", "date", "expiry", "ngay", "so tien yeu cau", "so tien den nay", "required amount", "amount so far", "yeu cau", "den nay", "required", "so far", "so thang" },
                out string amountRaw,
                out _))
            {
                amount = ParseMoneyAmount(amountRaw);
            }

            TryGetCellByHeaders(
                row,
                new[] { "so tien yeu cau", "required amount", "target", "muc tieu" },
                null,
                out string reqMilestoneRaw,
                out _);
            TryGetCellByHeaders(
                row,
                new[] { "so tien den nay", "amount so far", "so far", "progress", "hien tai" },
                null,
                out string curMilestoneRaw,
                out _);

            TryGetCellByHeaders(
                row,
                new[] { "direction", "in/out", "owed", "payable", "receivable", "chieu", "thu/chi" },
                null,
                out string dirRaw,
                out _);

            string expiryDate = "";
            if (TryGetCellByHeaders(
                row,
                new[] { "expiry date", "expiry", "expires", "end date", "deadline", "valid until", "ngay het han", "het han", "ket thuc", "date" },
                new[] { "start", "bat dau" },
                out string expiryRaw,
                out _))
            {
                expiryDate = ParseDate(expiryRaw);
            }

            TryGetCellByHeaders(
                row,
                new[] { "notes", "details", "info", "comment", "ghi chu", "chi tiet" },
                null,
                out string notes,
                out _);

            if (!string.IsNullOrWhiteSpace(reqMilestoneRaw))
            {
                string progressTag = !string.IsNullOrWhiteSpace(curMilestoneRaw)
                    ? $"Tiến độ: {curMilestoneRaw}/{reqMilestoneRaw}"
                    : $"Mốc kích hoạt: {reqMilestoneRaw}";
                notes = string.IsNullOrWhiteSpace(notes) ? progressTag : $"{progressTag} · {notes}";
            }

            string cleanRowName = DynamicValueHelper.SanitizeText(rowName).Trim();
            string cleanRowStr = DynamicValueHelper.SanitizeText(rowString).Trim();

            if (string.IsNullOrEmpty(playerName))
            {
                // Fallback to generic "Name" column only if it looks like a text label
                if (TryGetCellByHeaders(row, new[] { "name", "ten" }, new[] { "club", "clb", "clause", "sponsor" }, out string genericName, out _))
                {
                    if (IsMostlyTextLabel(genericName))
                        playerName = genericName;
                }
                else if (IsMostlyTextLabel(cleanRowName))
                {
                    playerName = cleanRowName;
                }
            }

            // Extract embedded percentage / currency-anchored amount from clauseType, notes, or rowString when dedicated columns weren't present
            if (pct <= 0.0)
            {
                double embeddedPct = ParsePercentage(clauseType);
                if (embeddedPct <= 0.0) embeddedPct = ParsePercentage(notes);
                if (embeddedPct <= 0.0) embeddedPct = ParsePercentage(cleanRowStr);
                if (embeddedPct > 0.0) pct = embeddedPct;
            }
            if (amount <= 0 && buyout <= 0)
            {
                long embeddedAmt = ExtractCurrencyAnchoredMoney(clauseType);
                if (embeddedAmt <= 0) embeddedAmt = ExtractCurrencyAnchoredMoney(notes);
                if (embeddedAmt <= 0) embeddedAmt = ExtractCurrencyAnchoredMoney(cleanRowStr);
                if (embeddedAmt > 0) amount = embeddedAmt;
            }

            if (string.IsNullOrWhiteSpace(playerName)
                && string.IsNullOrWhiteSpace(otherClub)
                && string.IsNullOrWhiteSpace(clauseType)
                && amount <= 0 && pct <= 0.0 && buyout <= 0)
            {
                return null;
            }

            if (string.IsNullOrWhiteSpace(clauseType))
            {
                if (pct > 0.0) clauseType = "Sell-On Clause";
                else if (buyout > 0) clauseType = "Buyout Clause";
                else clauseType = "Điều khoản chuyển nhượng";
            }

            bool hasExplicitDir = !string.IsNullOrWhiteSpace(dirRaw)
                || (!string.IsNullOrWhiteSpace(matchedClubHeader)
                    && (FoldVietnamese(matchedClubHeader).Contains("selling")
                        || FoldVietnamese(matchedClubHeader).Contains("buying")
                        || FoldVietnamese(matchedClubHeader).Contains("owed")
                        || FoldVietnamese(matchedClubHeader).Contains("payable")
                        || FoldVietnamese(matchedClubHeader).Contains("receivable")
                        || FoldVietnamese(matchedClubHeader).Contains("clb ban")
                        || FoldVietnamese(matchedClubHeader).Contains("clb mua")));
            string direction = NormalizeClauseDirection(dirRaw, tableHint, matchedClubHeader, clauseType, notes);
            return new FinanceClauseItemData
            {
                Id = $"ige_clause_{MiniJson.Num(index)}",
                PlayerName = playerName,
                PlayerRefKey = playerRefKey ?? "",
                OtherClub = otherClub,
                ClauseType = clauseType,
                Percentage = pct,
                Amount = amount,
                BuyoutValue = buyout,
                Direction = direction,
                HasExplicitDirection = hasExplicitDir,
                ExpiryDate = expiryDate,
                Notes = notes
            };
        }

        public static FinanceDebtItemData ParseDebtRow(
            IReadOnlyDictionary<string, string> row,
            string rowName = "",
            string rowString = "")
        {
            if ((row == null || row.Count == 0) && string.IsNullOrWhiteSpace(rowName) && string.IsNullOrWhiteSpace(rowString))
                return null;

            TryGetCellByHeaders(
                row,
                new[] { "debt type", "loan type", "loai no", "loai khoan vay", "type", "category", "kind", "loai", "name", "ten" },
                new[] { "source", "lender", "bank", "date", "interest", "monthly", "amount", "remaining" },
                out string debtType,
                out _);

            TryGetCellByHeaders(
                row,
                new[] { "source", "lender", "creditor", "bank", "institution", "from", "club", "nguon", "ngan hang", "chu no" },
                null,
                out string source,
                out _);

            long remaining = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "remaining amount", "remaining debt", "remaining", "outstanding", "balance", "du no", "con lai", "khoan no ban dau", "no ban dau", "khoan no", "original debt", "initial debt", "loan amount", "principal", "debt", "total", "amount", "value", "so tien", "tong no" },
                new[] { "monthly", "per month", "repayment", "installment", "instalment", "hang thang", "tra hang thang", "tra gop", "interest", "rate", "lai suat", "tra lai", "date", "expiry", "ngay" },
                out string remRaw,
                out _))
            {
                remaining = ParseMoneyAmount(remRaw);
            }

            long monthly = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "monthly payment", "monthly repayment", "tra gop hang thang", "monthly", "per month", "repayment", "installment", "instalment", "tra hang thang", "hang thang", "thanh toan thang" },
                new[] { "date", "expiry", "interest", "rate", "lai suat", "tra lai", "co dieu kien", "conditional", "contingent" },
                out string monthlyRaw,
                out _))
            {
                monthly = ParseMoneyAmount(monthlyRaw);
            }

            double interest = 0.0;
            if (TryGetCellByHeaders(
                row,
                new[] { "interest rate", "apr", "rate", "lai suat", "interest", "lai" },
                new[] { "date", "amount", "monthly", "hang thang", "tra lai", "chi tinh lai" },
                out string interestRaw,
                out _))
            {
                interest = ParsePercentage(interestRaw);
            }

            long monthlyInterest = 0;
            if (TryGetCellByHeaders(
                row,
                new[] { "tra lai hang thang", "monthly interest" },
                new[] { "date", "ngay" },
                out string monthlyInterestRaw,
                out _))
            {
                monthlyInterest = ParseMoneyAmount(monthlyInterestRaw);
            }

            string endDate = "";
            if (TryGetCellByHeaders(
                row,
                new[] { "end date", "paid off", "payoff", "maturity", "expiry", "expires", "until", "finish", "ngay ket thuc", "ket thuc", "het han", "dao han" },
                new[] { "start", "begin", "bat dau" },
                out string endRaw,
                out _))
            {
                endDate = ParseDate(endRaw);
            }

            TryGetCellByHeaders(
                row,
                new[] { "notes", "details", "description", "comment", "status", "ghi chu", "chi tiet", "mo ta" },
                null,
                out string notes,
                out _);

            string cleanRowName = DynamicValueHelper.SanitizeText(rowName).Trim();
            string cleanRowStr = DynamicValueHelper.SanitizeText(rowString).Trim();

            if (string.IsNullOrEmpty(debtType))
            {
                if (IsMostlyTextLabel(cleanRowName))
                {
                    debtType = cleanRowName;
                }
            }

            if (remaining <= 0)
            {
                long embedded = ExtractCurrencyAnchoredMoney(debtType);
                if (embedded <= 0) embedded = ExtractCurrencyAnchoredMoney(cleanRowName);
                if (embedded <= 0) embedded = ExtractCurrencyAnchoredMoney(cleanRowStr);
                if (embedded > 0) remaining = embedded;
            }

            if (interest <= 0.0 && monthlyInterest > 0 && remaining > 0)
            {
                double annualizedPct = Math.Round((monthlyInterest * 12.0 / remaining) * 100.0, 2);
                if (annualizedPct > 0.0 && annualizedPct <= 50.0)
                    interest = annualizedPct;
            }

            if (monthlyInterest > 0)
            {
                string intTag = $"Lãi: £{monthlyInterest:N0}/th";
                notes = string.IsNullOrWhiteSpace(notes) ? intTag : $"{notes} · {intTag}";
            }
            if (TryGetCellByHeaders(row, new[] { "ffp", "fpp" }, null, out string ffpRaw, out _)
                && string.Equals(ffpRaw, "true", StringComparison.OrdinalIgnoreCase))
            {
                notes = string.IsNullOrWhiteSpace(notes) ? "Tính FFP/PSR" : $"{notes} · Tính FFP/PSR";
            }

            if (string.IsNullOrWhiteSpace(debtType)
                && string.IsNullOrWhiteSpace(source)
                && string.IsNullOrWhiteSpace(notes)
                && remaining <= 0
                && monthly <= 0)
            {
                return null;
            }

            if (remaining <= 0 && monthly <= 0 && interest <= 0.0
                && string.IsNullOrWhiteSpace(endDate)
                && string.IsNullOrWhiteSpace(source)
                && string.IsNullOrWhiteSpace(notes)
                && IsPlaceholderCellValue(debtType))
            {
                return null;
            }

            if (string.IsNullOrWhiteSpace(debtType) || (remaining > 0 && FindCurrencySymbolIndex(debtType) >= 0))
                debtType = InferDebtType(source, notes, debtType + " " + cleanRowStr);

            return new FinanceDebtItemData
            {
                Type = debtType,
                Source = source,
                RemainingAmount = remaining,
                MonthlyPayment = monthly,
                InterestRate = interest,
                EndDate = endDate,
                Notes = notes
            };
        }

        private static string InferDebtType(string source, string notes, string context)
        {
            string f = FoldVietnamese((source ?? "") + " " + (notes ?? "") + " " + (context ?? ""));
            if (f.Contains("cva")) return "CVA";
            if (f.Contains("director") || f.Contains("chairman") || f.Contains("owner") || f.Contains("chu tich")) return "Director Loan";
            if (f.Contains("transfer") || f.Contains("chuyen nhuong")) return "Transfer Debt";
            if (f.Contains("stadium") || f.Contains("san van dong")) return "Stadium Loan";
            if (f.Contains("bank") || f.Contains("ngan hang")) return "Bank Loan";
            return "Loan";
        }

        public static List<FinanceSponsorItemData> MergeSponsors(
            IReadOnlyList<FinanceSponsorItemData> direct,
            IReadOnlyList<FinanceSponsorItemData> fromEditor,
            int maxCount = MaxFinanceSponsors)
        {
            var merged = new List<FinanceSponsorItemData>();
            var indexByKey = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            Action<IReadOnlyList<FinanceSponsorItemData>> addAll = list =>
            {
                if (list == null) return;
                for (int i = 0; i < list.Count; i++)
                {
                    var item = list[i];
                    if (item == null) continue;
                    string normName = FoldVietnamese(item.Name);
                    string normCat = FoldVietnamese(item.Category);
                    if (string.IsNullOrEmpty(normName) && item.AnnualAmount <= 0) continue;

                    string key = $"{normName}|{normCat}|{item.EndDate ?? ""}";
                    if (indexByKey.TryGetValue(key, out int existingIdx))
                    {
                        var cur = merged[existingIdx];
                        if (item.AnnualAmount > cur.AnnualAmount)
                            merged[existingIdx] = item;
                        else if (string.IsNullOrEmpty(cur.EndDate) && !string.IsNullOrEmpty(item.EndDate))
                            cur.EndDate = item.EndDate;
                        continue;
                    }

                    // Also check same name + amount when one has empty endDate/category
                    string looseKey = $"{normName}|{MiniJson.Num(item.AnnualAmount)}";
                    if (item.AnnualAmount > 0 && indexByKey.TryGetValue(looseKey, out int looseIdx))
                    {
                        var cur = merged[looseIdx];
                        if (string.IsNullOrEmpty(cur.EndDate) && !string.IsNullOrEmpty(item.EndDate))
                            cur.EndDate = item.EndDate;
                        if ((string.IsNullOrEmpty(cur.Category) || cur.Category == "Tài trợ") && !string.IsNullOrEmpty(item.Category) && item.Category != "Tài trợ")
                            cur.Category = item.Category;
                        continue;
                    }

                    int pos = merged.Count;
                    merged.Add(item);
                    indexByKey[key] = pos;
                    if (item.AnnualAmount > 0 && !indexByKey.ContainsKey(looseKey))
                        indexByKey[looseKey] = pos;
                }
            };

            addAll(direct);
            addAll(fromEditor);

            bool hasPricedSponsor = false;
            for (int i = 0; i < merged.Count; i++)
            {
                if (merged[i].AnnualAmount > 0) { hasPricedSponsor = true; break; }
            }
            if (hasPricedSponsor)
            {
                merged.RemoveAll(s => s.AnnualAmount <= 0);
            }

            merged.Sort((a, b) =>
            {
                int cmp = b.AnnualAmount.CompareTo(a.AnnualAmount);
                if (cmp != 0) return cmp;
                return string.Compare(a.Name ?? "", b.Name ?? "", StringComparison.OrdinalIgnoreCase);
            });

            if (maxCount > 0 && merged.Count > maxCount)
                merged.RemoveRange(maxCount, merged.Count - maxCount);
            return merged;
        }

        public static void InferClauseDirectionsFromRoster(
            IReadOnlyList<FinanceClauseItemData> clauses,
            IEnumerable<string> activeSquadPlayerNames)
        {
            if (clauses == null || clauses.Count == 0 || activeSquadPlayerNames == null) return;
            var squadNames = new HashSet<string>(StringComparer.Ordinal);
            foreach (var rawName in activeSquadPlayerNames)
            {
                string folded = FoldVietnamese(rawName);
                if (!string.IsNullOrWhiteSpace(folded)) squadNames.Add(folded);
            }
            if (squadNames.Count == 0) return;

            for (int i = 0; i < clauses.Count; i++)
            {
                var c = clauses[i];
                if (c == null || c.HasExplicitDirection) continue;
                string foldedPlayer = FoldVietnamese(c.PlayerName);
                if (!string.IsNullOrEmpty(foldedPlayer) && squadNames.Contains(foldedPlayer))
                {
                    c.Direction = "outgoing";
                }
            }
        }

        public static List<FinanceClauseItemData> MergeClauses(
            IReadOnlyList<FinanceClauseItemData> direct,
            IReadOnlyList<FinanceClauseItemData> fromEditor,
            int maxCount = MaxFinanceClauses)
        {
            var merged = new List<FinanceClauseItemData>();
            var indexByKey = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            Action<IReadOnlyList<FinanceClauseItemData>> addAll = list =>
            {
                if (list == null) return;
                for (int i = 0; i < list.Count; i++)
                {
                    var item = list[i];
                    if (item == null) continue;
                    string normPlayer = FoldVietnamese(item.PlayerName);
                    string normClub = FoldVietnamese(item.OtherClub);
                    string normType = FoldVietnamese(item.ClauseType);
                    string normDir = (item.Direction ?? "incoming").Trim().ToLowerInvariant();
                    if (string.IsNullOrEmpty(normPlayer) && string.IsNullOrEmpty(normClub) && string.IsNullOrEmpty(normType)
                        && item.Amount <= 0 && item.Percentage <= 0.0 && item.BuyoutValue <= 0)
                        continue;

                    string key = $"{normPlayer}|{normClub}|{normType}|{normDir}|{MiniJson.Num(item.Percentage)}|{MiniJson.Num(item.Amount)}";
                    if (indexByKey.TryGetValue(key, out int existingIdx))
                    {
                        var cur = merged[existingIdx];
                        if (string.IsNullOrEmpty(cur.PlayerRefKey) && !string.IsNullOrEmpty(item.PlayerRefKey))
                            cur.PlayerRefKey = item.PlayerRefKey;
                        if (cur.BuyoutValue <= 0 && item.BuyoutValue > 0)
                            cur.BuyoutValue = item.BuyoutValue;
                        if (string.IsNullOrEmpty(cur.ExpiryDate) && !string.IsNullOrEmpty(item.ExpiryDate))
                            cur.ExpiryDate = item.ExpiryDate;
                        if (string.IsNullOrEmpty(cur.Notes) && !string.IsNullOrEmpty(item.Notes))
                            cur.Notes = item.Notes;
                        continue;
                    }

                    indexByKey[key] = merged.Count;
                    merged.Add(item);
                }
            };

            addAll(direct);
            addAll(fromEditor);

            if (maxCount > 0 && merged.Count > maxCount)
                merged.RemoveRange(maxCount, merged.Count - maxCount);
            return merged;
        }

        public static List<FinanceDebtItemData> MergeDebts(
            IReadOnlyList<FinanceDebtItemData> existing,
            IReadOnlyList<FinanceDebtItemData> fromEditor,
            int maxCount = MaxFinanceDebts)
        {
            var merged = new List<FinanceDebtItemData>();
            var indexByKey = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            Action<IReadOnlyList<FinanceDebtItemData>> addAll = list =>
            {
                if (list == null) return;
                for (int i = 0; i < list.Count; i++)
                {
                    var item = list[i];
                    if (item == null) continue;
                    string normType = FoldVietnamese(item.Type);
                    string normSource = FoldVietnamese(item.Source);
                    if (string.IsNullOrEmpty(normType) && string.IsNullOrEmpty(normSource)
                        && item.RemainingAmount <= 0 && item.MonthlyPayment <= 0)
                        continue;

                    string key = $"{normType}|{normSource}|{MiniJson.Num(item.RemainingAmount)}|{MiniJson.Num(item.MonthlyPayment)}|{item.EndDate ?? ""}";
                    if (indexByKey.TryGetValue(key, out int existingIdx))
                    {
                        var cur = merged[existingIdx];
                        if (cur.InterestRate <= 0.0 && item.InterestRate > 0.0)
                            cur.InterestRate = item.InterestRate;
                        if (string.IsNullOrEmpty(cur.Notes) && !string.IsNullOrEmpty(item.Notes))
                            cur.Notes = item.Notes;
                        continue;
                    }

                    indexByKey[key] = merged.Count;
                    merged.Add(item);
                }
            };

            addAll(existing);
            addAll(fromEditor);

            merged.Sort((a, b) =>
            {
                int cmp = b.RemainingAmount.CompareTo(a.RemainingAmount);
                if (cmp != 0) return cmp;
                return b.MonthlyPayment.CompareTo(a.MonthlyPayment);
            });

            if (maxCount > 0 && merged.Count > maxCount)
                merged.RemoveRange(maxCount, merged.Count - maxCount);
            return merged;
        }

        public static long ComputeFallbackNetDebt(long currentNetDebt, IReadOnlyList<FinanceDebtItemData> debts)
        {
            if (currentNetDebt != 0 || debts == null || debts.Count == 0)
                return currentNetDebt;

            long total = 0;
            for (int i = 0; i < debts.Count; i++)
            {
                var d = debts[i];
                if (d == null || d.RemainingAmount <= 0) continue;
                if (long.MaxValue - total < d.RemainingAmount)
                {
                    total = long.MaxValue;
                    break;
                }
                total += d.RemainingAmount;
            }
            return total;
        }

        public static void AppendDebtsJson(StringBuilder sb, IReadOnlyList<FinanceDebtItemData> debts)
        {
            if (sb == null) return;
            sb.Append("[");
            if (debts != null)
            {
                int emitted = 0;
                for (int i = 0; i < debts.Count; i++)
                {
                    var d = debts[i];
                    if (d == null) continue;
                    if (emitted > 0) sb.Append(",");
                    emitted++;
                    sb.Append("{");
                    sb.Append($"\"type\":{MiniJson.Esc(d.Type ?? "")},");
                    sb.Append($"\"source\":{MiniJson.Esc(d.Source ?? "")},");
                    sb.Append($"\"remainingAmount\":{MiniJson.Num(d.RemainingAmount)},");
                    sb.Append($"\"monthlyPayment\":{MiniJson.Num(d.MonthlyPayment)},");
                    sb.Append($"\"interestRate\":{MiniJson.Num(d.InterestRate)},");
                    sb.Append($"\"endDate\":{MiniJson.Esc(d.EndDate ?? "")},");
                    sb.Append($"\"notes\":{MiniJson.Esc(d.Notes ?? "")}");
                    sb.Append("}");
                }
            }
            sb.Append("]");
        }

        public static string SerializeDebtsJson(IReadOnlyList<FinanceDebtItemData> debts)
        {
            var sb = new StringBuilder(256);
            AppendDebtsJson(sb, debts);
            return sb.ToString();
        }
    }

    internal sealed partial class BridgeController
    {
        // ==================== /api/club/finances (v6.0.3 Finance Radar, Wage Pyramid, Clauses & IGE Tables) ====================
        private const int MaxFinanceRosterPlayers = 60;
        private const int MaxFinanceSponsors = FinanceEditorTableHelper.MaxFinanceSponsors;
        private const int MaxFinanceClauses = FinanceEditorTableHelper.MaxFinanceClauses;
        private const int MaxFinanceDebts = FinanceEditorTableHelper.MaxFinanceDebts;
        private const int FinanceEditorTotalTimeoutMs = 1150;
        private const int MaxFinanceEditorSectionDepth = 4;
        private const int MaxFinanceEditorSectionFields = 64;
        private const int MaxFinanceEditorTables = 12;
        private const int MaxFinanceEditorRowsPerTable = 64;
        private const int MaxFinanceEditorColsPerTable = 16;

        private static readonly string[] FinanceClubProps = new[]
        {
            "Name", "UniqueId", "MainTeam", "Teams",
            "OverallBalance", "Balance", "BankBalance",
            "TransferBudget", "WageBudget", "RemainingWageBudget", "RemainingWageBudgetWithText",
            "TotalWages", "CurrentWageBill", "CurrentWageTotal", "WageTotal",
            "TransferRevenuePercentage", "TransferRevenuePercent",
            "NetDebt", "Debt", "LoanDebt",
            "SponsorshipIncome", "ClubSponsorshipIncomeList", "SponsorshipsData",
            "TotalSponsorshipIncomeThisSeason", "SponsorshipTotalValue", "SponsorshipValuePerSeason",
            "SummarySponsorsAmount", "SummaryNotableSponsor", "SponsorIncome",
            "Sponsors", "SponsorDeals",
            "TransferClausesAll", "TransferClausesIn", "TransferClausesOut",
            "TransferClauses", "ClubTransferClauses", "Clauses",
            "FfpStatus", "FfpProjection", "ProjectionBalance", "ProjectedBalance",
            "Reputation", "SugarDaddy"
        };

        private static readonly string[] FinancePlayerProps = new[]
        {
            "UniqueId", "FullName", "Name", "NameSortOrder", "Age",
            "PositionCombinedString", "NaturalPositionShortString", "Position",
            "PlayerCurrentAbility", "CurrentAbility",
            "PlayerPotentialAbility", "PotentialAbility",
            "ContextContractWeeklyWage", "WeeklyWage", "Wage",
            "ContractExpiryDate", "TransferValueRange", "FullContract",
            "PlayingTime", "AgreedPlayingTime", "SquadStatus", "PlayingTimeString"
        };

        private static readonly string[] FinanceContractProps = new[]
        {
            "EndDate", "EndDateShortText", "IsContractExpiringSoon",
            "AgreedPlayingTime", "PlayingTime", "SquadStatus", "WeeklyWage", "Wage"
        };

        private static readonly string[] FinanceSponsorProps = new[]
        {
            "Name", "SponsorName", "Title",
            "Category", "Type", "SponsorType",
            "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason",
            "EndDate", "ExpiryDate", "EndDateShortText"
        };

        private static readonly string[] FinanceClauseProps = new[]
        {
            "Id", "UniqueId",
            "Player", "Person", "PlayerName", "Name",
            "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName",
            "ClauseType", "Type", "Description", "ClauseDescription",
            "Percentage", "Percent", "SellOnPercentage",
            "Amount", "Fee", "Value",
            "BuyoutValue", "BuyoutPrice", "SellClauseValue",
            "Direction", "IsIncoming", "IsOwedToClub", "IsOutgoing",
            "ExpiryDate", "EndDate", "Notes", "Details"
        };

        private sealed class FinanceRosterItemData
        {
            public string RefKey = "";
            public long Uid;
            public string Name = "";
            public long Age;
            public string Position = "";
            public long Ca;
            public long Pa;
            public long WeeklyWage;
            public long AnnualWage;
            public string ContractExpiry = "";
            public int MonthsLeft = -1;
            public string ValueRange = "";
            public long EstimatedValueMax;
            public string PlayingTime = "";
            public string Tier = "rotation";
        }

        private sealed class FinanceEditorExtractResult
        {
            public readonly List<FinanceSponsorItemData> Sponsors = new List<FinanceSponsorItemData>();
            public readonly List<FinanceClauseItemData> Clauses = new List<FinanceClauseItemData>();
            public readonly List<FinanceDebtItemData> Debts = new List<FinanceDebtItemData>();
        }

        private sealed class FinanceEditorTableCandidate
        {
            public EditorFieldReference TableRef;
            public EditorReference EditorRef;
            public InteropReference OwnerRef;
            public string PersistentId = "";
            public string PathLabel = "";
            public string Name = "";
            public List<string> KnownColumns;
            public FinanceTableKind Kind = FinanceTableKind.Unknown;
        }

        private void HandleFinances(string clubRefKey, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> safeDone = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                {
                    try { onDone?.Invoke(json); } catch { }
                }
            };

            try
            {
                if (!EnsureSubsystems(out var err))
                {
                    safeDone(BuildFinanceErrorJson(err ?? "Subsystems not ready", ""));
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        EnsureGameDateIsoThen(gameDate =>
                        {
                            try
                            {
                                ResolveEntity("club", clubRefKey, (clubRef, rErr) =>
                                {
                                    try
                                    {
                                        if (clubRef == null)
                                        {
                                            safeDone(BuildFinanceErrorJson(rErr ?? "No active club found", gameDate ?? ""));
                                            return;
                                        }

                                        CaptureSaveGuid(clubRef);
                                        bool isManagedClub = string.IsNullOrWhiteSpace(clubRefKey);
                                        var clubProps = new List<string>(FinanceClubProps);

                                        BindObjPropsWithContext(clubRef, clubProps, 650, false, _cachedMgrRef, _cachedTeamRef, clubRef, (cVals, _) =>
                                        {
                                            try
                                            {
                                                ProcessClubFinances(clubRef, isManagedClub, gameDate ?? "", cVals, safeDone);
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog($"HandleFinances process error: {ex.Message}");
                                                safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                                            }
                                        });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleFinances resolve callback error: {ex.Message}");
                                        safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                                    }
                                });
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleFinances date callback error: {ex.Message}");
                                safeDone(BuildFinanceErrorJson(ex.Message, gameDate ?? ""));
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances context callback error: {ex.Message}");
                        safeDone(BuildFinanceErrorJson(ex.Message, ""));
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances error: {ex.Message}");
                safeDone(BuildFinanceErrorJson(ex.Message, ""));
            }
        }

        private void ProcessClubFinances(
            InteropReference clubRef,
            bool isManagedClub,
            string gameDate,
            Dictionary<string, TypedValue> cVals,
            Action<string> safeDone)
        {
            string clubName = TvToStrOrDyn(cVals.GetValueOrDefault("Name"));
            long clubUid = TvToLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;
            long reputation = TvToLongOrDyn(cVals.GetValueOrDefault("Reputation")) ?? 0;
            string sugarDaddy = TvToStrOrDyn(cVals.GetValueOrDefault("SugarDaddy"));

            long balance = FinFirstSignedMoney(cVals, "OverallBalance", "Balance", "BankBalance");
            long transferBudget = FinFirstSignedMoney(cVals, "TransferBudget");
            long wageBudget = FinFirstSignedMoney(cVals, "WageBudget");
            long clubWeeklyWages = FinFirstSignedMoney(cVals, "CurrentWageBill", "TotalWages", "CurrentWageTotal", "WageTotal");

            bool hasRemainingWage = FinTryFirstSignedMoney(
                cVals,
                out long wageBudgetRemaining,
                "RemainingWageBudget",
                "RemainingWageBudgetWithText");

            long transferRevenuePct = FinFirstLong(cVals, "TransferRevenuePercentage", "TransferRevenuePercent");
            if (transferRevenuePct < 0) transferRevenuePct = 0;
            if (transferRevenuePct > 100) transferRevenuePct = 100;

            long netDebt = FinFirstSignedMoney(cVals, "NetDebt", "Debt", "LoanDebt");
            string ffpStatus = TvToStrOrDyn(cVals.GetValueOrDefault("FfpStatus"));
            long ffpMargin = FinFirstSignedMoney(cVals, "FfpProjection");
            bool hasProjectedBalance = FinTryFirstSignedMoney(cVals, out long projectedBalance, "ProjectionBalance", "ProjectedBalance");
            if (!hasProjectedBalance) projectedBalance = balance;

            // Resolve MainTeam for wage roster
            InteropReference teamRef = null;
            try
            {
                teamRef = cVals.GetValueOrDefault("MainTeam")?.Get()?.TryCast<InteropReference>();
                if (teamRef == null)
                {
                    var teams = cVals.GetValueOrDefault("Teams")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                    if (teams != null && teams.Count > 0)
                        teamRef = teams[0]?.Get()?.TryCast<InteropReference>();
                }
            }
            catch { }
            if (teamRef == null && isManagedClub) teamRef = _cachedTeamRef;

            // Locate sponsor & clause collections (exact FM27 SI.Bindable names first)
            var sponsorListTv = FinFirstNonNullTv(
                cVals,
                "ClubSponsorshipIncomeList",
                "SponsorshipsData",
                "Sponsors",
                "SponsorDeals",
                "SponsorshipIncome");
            var clauseListTv = FinFirstNonNullTv(
                cVals,
                "TransferClausesAll",
                "TransferClausesIn",
                "TransferClausesOut",
                "TransferClauses",
                "ClubTransferClauses",
                "Clauses");
            long scalarSponsorshipIncome = 0;
            FinTryFirstSignedMoney(
                cVals,
                out scalarSponsorshipIncome,
                "TotalSponsorshipIncomeThisSeason",
                "SponsorshipValuePerSeason",
                "SummarySponsorsAmount",
                "SponsorshipTotalValue",
                "SponsorshipIncome",
                "SponsorIncome");

            List<FinanceSponsorItemData> sponsorsResult = new List<FinanceSponsorItemData>();
            List<FinanceClauseItemData> clausesResult = new List<FinanceClauseItemData>();
            List<FinanceRosterItemData> rosterResult = new List<FinanceRosterItemData>();
            FinanceEditorExtractResult editorTablesResult = null;

            int pendingBranches = 4;
            Action onBranchDone = () =>
            {
                if (Interlocked.Decrement(ref pendingBranches) == 0)
                {
                    try
                    {
                        var mergedSponsors = FinanceEditorTableHelper.MergeSponsors(
                            sponsorsResult,
                            editorTablesResult != null ? editorTablesResult.Sponsors : null,
                            MaxFinanceSponsors);
                        var mergedClauses = FinanceEditorTableHelper.MergeClauses(
                            clausesResult,
                            editorTablesResult != null ? editorTablesResult.Clauses : null,
                            MaxFinanceClauses);
                        if (rosterResult != null && rosterResult.Count > 0)
                        {
                            var activeNames = new List<string>(rosterResult.Count);
                            for (int i = 0; i < rosterResult.Count; i++)
                            {
                                if (!string.IsNullOrWhiteSpace(rosterResult[i]?.Name))
                                    activeNames.Add(rosterResult[i].Name);
                            }
                            FinanceEditorTableHelper.InferClauseDirectionsFromRoster(mergedClauses, activeNames);
                        }
                        var mergedDebts = FinanceEditorTableHelper.MergeDebts(
                            null,
                            editorTablesResult != null ? editorTablesResult.Debts : null,
                            MaxFinanceDebts);

                        if (mergedSponsors.Count == 0 && scalarSponsorshipIncome > 0)
                        {
                            mergedSponsors.Add(new FinanceSponsorItemData
                            {
                                Name = "Tổng thu tài trợ CLB",
                                Category = "Tài trợ",
                                AnnualAmount = scalarSponsorshipIncome,
                                EndDate = ""
                            });
                        }

                        long finalNetDebt = FinanceEditorTableHelper.ComputeFallbackNetDebt(netDebt, mergedDebts);

                        long rosterWeeklySum = 0;
                        for (int i = 0; i < rosterResult.Count; i++)
                            rosterWeeklySum += rosterResult[i].WeeklyWage;

                        long weeklyWageBill = clubWeeklyWages > 0 ? clubWeeklyWages : rosterWeeklySum;
                        long annualWageBill = weeklyWageBill * 52L;
                        long finalWageRemaining = hasRemainingWage
                            ? wageBudgetRemaining
                            : (wageBudget > 0 ? wageBudget - weeklyWageBill : 0);

                        AssignFinanceWageTiers(rosterResult);
                        rosterResult.Sort((a, b) =>
                        {
                            int cmp = b.WeeklyWage.CompareTo(a.WeeklyWage);
                            if (cmp != 0) return cmp;
                            return b.Ca.CompareTo(a.Ca);
                        });

                        string json = BuildFinanceSuccessJson(
                            clubName,
                            gameDate,
                            balance,
                            transferBudget,
                            wageBudget,
                            weeklyWageBill,
                            annualWageBill,
                            finalWageRemaining,
                            transferRevenuePct,
                            finalNetDebt,
                            ffpStatus,
                            ffpMargin,
                            projectedBalance,
                            reputation,
                            sugarDaddy,
                            mergedSponsors,
                            mergedClauses,
                            mergedDebts,
                            rosterResult);

                        safeDone(json);
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances finalize error: {ex.Message}");
                        safeDone(BuildFinanceErrorJson(ex.Message, gameDate));
                    }
                }
            };

            // Branch 1: Sponsors (direct ClubReference properties)
            ExtractSponsorsAsync(sponsorListTv, clubRef, teamRef, sponsors =>
            {
                if (sponsors != null) sponsorsResult = sponsors;
                onBranchDone();
            });

            // Branch 2: Transfer Clauses (direct ClubReference properties)
            ExtractClausesAsync(clauseListTv, clubRef, teamRef, clauses =>
            {
                if (clauses != null) clausesResult = clauses;
                onBranchDone();
            });

            // Branch 3: Main Team Wage Roster
            ExtractWageRosterAsync(teamRef, clubRef, gameDate, roster =>
            {
                if (roster != null) rosterResult = roster;
                onBranchDone();
            });

            // Branch 4: Real Finance IGE Tables fallback (Sponsors, Transfer Clauses, Debts & Loans)
            ExtractFinanceEditorTablesAsync(clubRef, clubUid, editorRes =>
            {
                if (editorRes != null) editorTablesResult = editorRes;
                onBranchDone();
            });
        }

        private bool TryPeekExistingClubFinanceTables(
            InteropReference clubRef,
            long clubUid,
            out EntitySession matchedSession,
            out List<FinanceEditorTableCandidate> candidates)
        {
            matchedSession = null;
            candidates = null;
            if (clubRef == null) return false;

            try
            {
                string uidKey = clubUid > 0 ? $"club:{MiniJson.Num(clubUid)}" : "";
                string pid = SafePersistentId(clubRef);
                string pidKey = !string.IsNullOrEmpty(pid) ? $"pid:{pid}" : "";

                EntitySession found = null;
                lock (_sessionLock)
                {
                    if (!string.IsNullOrEmpty(uidKey)
                        && _sessionByKey.TryGetValue(uidKey, out var node1)
                        && node1?.Value != null
                        && !node1.Value.IsDisposed)
                    {
                        found = node1.Value;
                    }
                    else if (!string.IsNullOrEmpty(pidKey)
                        && _sessionByKey.TryGetValue(pidKey, out var node2)
                        && node2?.Value != null
                        && !node2.Value.IsDisposed)
                    {
                        found = node2.Value;
                    }
                }

                if (found == null || found.IsDisposed) return false;

                var list = new List<FinanceEditorTableCandidate>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var kv in _tableMap)
                {
                    var tr = kv.Value;
                    if (tr == null || !ReferenceEquals(tr.OwnerSession, found) || tr.FieldRef == null)
                        continue;

                    var kind = FinanceEditorTableHelper.ClassifyTable(tr.PathLabel, tr.Name, tr.Columns);
                    if (kind == FinanceTableKind.Unknown) continue;

                    string dedupeKey = !string.IsNullOrEmpty(tr.FieldPersistentId)
                        ? $"pid:{tr.FieldPersistentId}"
                        : $"{tr.PathLabel}::{tr.Name}";
                    if (!seen.Add(dedupeKey)) continue;

                    list.Add(new FinanceEditorTableCandidate
                    {
                        TableRef = tr.FieldRef,
                        EditorRef = tr.EditorRef,
                        OwnerRef = tr.OwnerRef ?? clubRef,
                        PersistentId = tr.FieldPersistentId ?? "",
                        PathLabel = tr.PathLabel ?? "",
                        Name = tr.Name ?? "",
                        KnownColumns = tr.Columns != null ? new List<string>(tr.Columns) : null,
                        Kind = kind
                    });

                    if (list.Count >= MaxFinanceEditorTables) break;
                }

                if (list.Count > 0 && !found.IsDisposed)
                {
                    matchedSession = found;
                    candidates = list;
                    return true;
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances peek existing session error: {ex.Message}");
            }

            return false;
        }

        private void ExtractFinanceEditorTablesAsync(
            InteropReference clubRef,
            long clubUid,
            Action<FinanceEditorExtractResult> onDone)
        {
            if (clubRef == null || !EnsureSubsystems(out _))
            {
                onDone?.Invoke(new FinanceEditorExtractResult());
                return;
            }

            int startSaveGen = Volatile.Read(ref _saveGeneration);
            var transientScope = new BindingScope();
            var transientSession = new EntitySession(0, "", transientScope);
            var collectedSponsors = new ConcurrentBag<FinanceSponsorItemData>();
            var collectedClauses = new ConcurrentBag<FinanceClauseItemData>();
            var collectedDebts = new ConcurrentBag<FinanceDebtItemData>();

            int completed = 0;
            DelayedTask watchdog = null;
            EntitySession peekedSession = null;

            Func<bool> isAborted = () =>
                Volatile.Read(ref completed) != 0
                || transientScope.IsDisposed
                || transientSession.IsDisposed
                || Volatile.Read(ref _saveGeneration) != startSaveGen
                || (peekedSession != null && peekedSession.IsDisposed);

            Action finishOnce = () =>
            {
                if (Interlocked.Exchange(ref completed, 1) != 0) return;
                try
                {
                    var wd = Interlocked.Exchange(ref watchdog, null);
                    if (wd != null) wd.Cancelled = true;
                }
                catch { }

                var result = new FinanceEditorExtractResult();
                try
                {
                    foreach (var s in collectedSponsors)
                    {
                        if (s != null) result.Sponsors.Add(s);
                    }
                    foreach (var c in collectedClauses)
                    {
                        if (c != null) result.Clauses.Add(c);
                    }
                    foreach (var d in collectedDebts)
                    {
                        if (d != null) result.Debts.Add(d);
                    }
                }
                catch { }
                finally
                {
                    try { transientSession.Dispose(_bindings, null, null, null); } catch { }
                    try { transientScope.Dispose(_bindings); } catch { }
                }

                try { onDone?.Invoke(result); } catch { }
            };

            try
            {
                watchdog = RunDelayed(FinanceEditorTotalTimeoutMs, () =>
                {
                    if (Volatile.Read(ref completed) != 0) return;
                    Plugin.WriteLog($"HandleFinances IGE table fallback reached {FinanceEditorTotalTimeoutMs}ms budget; returning partial/collected results.");
                    finishOnce();
                });
                if (Volatile.Read(ref completed) != 0 && watchdog != null)
                    watchdog.Cancelled = true;

                // Fast path: read-only peek of an already-live club Editor session (never mutates/evicts/disposes it!)
                if (TryPeekExistingClubFinanceTables(clubRef, clubUid, out var existingSess, out var peekedTables)
                    && peekedTables != null && peekedTables.Count > 0)
                {
                    peekedSession = existingSess;
                    ExtractRowsFromFinanceTablesAsync(
                        peekedTables,
                        transientSession,
                        transientScope,
                        collectedSponsors,
                        collectedClauses,
                        collectedDebts,
                        isAborted,
                        finishOnce);
                    return;
                }

                // Do not contend with an active /api/entity load firing EventFmxRefreshIgeProperties
                if (_entityLoadBusy)
                {
                    finishOnce();
                    return;
                }

                // Cold path: transiently bind clubRef.Editor in transientScope, refresh IGE, walk Sections (depth <= 4), and dispose immediately
                BindObjProps(clubRef, new List<string> { "Editor" }, 220, true, (edVals, _) =>
                {
                    if (isAborted())
                    {
                        finishOnce();
                        return;
                    }

                    try
                    {
                        EditorReference editorRef = null;
                        try
                        {
                            editorRef = edVals.TryGetValue("Editor", out var edTv)
                                ? edTv?.Get()?.TryCast<EditorReference>()
                                : null;
                        }
                        catch { }

                        if (editorRef == null)
                        {
                            finishOnce();
                            return;
                        }

                        try
                        {
                            _interop.SendEvent((uint)InteropEventIDs.EventFmxRefreshIgeProperties, editorRef, TypedValue.Create((uint)EditorMode.AllSections));
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"HandleFinances RefreshIgeProperties warning: {ex.Message}");
                        }

                        RunDelayed(140, () =>
                        {
                            if (isAborted())
                            {
                                finishOnce();
                                return;
                            }

                            try
                            {
                                BindObjProps(editorRef, new List<string> { "Sections" }, 240, true, (secVals, __) =>
                                {
                                    if (isAborted())
                                    {
                                        finishOnce();
                                        return;
                                    }

                                    try
                                    {
                                        var topSections = secVals.TryGetValue("Sections", out var stv)
                                            ? ExtractRefList(stv)
                                            : new List<EditorFieldReference>();

                                        if (topSections.Count == 0)
                                        {
                                            finishOnce();
                                            return;
                                        }

                                        var discoveredBag = new ConcurrentBag<FinanceEditorTableCandidate>();
                                        WalkFinanceSectionsAsync(
                                            topSections,
                                            editorRef,
                                            clubRef,
                                            transientScope,
                                            "",
                                            0,
                                            MaxFinanceEditorSectionDepth,
                                            new HashSet<string>(StringComparer.Ordinal),
                                            discoveredBag,
                                            isAborted,
                                            () =>
                                            {
                                                if (isAborted())
                                                {
                                                    finishOnce();
                                                    return;
                                                }

                                                try
                                                {
                                                    var deduped = new List<FinanceEditorTableCandidate>();
                                                    var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                                                    foreach (var cand in discoveredBag)
                                                    {
                                                        if (cand == null || cand.TableRef == null) continue;
                                                        string dk = !string.IsNullOrEmpty(cand.PersistentId)
                                                            ? $"pid:{cand.PersistentId}"
                                                            : $"{cand.PathLabel}::{cand.Name}";
                                                        if (!seen.Add(dk)) continue;
                                                        deduped.Add(cand);
                                                        if (deduped.Count >= MaxFinanceEditorTables) break;
                                                    }

                                                    if (deduped.Count == 0)
                                                    {
                                                        finishOnce();
                                                        return;
                                                    }

                                                    ExtractRowsFromFinanceTablesAsync(
                                                        deduped,
                                                        transientSession,
                                                        transientScope,
                                                        collectedSponsors,
                                                        collectedClauses,
                                                        collectedDebts,
                                                        isAborted,
                                                        finishOnce);
                                                }
                                                catch (Exception ex)
                                                {
                                                    Plugin.WriteLog($"HandleFinances IGE table dispatch error: {ex.Message}");
                                                    finishOnce();
                                                }
                                            });
                                    }
                                    catch (Exception ex)
                                    {
                                        Plugin.WriteLog($"HandleFinances IGE sections error: {ex.Message}");
                                        finishOnce();
                                    }
                                }, transientScope, 40);
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog($"HandleFinances IGE delayed error: {ex.Message}");
                                finishOnce();
                            }
                        });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances IGE editor bind error: {ex.Message}");
                        finishOnce();
                    }
                }, transientScope, 25);
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances IGE fallback setup error: {ex.Message}");
                finishOnce();
            }
        }

        private void WalkFinanceSectionsAsync(
            List<EditorFieldReference> sections,
            EditorReference editorRef,
            InteropReference ownerRef,
            BindingScope scope,
            string pathPrefix,
            int depth,
            int maxDepth,
            HashSet<string> ancestorSectionIds,
            ConcurrentBag<FinanceEditorTableCandidate> tablesBag,
            Func<bool> isAborted,
            Action onDone)
        {
            if (sections == null || sections.Count == 0 || isAborted() || scope == null || scope.IsDisposed)
            {
                onDone();
                return;
            }

            var toWalk = new List<(EditorFieldReference secRef, string spid)>(sections.Count);
            for (int i = 0; i < sections.Count; i++)
            {
                var sr = sections[i];
                if (sr == null) continue;
                string spid = SafePersistentId(sr);
                if (!string.IsNullOrEmpty(spid) && ancestorSectionIds.Contains(spid)) continue;
                toWalk.Add((sr, spid));
            }

            if (toWalk.Count == 0)
            {
                onDone();
                return;
            }

            int rem = toWalk.Count;
            Action sectionDone = () =>
            {
                if (Interlocked.Decrement(ref rem) == 0) onDone();
            };

            var secProps = new List<string> { "Name", "Fields", "Sections", "SegmentedSections", "EditorSection", "Type" };
            var fieldMetaProps = new List<string> { "Name", "Type", "EditorSection" };

            for (int i = 0; i < toWalk.Count; i++)
            {
                var secRef = toWalk[i].secRef;
                string spid = toWalk[i].spid;
                try
                {
                    BindObjProps(secRef, secProps, 200, true, (vals, _) =>
                    {
                        bool delegated = false;
                        try
                        {
                            if (isAborted() || scope.IsDisposed) return;

                            int? secEditorMode = TvToEditorMode(vals.GetValueOrDefault("EditorSection"));
                            var secTypeTv = vals.GetValueOrDefault("Type");
                            int? secFieldType = KitTableExclusionHelper.ParseFieldType(TvToLong(secTypeTv), TvToStr(secTypeTv));
                            if (KitTableExclusionHelper.IsExcludedKitField(secFieldType, secEditorMode))
                                return;

                            string secName = TvToStr(vals.GetValueOrDefault("Name"));
                            string curPath = string.IsNullOrEmpty(pathPrefix)
                                ? secName
                                : (string.IsNullOrEmpty(secName) ? pathPrefix : $"{pathPrefix} > {secName}");

                            // Section itself is an editable IGE list table (Type == 2)
                            if (secFieldType == KitTableExclusionHelper.FieldTypeList)
                            {
                                if (KitTableExclusionHelper.IsEditableTableField(secFieldType, secEditorMode, pathPrefix, secName)
                                    && FinanceEditorTableHelper.CouldBeFinanceTableCandidate(curPath, secName))
                                {
                                    tablesBag.Add(new FinanceEditorTableCandidate
                                    {
                                        TableRef = secRef,
                                        EditorRef = editorRef,
                                        OwnerRef = ownerRef,
                                        PersistentId = spid,
                                        PathLabel = curPath,
                                        Name = !string.IsNullOrEmpty(secName) ? secName : curPath,
                                        Kind = FinanceEditorTableHelper.ClassifyTable(curPath, secName, null)
                                    });
                                }
                                return;
                            }

                            var fields = vals.TryGetValue("Fields", out var ftv) ? ExtractRefList(ftv) : new List<EditorFieldReference>();
                            var subSecs = vals.TryGetValue("Sections", out var stv) ? ExtractRefList(stv) : new List<EditorFieldReference>();
                            var segSecs = vals.TryGetValue("SegmentedSections", out var sgtv) ? ExtractRefList(sgtv) : new List<EditorFieldReference>();

                            var children = new List<EditorFieldReference>(subSecs.Count + segSecs.Count);
                            children.AddRange(subSecs);
                            children.AddRange(segSecs);

                            bool skipLeafFieldScan = FinanceEditorTableHelper.IsDefinitelyNonFinanceSection(curPath, secName);
                            int fieldCount = skipLeafFieldScan ? 0 : Math.Min(fields.Count, MaxFinanceEditorSectionFields);

                            bool doFields = fieldCount > 0;
                            bool doChildren = children.Count > 0 && depth < maxDepth;
                            int branches = (doFields ? 1 : 0) + (doChildren ? 1 : 0);
                            if (branches == 0) return;

                            delegated = true;
                            Action branchDone = () =>
                            {
                                if (Interlocked.Decrement(ref branches) == 0) sectionDone();
                            };

                            if (doFields)
                            {
                                int fRem = fieldCount;
                                Action fieldDone = () =>
                                {
                                    if (Interlocked.Decrement(ref fRem) == 0) branchDone();
                                };

                                for (int j = 0; j < fieldCount; j++)
                                {
                                    var fRef = fields[j];
                                    if (fRef == null)
                                    {
                                        fieldDone();
                                        continue;
                                    }
                                    string fPid = SafePersistentId(fRef);
                                    try
                                    {
                                        BindObjProps(fRef, fieldMetaProps, 160, false, (fVals, __) =>
                                        {
                                            try
                                            {
                                                if (!isAborted())
                                                {
                                                    int? fEdMode = TvToEditorMode(fVals.GetValueOrDefault("EditorSection")) ?? secEditorMode;
                                                    var fTypeTv = fVals.GetValueOrDefault("Type");
                                                    int? fType = KitTableExclusionHelper.ParseFieldType(TvToLong(fTypeTv), TvToStr(fTypeTv));
                                                    if (fType == KitTableExclusionHelper.FieldTypeList)
                                                    {
                                                        string fName = TvToStr(fVals.GetValueOrDefault("Name"));
                                                        if (KitTableExclusionHelper.IsEditableTableField(fType, fEdMode, curPath, fName)
                                                            && FinanceEditorTableHelper.CouldBeFinanceTableCandidate(curPath, fName))
                                                        {
                                                            tablesBag.Add(new FinanceEditorTableCandidate
                                                            {
                                                                TableRef = fRef,
                                                                EditorRef = editorRef,
                                                                OwnerRef = ownerRef,
                                                                PersistentId = fPid,
                                                                PathLabel = curPath,
                                                                Name = !string.IsNullOrEmpty(fName) ? fName : curPath,
                                                                Kind = FinanceEditorTableHelper.ClassifyTable(curPath, fName, null)
                                                            });
                                                        }
                                                    }
                                                }
                                            }
                                            catch { }
                                            finally
                                            {
                                                fieldDone();
                                            }
                                        }, null, 20);
                                    }
                                    catch
                                    {
                                        fieldDone();
                                    }
                                }
                            }

                            if (doChildren)
                            {
                                var childAncestors = new HashSet<string>(ancestorSectionIds, StringComparer.Ordinal);
                                if (!string.IsNullOrEmpty(spid)) childAncestors.Add(spid);
                                try
                                {
                                    WalkFinanceSectionsAsync(
                                        children,
                                        editorRef,
                                        ownerRef,
                                        scope,
                                        curPath,
                                        depth + 1,
                                        maxDepth,
                                        childAncestors,
                                        tablesBag,
                                        isAborted,
                                        branchDone);
                                }
                                catch
                                {
                                    branchDone();
                                }
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"WalkFinanceSectionsAsync section error: {ex.Message}");
                        }
                        finally
                        {
                            if (!delegated) sectionDone();
                        }
                    }, scope, 25);
                }
                catch
                {
                    sectionDone();
                }
            }
        }

        private void ExtractRowsFromFinanceTablesAsync(
            List<FinanceEditorTableCandidate> candidates,
            EntitySession transientSession,
            BindingScope transientScope,
            ConcurrentBag<FinanceSponsorItemData> sponsorsBag,
            ConcurrentBag<FinanceClauseItemData> clausesBag,
            ConcurrentBag<FinanceDebtItemData> debtsBag,
            Func<bool> isAborted,
            Action onDone)
        {
            if (candidates == null || candidates.Count == 0 || isAborted())
            {
                onDone();
                return;
            }

            int tRem = candidates.Count;
            Action tableDone = () =>
            {
                if (Interlocked.Decrement(ref tRem) == 0) onDone();
            };

            var tableProps = new List<string> { "Columns", "Rows" };
            var colProps = new List<string> { "Name" };
            var rowProps = new List<string> { "RowName", "RowString", "RowRecord", "Fields" };

            for (int ti = 0; ti < candidates.Count; ti++)
            {
                var cand = candidates[ti];
                if (cand == null || cand.TableRef == null || isAborted())
                {
                    tableDone();
                    continue;
                }

                try
                {
                    BindObjProps(cand.TableRef, tableProps, 220, true, (tVals, _) =>
                    {
                        bool delegatedTable = false;
                        try
                        {
                            if (isAborted() || transientScope.IsDisposed) return;

                            var colRefs = tVals.TryGetValue("Columns", out var ctv) ? ExtractRefList(ctv) : new List<EditorFieldReference>();
                            var rowRefs = tVals.TryGetValue("Rows", out var rtv) ? ExtractRefList(rtv) : new List<EditorFieldReference>();
                            if (rowRefs.Count == 0) return;

                            int colCount = Math.Min(colRefs.Count, MaxFinanceEditorColsPerTable);
                            int rowCount = Math.Min(rowRefs.Count, MaxFinanceEditorRowsPerTable);

                            Action<List<string>> processRowsWithColumns = resolvedCols =>
                            {
                                var finalKind = FinanceEditorTableHelper.ClassifyTable(cand.PathLabel, cand.Name, resolvedCols);

                                if (finalKind == FinanceTableKind.Unknown || isAborted() || transientScope.IsDisposed)
                                {
                                    tableDone();
                                    return;
                                }

                                string tableHint = $"{cand.PathLabel} {cand.Name}";
                                int rRem = rowCount;
                                Action rowDone = () =>
                                {
                                    if (Interlocked.Decrement(ref rRem) == 0) tableDone();
                                };

                                for (int ri = 0; ri < rowCount; ri++)
                                {
                                    int rIdx = ri;
                                    var rowRef = rowRefs[ri];
                                    if (rowRef == null || isAborted())
                                    {
                                        rowDone();
                                        continue;
                                    }

                                    try
                                    {
                                        BindObjProps(rowRef, rowProps, 200, true, (rv, __) =>
                                        {
                                            bool delegatedCells = false;
                                            try
                                            {
                                                if (isAborted() || transientScope.IsDisposed) return;

                                                string rowName = TvToStr(rv.GetValueOrDefault("RowName"));
                                                string rowString = TvToStr(rv.GetValueOrDefault("RowString"));
                                                string playerRefKey = "";

                                                if (finalKind == FinanceTableKind.Clause)
                                                {
                                                    try
                                                    {
                                                        var rowRecRef = rv.GetValueOrDefault("RowRecord")?.Get()?.TryCast<InteropReference>();
                                                        if (rowRecRef != null)
                                                        {
                                                            CaptureSaveGuid(rowRecRef);
                                                            int dbIdx = ExtractCategoryDbIndex(rowRecRef, EntityCategory.Person);
                                                            if (dbIdx >= 0)
                                                            {
                                                                playerRefKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, dbIdx, null);
                                                                if (!string.IsNullOrEmpty(playerRefKey))
                                                                    CacheEntity(playerRefKey, rowRecRef);
                                                            }
                                                        }
                                                    }
                                                    catch { }
                                                }

                                                var cellRefs = rv.TryGetValue("Fields", out var cftv)
                                                    ? ExtractRefList(cftv)
                                                    : new List<EditorFieldReference>();

                                                Action<List<(string cellName, string cellValue)>> finalizeRow = cellPairs =>
                                                {
                                                    try
                                                    {
                                                        var rowDict = FinanceEditorTableHelper.BuildRowDictionary(resolvedCols, cellPairs);
                                                        if (finalKind == FinanceTableKind.Sponsor)
                                                        {
                                                            var sponsor = FinanceEditorTableHelper.ParseSponsorRow(rowDict, rowName, rowString);
                                                            if (sponsor != null) sponsorsBag.Add(sponsor);
                                                        }
                                                        else if (finalKind == FinanceTableKind.Clause)
                                                        {
                                                            var clause = FinanceEditorTableHelper.ParseClauseRow(rowDict, rIdx, rowName, rowString, playerRefKey, tableHint);
                                                            if (clause != null) clausesBag.Add(clause);
                                                        }
                                                        else if (finalKind == FinanceTableKind.Debt)
                                                        {
                                                            var debt = FinanceEditorTableHelper.ParseDebtRow(rowDict, rowName, rowString);
                                                            if (debt != null) debtsBag.Add(debt);
                                                        }
                                                    }
                                                    catch { }
                                                };

                                                int cellCount = Math.Min(cellRefs.Count, MaxFinanceEditorColsPerTable);
                                                if (cellCount == 0)
                                                {
                                                    finalizeRow(new List<(string, string)>());
                                                    return;
                                                }

                                                delegatedCells = true;
                                                var orderedSlots = new (string cellName, string cellValue)[cellCount];
                                                int cRem = cellCount;
                                                Action cellSlotDone = () =>
                                                {
                                                    if (Interlocked.Decrement(ref cRem) == 0)
                                                    {
                                                        if (!isAborted())
                                                        {
                                                            var pairs = new List<(string, string)>(cellCount);
                                                            for (int k = 0; k < orderedSlots.Length; k++)
                                                                pairs.Add(orderedSlots[k]);
                                                            finalizeRow(pairs);
                                                        }
                                                        rowDone();
                                                    }
                                                };

                                                for (int ci = 0; ci < cellCount; ci++)
                                                {
                                                    int slot = ci;
                                                    var cellRef = cellRefs[ci];
                                                    if (cellRef == null || isAborted())
                                                    {
                                                        orderedSlots[slot] = ("", "");
                                                        cellSlotDone();
                                                        continue;
                                                    }

                                                    string cellPid = SafePersistentId(cellRef);
                                                    var singleBag = new ConcurrentBag<FieldRecord>();
                                                    try
                                                    {
                                                        BindLeafField(
                                                            cellRef,
                                                            cand.EditorRef,
                                                            cand.OwnerRef,
                                                            transientSession,
                                                            "Sections",
                                                            cand.PathLabel,
                                                            cellPid,
                                                            null,
                                                            singleBag,
                                                            null,
                                                            isAborted,
                                                            () =>
                                                            {
                                                                try
                                                                {
                                                                    if (singleBag.TryTake(out var rec) && rec != null)
                                                                    {
                                                                        orderedSlots[slot] = (rec.Name ?? "", ExtractFinanceCellText(rec));
                                                                    }
                                                                    else
                                                                    {
                                                                        orderedSlots[slot] = ("", "");
                                                                    }
                                                                }
                                                                catch
                                                                {
                                                                    orderedSlots[slot] = ("", "");
                                                                }
                                                                finally
                                                                {
                                                                    cellSlotDone();
                                                                }
                                                            },
                                                            transientScope);
                                                    }
                                                    catch
                                                    {
                                                        orderedSlots[slot] = ("", "");
                                                        cellSlotDone();
                                                    }
                                                }
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog($"HandleFinances IGE row[{rIdx}] error: {ex.Message}");
                                            }
                                            finally
                                            {
                                                if (!delegatedCells) rowDone();
                                            }
                                        }, transientScope, 25);
                                    }
                                    catch
                                    {
                                        rowDone();
                                    }
                                }
                            };

                            if (cand.KnownColumns != null && cand.KnownColumns.Count > 0)
                            {
                                delegatedTable = true;
                                processRowsWithColumns(cand.KnownColumns);
                                return;
                            }

                            if (colCount == 0)
                            {
                                delegatedTable = true;
                                processRowsWithColumns(new List<string>());
                                return;
                            }

                            delegatedTable = true;
                            var colNames = new string[colCount];
                            int colRem = colCount;
                            for (int ci = 0; ci < colCount; ci++)
                            {
                                int cSlot = ci;
                                var cRef = colRefs[ci];
                                if (cRef == null)
                                {
                                    if (Interlocked.Decrement(ref colRem) == 0)
                                        processRowsWithColumns(BuildResolvedColumnList(colNames, cand.KnownColumns));
                                    continue;
                                }
                                try
                                {
                                    BindObjProps(cRef, colProps, 140, false, (cv, __) =>
                                    {
                                        try { colNames[cSlot] = TvToStr(cv.GetValueOrDefault("Name")); } catch { }
                                        finally
                                        {
                                            if (Interlocked.Decrement(ref colRem) == 0)
                                                processRowsWithColumns(BuildResolvedColumnList(colNames, cand.KnownColumns));
                                        }
                                    }, null, 20);
                                }
                                catch
                                {
                                    if (Interlocked.Decrement(ref colRem) == 0)
                                        processRowsWithColumns(BuildResolvedColumnList(colNames, cand.KnownColumns));
                                }
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog($"HandleFinances IGE table('{cand.Name}') error: {ex.Message}");
                        }
                        finally
                        {
                            if (!delegatedTable) tableDone();
                        }
                    }, transientScope, 25);
                }
                catch
                {
                    tableDone();
                }
            }
        }

        private static List<string> BuildResolvedColumnList(string[] boundColNames, List<string> knownColumns)
        {
            var list = new List<string>();
            if (boundColNames != null)
            {
                bool anyNonEmpty = false;
                for (int i = 0; i < boundColNames.Length; i++)
                {
                    string s = boundColNames[i] ?? "";
                    if (!string.IsNullOrWhiteSpace(s)) anyNonEmpty = true;
                    list.Add(s);
                }
                if (anyNonEmpty) return list;
                list.Clear();
            }
            if (knownColumns != null && knownColumns.Count > 0)
                list.AddRange(knownColumns);
            return list;
        }

        private static string ExtractFinanceCellText(FieldRecord rec)
        {
            if (rec == null) return "";
            string val = DynamicValueHelper.SanitizeText(rec.Value);
            string disp = DynamicValueHelper.SanitizeText(rec.DisplayValue);

            if (string.Equals(rec.Kind, "date", StringComparison.Ordinal))
                return !string.IsNullOrEmpty(val) ? val : disp;

            if (string.Equals(rec.Kind, "dbrecord", StringComparison.Ordinal))
                return val;

            if (string.Equals(rec.Kind, "cash", StringComparison.Ordinal))
            {
                if (!string.IsNullOrEmpty(val)
                    && long.TryParse(val, NumberStyles.Integer | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out long exactCash)
                    && exactCash > 0)
                {
                    // Prefer full-precision raw cash integer when DisplayValue is just a compact currency string
                    if (string.IsNullOrEmpty(disp) || FinanceEditorTableHelper.ParseMoneyAmount(disp) > 0)
                        return val;
                }
                return !string.IsNullOrEmpty(disp) ? disp : val;
            }

            if (!string.IsNullOrEmpty(disp) && !string.Equals(disp, "None", StringComparison.OrdinalIgnoreCase))
                return disp;

            return val;
        }

        private void ExtractSponsorsAsync(
            TypedValue listTv,
            InteropReference clubRef,
            InteropReference teamRef,
            Action<List<FinanceSponsorItemData>> onDone)
        {
            var output = new List<FinanceSponsorItemData>();
            try
            {
                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                if (listTv != null && !listTv.IsNull)
                {
                    try { list = listTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                }

                if (list == null || list.Count == 0)
                {
                    onDone(output);
                    return;
                }

                int count = list.Count > MaxFinanceSponsors ? MaxFinanceSponsors : list.Count;
                var slots = new FinanceSponsorItemData[count];
                int rem = count;
                var sProps = new List<string>(FinanceSponsorProps);

                Action finishOne = () =>
                {
                    if (Interlocked.Decrement(ref rem) == 0)
                    {
                        for (int k = 0; k < slots.Length; k++)
                        {
                            if (slots[k] != null) output.Add(slots[k]);
                        }
                        onDone(output);
                    }
                };

                for (int i = 0; i < count; i++)
                {
                    int idx = i;
                    TypedValue elem = null;
                    try { elem = list[i]; } catch { }

                    if (elem == null || elem.IsNull)
                    {
                        finishOne();
                        continue;
                    }

                    DynamicReference dynRef = null;
                    InteropReference iref = null;
                    try { dynRef = elem.Get()?.TryCast<DynamicReference>(); } catch { }
                    if (dynRef == null)
                    {
                        try { iref = elem.Get()?.TryCast<InteropReference>(); } catch { }
                    }

                    if (dynRef != null)
                    {
                        try
                        {
                            var item = ParseSponsorFromDyn(dynRef);
                            if (item != null) slots[idx] = item;
                        }
                        catch { }
                        finishOne();
                    }
                    else if (iref != null)
                    {
                        BindObjPropsWithContext(iref, sProps, 280, false, _cachedMgrRef, teamRef, clubRef, (sv, _) =>
                        {
                            try
                            {
                                var item = ParseSponsorFromDict(sv);
                                if (item != null) slots[idx] = item;
                            }
                            catch { }
                            finishOne();
                        });
                    }
                    else
                    {
                        string raw = TvToStr(elem);
                        if (!string.IsNullOrWhiteSpace(raw))
                        {
                            long amt = ClubAuditHelper.ParseMoneyValue(raw);
                            slots[idx] = new FinanceSponsorItemData
                            {
                                Name = raw,
                                Category = "Tài trợ",
                                AnnualAmount = amt,
                                EndDate = ""
                            };
                        }
                        finishOne();
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances sponsors error: {ex.Message}");
                onDone(output);
            }
        }

        private void ExtractClausesAsync(
            TypedValue listTv,
            InteropReference clubRef,
            InteropReference teamRef,
            Action<List<FinanceClauseItemData>> onDone)
        {
            var output = new List<FinanceClauseItemData>();
            try
            {
                Il2CppSystem.Collections.Generic.List<TypedValue> list = null;
                if (listTv != null && !listTv.IsNull)
                {
                    try { list = listTv.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>(); } catch { }
                }

                if (list == null || list.Count == 0)
                {
                    onDone(output);
                    return;
                }

                int count = list.Count > MaxFinanceClauses ? MaxFinanceClauses : list.Count;
                var slots = new FinanceClauseItemData[count];
                int rem = count;
                var clProps = new List<string>(FinanceClauseProps);

                Action finishOne = () =>
                {
                    if (Interlocked.Decrement(ref rem) == 0)
                    {
                        for (int k = 0; k < slots.Length; k++)
                        {
                            if (slots[k] != null) output.Add(slots[k]);
                        }
                        onDone(output);
                    }
                };

                for (int i = 0; i < count; i++)
                {
                    int idx = i;
                    TypedValue elem = null;
                    try { elem = list[i]; } catch { }

                    if (elem == null || elem.IsNull)
                    {
                        finishOne();
                        continue;
                    }

                    DynamicReference dynRef = null;
                    InteropReference iref = null;
                    try { dynRef = elem.Get()?.TryCast<DynamicReference>(); } catch { }
                    if (dynRef == null)
                    {
                        try { iref = elem.Get()?.TryCast<InteropReference>(); } catch { }
                    }

                    if (dynRef != null)
                    {
                        try
                        {
                            var item = ParseClauseFromDyn(dynRef, idx);
                            if (item != null) slots[idx] = item;
                        }
                        catch { }
                        finishOne();
                    }
                    else if (iref != null)
                    {
                        BindObjPropsWithContext(iref, clProps, 300, false, _cachedMgrRef, teamRef, clubRef, (cv, _) =>
                        {
                            try
                            {
                                var item = ParseClauseFromDict(cv, idx);
                                if (item != null) slots[idx] = item;
                            }
                            catch { }
                            finishOne();
                        });
                    }
                    else
                    {
                        finishOne();
                    }
                }
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances clauses error: {ex.Message}");
                onDone(output);
            }
        }

        private void ExtractWageRosterAsync(
            InteropReference teamRef,
            InteropReference clubRef,
            string gameDate,
            Action<List<FinanceRosterItemData>> onDone)
        {
            var output = new List<FinanceRosterItemData>();
            if (teamRef == null)
            {
                onDone(output);
                return;
            }

            try
            {
                BindObjPropsWithContext(teamRef, new List<string> { "Players" }, 550, false, _cachedMgrRef, teamRef, clubRef, (tVals, _) =>
                {
                    try
                    {
                        var list = tVals.GetValueOrDefault("Players")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        int rawCount = list != null ? list.Count : 0;
                        int count = rawCount > MaxFinanceRosterPlayers ? MaxFinanceRosterPlayers : rawCount;
                        if (count <= 0)
                        {
                            onDone(output);
                            return;
                        }

                        var slots = new FinanceRosterItemData[count];
                        int rem = count;
                        var pProps = new List<string>(FinancePlayerProps);
                        var cProps = new List<string>(FinanceContractProps);

                        Action finishPlayer = () =>
                        {
                            if (Interlocked.Decrement(ref rem) == 0)
                            {
                                for (int k = 0; k < slots.Length; k++)
                                {
                                    if (slots[k] != null) output.Add(slots[k]);
                                }
                                onDone(output);
                            }
                        };

                        for (int i = 0; i < count; i++)
                        {
                            int idx = i;
                            InteropReference pref = null;
                            try { pref = list[i]?.Get()?.TryCast<InteropReference>(); } catch { }
                            if (pref == null)
                            {
                                finishPlayer();
                                continue;
                            }

                            CaptureSaveGuid(pref);

                            BindObjPropsWithContext(pref, pProps, 520, false, _cachedMgrRef, teamRef, clubRef, (vals, __) =>
                            {
                                try
                                {
                                    long uid = TvToLong(vals.GetValueOrDefault("UniqueId")) ?? 0;
                                    int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"fin_{MiniJson.Num(idx)}");
                                    CacheEntity(refKey, pref);
                                    if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                    string name = FinFirstStr(vals, "FullName", "Name", "NameSortOrder");
                                    long age = TvToLong(vals.GetValueOrDefault("Age")) ?? 0;
                                    string pos = FinFirstStr(vals, "PositionCombinedString", "NaturalPositionShortString", "Position");

                                    long ca = FinFirstLong(vals, "PlayerCurrentAbility", "CurrentAbility");
                                    long pa = FinFirstLong(vals, "PlayerPotentialAbility", "PotentialAbility");
                                    long weeklyWage = FinFirstPositiveMoney(vals, "ContextContractWeeklyWage", "WeeklyWage", "Wage");

                                    var tvrTv = vals.GetValueOrDefault("TransferValueRange");
                                    string valueRange = TvToTransferValueRange(tvrTv);
                                    long estValueMax = TvToTransferValueMax(tvrTv, valueRange);

                                    string directExpiry = FinNormalizeDateString(FormatDateOrStr(vals.GetValueOrDefault("ContractExpiryDate")));
                                    string playingTime = FinFirstStr(vals, "PlayingTimeString", "AgreedPlayingTime", "PlayingTime", "SquadStatus");

                                    InteropReference contractRef = null;
                                    try { contractRef = vals.GetValueOrDefault("FullContract")?.Get()?.TryCast<InteropReference>(); } catch { }

                                    Action<string, int, long, string> emitPlayer = (expiry, monthsLeft, resolvedWage, resolvedPt) =>
                                    {
                                        long finalWage = resolvedWage > 0 ? resolvedWage : weeklyWage;
                                        slots[idx] = new FinanceRosterItemData
                                        {
                                            RefKey = refKey,
                                            Uid = uid,
                                            Name = name,
                                            Age = age,
                                            Position = pos,
                                            Ca = ca,
                                            Pa = pa,
                                            WeeklyWage = finalWage,
                                            AnnualWage = finalWage * 52L,
                                            ContractExpiry = expiry ?? "",
                                            MonthsLeft = monthsLeft,
                                            ValueRange = valueRange ?? "",
                                            EstimatedValueMax = estValueMax,
                                            PlayingTime = resolvedPt ?? ""
                                        };
                                        finishPlayer();
                                    };

                                    if (contractRef != null)
                                    {
                                        BindObjPropsWithContext(contractRef, cProps, 260, false, _cachedMgrRef, teamRef, clubRef, (cv, ___) =>
                                        {
                                            string expiry = directExpiry;
                                            int monthsLeft = -1;
                                            long contractWage = weeklyWage;
                                            string pt = playingTime;

                                            try
                                            {
                                                string endRaw = FormatDateOrStr(cv.GetValueOrDefault("EndDate"));
                                                string shortText = TvToStrOrDyn(cv.GetValueOrDefault("EndDateShortText"));
                                                string parsed = FinNormalizeDateString(endRaw);
                                                if (string.IsNullOrEmpty(parsed)) parsed = FinNormalizeDateString(shortText);
                                                if (!string.IsNullOrEmpty(parsed)) expiry = parsed;
                                                else if (string.IsNullOrEmpty(expiry)) expiry = !string.IsNullOrEmpty(shortText) ? shortText : endRaw;

                                                bool expSoon = TvToBool(cv.GetValueOrDefault("IsContractExpiringSoon"));
                                                monthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(expiry, gameDate, expSoon);

                                                if (contractWage <= 0)
                                                    contractWage = FinFirstPositiveMoney(cv, "WeeklyWage", "Wage");

                                                if (string.IsNullOrEmpty(pt))
                                                    pt = FinFirstStr(cv, "AgreedPlayingTime", "PlayingTime", "SquadStatus");
                                            }
                                            catch { }

                                            emitPlayer(expiry, monthsLeft, contractWage, pt);
                                        });
                                    }
                                    else
                                    {
                                        int monthsLeft = ClubAuditHelper.ComputeContractMonthsLeft(directExpiry, gameDate, false);
                                        emitPlayer(directExpiry, monthsLeft, weeklyWage, playingTime);
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog($"HandleFinances player[{idx}] error: {ex.Message}");
                                    finishPlayer();
                                }
                            });
                        }
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog($"HandleFinances roster error: {ex.Message}");
                        onDone(output);
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog($"HandleFinances team bind error: {ex.Message}");
                onDone(output);
            }
        }

        private FinanceSponsorItemData ParseSponsorFromDyn(DynamicReference dyn)
        {
            string name = FinReadDynStr(dyn, "Name", "SponsorName", "Title");
            string category = FinReadDynStr(dyn, "Category", "Type", "SponsorType");
            long annual = FinReadDynPositiveMoney(dyn, "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason");
            string endDate = FinanceEditorTableHelper.ParseDate(FinReadDynDate(dyn, "EndDate", "ExpiryDate", "EndDateShortText"));
            if (annual <= 0 && !string.IsNullOrWhiteSpace(name))
                annual = FinanceEditorTableHelper.ExtractCurrencyAnchoredMoney(name);

            if (string.IsNullOrWhiteSpace(name) && annual <= 0) return null;
            return new FinanceSponsorItemData
            {
                Name = string.IsNullOrWhiteSpace(name) ? "Nhà tài trợ" : name,
                Category = string.IsNullOrWhiteSpace(category) ? "Tài trợ" : category,
                AnnualAmount = annual,
                EndDate = endDate
            };
        }

        private FinanceSponsorItemData ParseSponsorFromDict(Dictionary<string, TypedValue> d)
        {
            if (d == null) return null;
            string name = FinFirstStr(d, "Name", "SponsorName", "Title");
            string category = FinFirstStr(d, "Category", "Type", "SponsorType");
            long annual = FinFirstPositiveMoney(d, "AnnualAmount", "Amount", "Value", "YearlyValue", "PerSeason");
            string endDate = FinanceEditorTableHelper.ParseDate(FinNormalizeDateString(FinFirstDate(d, "EndDate", "ExpiryDate", "EndDateShortText")));
            if (annual <= 0 && !string.IsNullOrWhiteSpace(name))
                annual = FinanceEditorTableHelper.ExtractCurrencyAnchoredMoney(name);

            if (string.IsNullOrWhiteSpace(name) && annual <= 0) return null;
            return new FinanceSponsorItemData
            {
                Name = string.IsNullOrWhiteSpace(name) ? "Nhà tài trợ" : name,
                Category = string.IsNullOrWhiteSpace(category) ? "Tài trợ" : category,
                AnnualAmount = annual,
                EndDate = endDate
            };
        }

        private FinanceClauseItemData ParseClauseFromDyn(DynamicReference dyn, int idx)
        {
            string id = FinReadDynStr(dyn, "Id", "UniqueId");
            if (string.IsNullOrEmpty(id)) id = $"clause_{MiniJson.Num(idx)}";

            string playerName = FinReadDynStr(dyn, "PlayerName", "Player", "Person", "Name");
            string playerRefKey = FinExtractRefKeyFromDynProp(dyn, "Player", "Person");
            string otherClub = FinReadDynStr(dyn, "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName");
            string clauseType = FinReadDynStr(dyn, "ClauseType", "Type", "Description", "ClauseDescription");
            double pct = FinReadDynDouble(dyn, "Percentage", "Percent", "SellOnPercentage");
            long amount = FinReadDynPositiveMoney(dyn, "Amount", "Fee", "Value");
            long buyout = FinReadDynPositiveMoney(dyn, "BuyoutValue", "BuyoutPrice", "SellClauseValue");
            string dirRaw = FinReadDynStr(dyn, "Direction");
            bool isOutgoing = FinReadDynBool(dyn, "IsOutgoing");
            bool isIncoming = FinReadDynBool(dyn, "IsIncoming") || FinReadDynBool(dyn, "IsOwedToClub");
            string expiryDate = FinReadDynDate(dyn, "ExpiryDate", "EndDate");
            string notes = FinReadDynStr(dyn, "Notes", "Details", "ClauseDescription");

            if (string.IsNullOrWhiteSpace(playerName) && string.IsNullOrWhiteSpace(clauseType) && amount <= 0 && pct <= 0 && buyout <= 0)
                return null;

            string direction = ResolveClauseDirection(dirRaw, isIncoming, isOutgoing, clauseType, notes);
            return new FinanceClauseItemData
            {
                Id = id,
                PlayerName = playerName,
                PlayerRefKey = playerRefKey,
                OtherClub = otherClub,
                ClauseType = string.IsNullOrWhiteSpace(clauseType) ? "Điều khoản chuyển nhượng" : clauseType,
                Percentage = pct,
                Amount = amount,
                BuyoutValue = buyout,
                Direction = direction,
                ExpiryDate = expiryDate,
                Notes = notes
            };
        }

        private FinanceClauseItemData ParseClauseFromDict(Dictionary<string, TypedValue> d, int idx)
        {
            if (d == null) return null;
            string id = FinFirstStr(d, "Id", "UniqueId");
            if (string.IsNullOrEmpty(id)) id = $"clause_{MiniJson.Num(idx)}";

            string playerName = FinFirstStr(d, "PlayerName", "Player", "Person", "Name");
            string playerRefKey = FinExtractRefKeyFromTv(FinFirstNonNullTv(d, "Player", "Person"));
            string otherClub = FinFirstStr(d, "OtherClub", "Club", "TargetClub", "SellingClub", "BuyingClub", "ClubName");
            string clauseType = FinFirstStr(d, "ClauseType", "Type", "Description", "ClauseDescription");
            double pct = FinFirstDouble(d, "Percentage", "Percent", "SellOnPercentage");
            long amount = FinFirstPositiveMoney(d, "Amount", "Fee", "Value");
            long buyout = FinFirstPositiveMoney(d, "BuyoutValue", "BuyoutPrice", "SellClauseValue");
            string dirRaw = FinFirstStr(d, "Direction");
            bool isOutgoing = TvToBool(d.GetValueOrDefault("IsOutgoing"));
            bool isIncoming = TvToBool(d.GetValueOrDefault("IsIncoming")) || TvToBool(d.GetValueOrDefault("IsOwedToClub"));
            string expiryDate = FinNormalizeDateString(FinFirstDate(d, "ExpiryDate", "EndDate"));
            string notes = FinFirstStr(d, "Notes", "Details", "ClauseDescription");

            if (string.IsNullOrWhiteSpace(playerName) && string.IsNullOrWhiteSpace(clauseType) && amount <= 0 && pct <= 0 && buyout <= 0)
                return null;

            string direction = ResolveClauseDirection(dirRaw, isIncoming, isOutgoing, clauseType, notes);
            return new FinanceClauseItemData
            {
                Id = id,
                PlayerName = playerName,
                PlayerRefKey = playerRefKey,
                OtherClub = otherClub,
                ClauseType = string.IsNullOrWhiteSpace(clauseType) ? "Điều khoản chuyển nhượng" : clauseType,
                Percentage = pct,
                Amount = amount,
                BuyoutValue = buyout,
                Direction = direction,
                ExpiryDate = expiryDate,
                Notes = notes
            };
        }

        private static string ResolveClauseDirection(
            string rawDirection,
            bool isIncoming,
            bool isOutgoing,
            string clauseType,
            string notes)
        {
            if (!string.IsNullOrWhiteSpace(rawDirection))
            {
                string low = rawDirection.Trim().ToLowerInvariant();
                if (low.Contains("out") || low.Contains("pay") || low.Contains("owed_by") || low.Contains("debit"))
                    return "outgoing";
                if (low.Contains("in") || low.Contains("recv") || low.Contains("owed_to") || low.Contains("credit"))
                    return "incoming";
            }
            if (isOutgoing && !isIncoming) return "outgoing";
            if (isIncoming && !isOutgoing) return "incoming";

            string combined = ((clauseType ?? "") + " " + (notes ?? "")).ToLowerInvariant();
            if (combined.Contains("payable") || combined.Contains("owed to selling") || combined.Contains("installment due"))
                return "outgoing";
            return "incoming";
        }

        private static void AssignFinanceWageTiers(List<FinanceRosterItemData> roster)
        {
            if (roster == null || roster.Count == 0) return;

            long maxWage = 0;
            for (int i = 0; i < roster.Count; i++)
            {
                if (roster[i].WeeklyWage > maxWage) maxWage = roster[i].WeeklyWage;
            }

            long superstarFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.62), Math.Min(maxWage, 140000L)) : 140000L;
            long coreFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.30), Math.Min(maxWage, 55000L)) : 55000L;
            long rotationFloor = maxWage > 0 ? Math.Max((long)(maxWage * 0.12), Math.Min(maxWage, 18000L)) : 18000L;

            for (int i = 0; i < roster.Count; i++)
            {
                var p = roster[i];
                string pt = (p.PlayingTime ?? "").ToLowerInvariant();

                if (p.WeeklyWage >= superstarFloor || (p.WeeklyWage >= coreFloor && (pt.Contains("star") || pt.Contains("key"))))
                    p.Tier = "superstar";
                else if (p.WeeklyWage >= coreFloor || pt.Contains("important") || pt.Contains("regular"))
                    p.Tier = "core";
                else if (p.WeeklyWage >= rotationFloor || pt.Contains("squad") || pt.Contains("impact"))
                    p.Tier = "rotation";
                else
                    p.Tier = "youth";
            }
        }

        private string FinExtractRefKeyFromDynProp(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string rk = FinExtractRefKeyFromTv(inner);
                        if (!string.IsNullOrEmpty(rk)) return rk;
                    }
                }
                catch { }
            }
            return "";
        }

        private string FinExtractRefKeyFromTv(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                var iref = tv.Get()?.TryCast<InteropReference>();
                if (iref != null)
                {
                    int dbIdx = ExtractCategoryDbIndex(iref, EntityCategory.Person);
                    if (dbIdx >= 0)
                    {
                        string rk = RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, dbIdx, null);
                        if (!string.IsNullOrEmpty(rk))
                        {
                            CacheEntity(rk, iref);
                            return rk;
                        }
                    }
                }
            }
            catch { }
            return "";
        }

        private string FinReadDynStr(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string s = TvToStrOrDyn(inner);
                        if (!string.IsNullOrWhiteSpace(s)) return s;
                    }
                }
                catch { }
            }
            return "";
        }

        private long FinReadDynPositiveMoney(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        long v = TvToMoneyLong(inner);
                        if (v > 0) return v;
                    }
                }
                catch { }
            }
            return 0;
        }

        private double FinReadDynDouble(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return 0.0;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        double v = FinTvToDoubleSafe(inner);
                        if (v > 0.0) return v;
                    }
                }
                catch { }
            }
            return 0.0;
        }

        private bool FinReadDynBool(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return false;
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        if (TvToBool(inner)) return true;
                    }
                }
                catch { }
            }
            return false;
        }

        private string FinReadDynDate(DynamicReference dyn, params string[] keys)
        {
            if (dyn == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                try
                {
                    uint pid = GetCachedPropertyId(keys[i]);
                    if (pid != 0 && dyn.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                    {
                        string raw = FormatDateOrStr(inner);
                        string norm = FinNormalizeDateString(raw);
                        if (!string.IsNullOrEmpty(norm)) return norm;
                        if (!string.IsNullOrWhiteSpace(raw)) return raw;
                    }
                }
                catch { }
            }
            return "";
        }

        private static TypedValue FinFirstNonNullTv(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return null;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull) return tv;
            }
            return null;
        }

        private string FinFirstStr(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    string s = TvToStrOrDyn(tv);
                    if (!string.IsNullOrWhiteSpace(s)) return s;
                }
            }
            return "";
        }

        private static string FinFirstDate(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    string s = FormatDateOrStr(tv);
                    if (!string.IsNullOrWhiteSpace(s)) return s;
                }
            }
            return "";
        }

        private long FinFirstLong(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    var lv = TvToLongOrDyn(tv);
                    if (lv.HasValue) return lv.Value;
                }
            }
            return 0;
        }

        private long FinFirstPositiveMoney(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    long v = TvToMoneyLong(tv);
                    if (v > 0) return v;
                }
            }
            return 0;
        }

        private long FinFirstSignedMoney(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            return FinTryFirstSignedMoney(dict, out long val, keys) ? val : 0;
        }

        private bool FinTryFirstSignedMoney(Dictionary<string, TypedValue> dict, out long value, params string[] keys)
        {
            value = 0;
            if (dict == null || keys == null) return false;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull && FinTryTvToSignedMoney(tv, out long parsed))
                {
                    value = parsed;
                    return true;
                }
            }
            return false;
        }

        private bool FinTryTvToSignedMoney(TypedValue tv, out long value)
        {
            value = 0;
            if (tv == null || tv.IsNull) return false;

            var direct = TvToLongOrDyn(tv);
            if (direct.HasValue)
            {
                value = direct.Value;
                return true;
            }

            try
            {
                var dynRef = tv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var innerKeys = new[] { "SortValue", "PropertyValue", "Value", "DisplayValue" };
                    for (int i = 0; i < innerKeys.Length; i++)
                    {
                        uint pid = GetCachedPropertyId(innerKeys[i]);
                        if (pid != 0 && dynRef.TryGetValue(pid, out var inner) && inner != null && !inner.IsNull)
                        {
                            var lv = TvToLong(inner);
                            if (lv.HasValue)
                            {
                                value = lv.Value;
                                return true;
                            }
                            if (FinTryParseSignedMoneyText(TvToStr(inner), out long parsedInner))
                            {
                                value = parsedInner;
                                return true;
                            }
                        }
                    }
                    return false;
                }
            }
            catch { }

            return FinTryParseSignedMoneyText(TvToStr(tv), out value);
        }

        private static bool FinTryParseSignedMoneyText(string raw, out long value)
        {
            value = 0;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string s = DynamicValueHelper.SanitizeText(raw).Trim();
            if (string.IsNullOrEmpty(s)) return false;

            bool negative = s.IndexOf('-') >= 0 || s.IndexOf('\u2212') >= 0
                || (s.StartsWith("(", StringComparison.Ordinal) && s.EndsWith(")", StringComparison.Ordinal));
            string cleaned = s.Replace("-", "").Replace("\u2212", "").Replace("(", "").Replace(")", "").Trim();

            long mag = ClubAuditHelper.ParseMoneyValue(cleaned);
            if (mag > 0)
            {
                value = negative ? -mag : mag;
                return true;
            }

            // Explicit zero check (e.g., "£0", "0")
            bool hasDigit = false;
            bool hasNonZero = false;
            for (int i = 0; i < cleaned.Length; i++)
            {
                char c = cleaned[i];
                if (c >= '0' && c <= '9')
                {
                    hasDigit = true;
                    if (c != '0') hasNonZero = true;
                }
            }
            if (hasDigit && !hasNonZero)
            {
                value = 0;
                return true;
            }
            return false;
        }

        private double FinFirstDouble(Dictionary<string, TypedValue> dict, params string[] keys)
        {
            if (dict == null || keys == null) return 0.0;
            for (int i = 0; i < keys.Length; i++)
            {
                var tv = dict.GetValueOrDefault(keys[i]);
                if (tv != null && !tv.IsNull)
                {
                    double v = FinTvToDoubleSafe(tv);
                    if (v > 0.0) return v;
                }
            }
            return 0.0;
        }

        private double FinTvToDoubleSafe(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return 0.0;
            try
            {
                var ntv = tv.TryCast<NumericTypedValue>();
                if (ntv != null)
                {
                    var dn = ntv.Value;
                    switch (dn.Kind)
                    {
                        case DynamicNumber.NumberKind.FloatingPoint:
                        {
                            double dv = dn.GetDouble();
                            return (!double.IsNaN(dv) && !double.IsInfinity(dv)) ? dv : 0.0;
                        }
                        case DynamicNumber.NumberKind.SignedWhole:
                            return (double)dn.GetLong(DynamicNumber.FloatToWholeConversion.Truncate);
                        case DynamicNumber.NumberKind.UnsignedWhole:
                            return (double)dn.GetULong(DynamicNumber.FloatToWholeConversion.Truncate);
                    }
                }
            }
            catch { }

            string s = TvToStrOrDyn(tv);
            if (string.IsNullOrWhiteSpace(s)) return 0.0;
            s = s.Replace("%", "").Trim();
            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed)
                && !double.IsNaN(parsed) && !double.IsInfinity(parsed))
            {
                return parsed;
            }
            return 0.0;
        }

        private static string FinNormalizeDateString(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            if (GameDateFormatHelper.TryParseToIsoDate(raw, out string iso))
                return iso;
            return "";
        }

        private static string BuildFinanceErrorJson(string error, string gameDate)
        {
            return $"{{\"ok\":false,\"error\":{MiniJson.Esc(error ?? "Unknown error")},\"clubName\":\"\",\"gameDate\":{MiniJson.Esc(gameDate ?? "")},\"summary\":{{\"balance\":0,\"transferBudget\":0,\"wageBudget\":0,\"weeklyWageBill\":0,\"annualWageBill\":0,\"wageBudgetRemaining\":0,\"transferRevenuePct\":0,\"netDebt\":0,\"ffpStatus\":\"\",\"ffpMargin\":0,\"projectedBalance\":0}},\"sponsors\":[],\"clauses\":[],\"debts\":[],\"wageRoster\":[]}}";
        }

        private static string BuildFinanceSuccessJson(
            string clubName,
            string gameDate,
            long balance,
            long transferBudget,
            long wageBudget,
            long weeklyWageBill,
            long annualWageBill,
            long wageBudgetRemaining,
            long transferRevenuePct,
            long netDebt,
            string ffpStatus,
            long ffpMargin,
            long projectedBalance,
            long reputation,
            string sugarDaddy,
            List<FinanceSponsorItemData> sponsors,
            List<FinanceClauseItemData> clauses,
            List<FinanceDebtItemData> debts,
            List<FinanceRosterItemData> wageRoster)
        {
            var sb = new StringBuilder(4096);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"clubName\":{MiniJson.Esc(clubName ?? "")},");
            sb.Append($"\"gameDate\":{MiniJson.Esc(gameDate ?? "")},");

            sb.Append("\"summary\":{");
            sb.Append($"\"balance\":{MiniJson.Num(balance)},");
            sb.Append($"\"transferBudget\":{MiniJson.Num(transferBudget)},");
            sb.Append($"\"wageBudget\":{MiniJson.Num(wageBudget)},");
            sb.Append($"\"weeklyWageBill\":{MiniJson.Num(weeklyWageBill)},");
            sb.Append($"\"annualWageBill\":{MiniJson.Num(annualWageBill)},");
            sb.Append($"\"wageBudgetRemaining\":{MiniJson.Num(wageBudgetRemaining)},");
            sb.Append($"\"transferRevenuePct\":{MiniJson.Num(transferRevenuePct)},");
            sb.Append($"\"netDebt\":{MiniJson.Num(netDebt)},");
            sb.Append($"\"ffpStatus\":{MiniJson.Esc(ffpStatus ?? "")},");
            sb.Append($"\"ffpMargin\":{MiniJson.Num(ffpMargin)},");
            sb.Append($"\"projectedBalance\":{MiniJson.Num(projectedBalance)},");
            sb.Append($"\"reputation\":{MiniJson.Num(reputation)},");
            sb.Append($"\"sugarDaddy\":{MiniJson.Esc(sugarDaddy ?? "")}");
            sb.Append("},");

            sb.Append("\"sponsors\":[");
            for (int i = 0; i < sponsors.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var s = sponsors[i];
                sb.Append("{");
                sb.Append($"\"name\":{MiniJson.Esc(s.Name ?? "")},");
                sb.Append($"\"category\":{MiniJson.Esc(s.Category ?? "")},");
                sb.Append($"\"annualAmount\":{MiniJson.Num(s.AnnualAmount)},");
                sb.Append($"\"endDate\":{MiniJson.Esc(s.EndDate ?? "")}");
                sb.Append("}");
            }
            sb.Append("],");

            sb.Append("\"clauses\":[");
            for (int i = 0; i < clauses.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var c = clauses[i];
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(c.Id ?? "")},");
                sb.Append($"\"playerName\":{MiniJson.Esc(c.PlayerName ?? "")},");
                sb.Append($"\"playerRefKey\":{MiniJson.Esc(c.PlayerRefKey ?? "")},");
                sb.Append($"\"otherClub\":{MiniJson.Esc(c.OtherClub ?? "")},");
                sb.Append($"\"clauseType\":{MiniJson.Esc(c.ClauseType ?? "")},");
                sb.Append($"\"percentage\":{MiniJson.Num(c.Percentage)},");
                sb.Append($"\"amount\":{MiniJson.Num(c.Amount)},");
                sb.Append($"\"buyoutValue\":{MiniJson.Num(c.BuyoutValue)},");
                sb.Append($"\"direction\":{MiniJson.Esc(c.Direction ?? "incoming")},");
                sb.Append($"\"expiryDate\":{MiniJson.Esc(c.ExpiryDate ?? "")},");
                sb.Append($"\"notes\":{MiniJson.Esc(c.Notes ?? "")}");
                sb.Append("}");
            }
            sb.Append("],\"debts\":");
            FinanceEditorTableHelper.AppendDebtsJson(sb, debts);
            sb.Append(",\"wageRoster\":[");
            for (int i = 0; i < wageRoster.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var p = wageRoster[i];
                sb.Append("{");
                sb.Append($"\"refKey\":{MiniJson.Esc(p.RefKey ?? "")},");
                sb.Append($"\"uid\":{MiniJson.Num(p.Uid)},");
                sb.Append($"\"name\":{MiniJson.Esc(p.Name ?? "")},");
                sb.Append($"\"age\":{MiniJson.Num(p.Age)},");
                sb.Append($"\"position\":{MiniJson.Esc(p.Position ?? "")},");
                sb.Append($"\"ca\":{MiniJson.Num(p.Ca)},");
                sb.Append($"\"pa\":{MiniJson.Num(p.Pa)},");
                sb.Append($"\"weeklyWage\":{MiniJson.Num(p.WeeklyWage)},");
                sb.Append($"\"annualWage\":{MiniJson.Num(p.AnnualWage)},");
                sb.Append($"\"contractExpiry\":{MiniJson.Esc(p.ContractExpiry ?? "")},");
                sb.Append($"\"monthsLeft\":{MiniJson.Num(p.MonthsLeft)},");
                sb.Append($"\"valueRange\":{MiniJson.Esc(p.ValueRange ?? "")},");
                sb.Append($"\"estimatedValueMax\":{MiniJson.Num(p.EstimatedValueMax)},");
                sb.Append($"\"tier\":{MiniJson.Esc(p.Tier ?? "rotation")},");
                sb.Append($"\"playingTime\":{MiniJson.Esc(p.PlayingTime ?? "")}");
                sb.Append("}");
            }
            sb.Append("]");

            sb.Append("}");
            return sb.ToString();
        }
    }
}
