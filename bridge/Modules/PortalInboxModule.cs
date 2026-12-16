using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal static class PortalInboxHelper
    {
        public const int MinInboxLimit = 5;
        public const int DefaultInboxLimit = 25;
        public const int MaxInboxLimit = 50;

        private static readonly string[] InjuryKeywords = new[]
        {
            "chấn thương", "chan thuong", "bác sĩ", "bac si", "vật lý trị liệu", "vat ly tri lieu",
            "chuyên gia y tế", "chuyen gia y te", "tiêm giảm đau", "tiem giam dau", "nghỉ thi đấu",
            "nghi thi dau", "chẩn đoán", "chan doan", "y tế", "phục hồi", "phuc hoi",
            "bong gân", "bong gan", "rách cơ", "rach co", "căng cơ", "cang co", "gãy xương", "gay xuong",
            "injury", "injured", "physio", "physiotherapist", "specialist", "injection", "painkiller",
            "rehab", "rehabilitation", "hamstring", "sprain", "strain", "fracture", "concussion",
            "ligament", "medical", "sidelined", "ruled out", "fitness test", "torn", "groin",
            "ankle", "knee", "illness", "virus"
        };

        private static readonly string[] ScoutKeywords = new[]
        {
            "trinh sát", "trinh sat", "tuyển trạch", "tuyen trach", "báo cáo cầu thủ", "bao cao cau thu",
            "danh sách theo dõi", "danh sach theo doi", "phân tích đối thủ", "phan tich doi thu",
            "báo cáo đối thủ", "bao cao doi thu", "lò đào tạo trẻ", "lo dao tao tre",
            "nhóm trinh sát", "nhom trinh sat", "tiềm năng", "tiem nang",
            "scout", "scouting", "recruitment focus", "recruitment", "shortlist", "wonderkid",
            "analyst report", "opposition report", "youth intake", "recommended player",
            "trialist", "next opposition", "data hub"
        };

        private static readonly string[] ContractKeywords = new[]
        {
            "hợp đồng", "hop dong", "gia hạn", "gia han", "hết hạn", "het han",
            "tiền lương", "tien luong", "đề nghị lương", "de nghi luong", "người đại diện", "nguoi dai dien",
            "giấy phép lao động", "giay phep lao dong", "điều khoản giải phóng", "dieu khoan giai phong",
            "thưởng ký", "thuong ky", "thanh lý", "thanh ly", "mức lương", "muc luong",
            "contract", "renewal", "renew", "wage", "salary", "expiring", "expires", "expiry",
            "extension", "release clause", "work permit", "agent demands", "agent", "pre-contract",
            "free agent", "bosman", "appearance fee", "bonuses"
        };

        private static readonly string[] TransferKeywords = new[]
        {
            "chuyển nhượng", "chuyen nhuong", "đề nghị mua", "de nghi mua", "đề nghị bán", "de nghi ban",
            "đề nghị mượn", "de nghi muon", "cho mượn", "cho muon", "hỏi mua", "hoi mua",
            "ra giá", "ra gia", "chiêu mộ", "chieu mo", "hạn chót chuyển nhượng", "han chot chuyen nhuong",
            "phòng chuyển nhượng", "phong chuyen nhuong", "trao đổi cầu thủ", "trao doi cau thu",
            "transfer", "loan offer", "loan bid", "loan recall", "on loan", "bid", "offer for",
            "transfer room", "transfer listed", "signing", "enquiry", "deadline day",
            "sell-on", "buy-back", "swap deal", "fee agreed", "approached", "interest in"
        };

        private static readonly string[] MediaKeywords = new[]
        {
            "họp báo", "hop bao", "phỏng vấn", "phong van", "truyền thông", "truyen thong",
            "phóng viên", "phong vien", "mạng xã hội", "mang xa hoi", "báo chí", "bao chi",
            "tin đồn", "tin don", "bình luận viên", "binh luan vien", "nhà báo", "nha bao",
            "press conference", "interview", "media", "journalist", "reporter", "social media",
            "rumour", "rumor", "newspaper", "pundit", "tunnel interview", "headline", "press"
        };

        private static readonly string[] MustRespondTextKeywords = new[]
        {
            "must respond", "action required", "response required", "decision required",
            "cần phản hồi", "can phan hoi", "chờ quyết định", "cho quyet dinh", "yêu cầu phản hồi"
        };

        public static int ClampInboxLimit(int limit)
        {
            if (limit < MinInboxLimit) return MinInboxLimit;
            if (limit > MaxInboxLimit) return MaxInboxLimit;
            return limit;
        }

        public static string NormalizeInboxScope(string raw)
        {
            string s = (raw ?? "").Trim().ToLowerInvariant();
            switch (s)
            {
                case "unread":
                    return "unread";
                case "new":
                    return "new";
                case "priority":
                case "must_respond":
                case "urgent":
                    return "priority";
                case "all":
                case "recent":
                case "":
                    return "all";
                default:
                    return "all";
            }
        }

        public static bool TryValidateInboxActionOp(string raw, out string op)
        {
            op = (raw ?? "").Trim().ToLowerInvariant();
            switch (op)
            {
                case "mark_all_read":
                case "mark_all_unread":
                case "conversation_reply":
                case "acknowledge_all_advice":
                case "apply_all_advice":
                case "mark_read":
                case "mark_unread":
                    return true;
                default:
                    op = "";
                    return false;
            }
        }

        public static string FilterEffectiveDeadlineText(string rawDeadline, bool isPriority, bool hasButtons, bool hasResponded)
        {
            if (hasResponded || (!isPriority && !hasButtons))
                return "";
            return MiniJson.CleanRichText(rawDeadline ?? "").Trim();
        }

        public static string CategorizeInboxMessage(string title, string body, string tags, bool isPriority, bool canRespond)
        {
            if (isPriority || canRespond)
                return "must_respond";

            string headerText = BuildLowerComposite(title, tags);
            string domain = MatchDomainCategory(headerText);
            if (!string.IsNullOrEmpty(domain))
                return domain;

            string bodyText = (body ?? "").Trim().ToLowerInvariant();
            domain = MatchDomainCategory(bodyText);
            if (!string.IsNullOrEmpty(domain))
                return domain;

            string combined = string.IsNullOrEmpty(headerText)
                ? bodyText
                : (string.IsNullOrEmpty(bodyText) ? headerText : (headerText + " " + bodyText));
            if (ContainsAnyKeyword(combined, MustRespondTextKeywords))
                return "must_respond";

            return "general";
        }

        public static string SanitizeTagToken(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            bool allDigits = true;
            for (int i = 0; i < clean.Length; i++)
            {
                if (clean[i] < '0' || clean[i] > '9')
                {
                    allDigits = false;
                    break;
                }
            }
            return allDigits ? "" : clean;
        }

        public static string SanitizeTagsString(string raw)
        {
            string clean = MiniJson.CleanRichText(raw ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            if (clean.IndexOf(',') < 0)
                return SanitizeTagToken(clean);

            string[] tokens = clean.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
            var kept = new List<string>(tokens.Length);
            for (int i = 0; i < tokens.Length; i++)
            {
                string t = SanitizeTagToken(tokens[i]);
                if (!string.IsNullOrEmpty(t) && !kept.Contains(t))
                    kept.Add(t);
            }
            return string.Join(", ", kept);
        }

        public static string CollapseWhitespace(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            var sb = new StringBuilder(raw.Length);
            bool inWs = false;
            for (int i = 0; i < raw.Length; i++)
            {
                char c = raw[i];
                if (char.IsWhiteSpace(c))
                {
                    if (sb.Length > 0 && !inWs)
                    {
                        sb.Append(' ');
                        inWs = true;
                    }
                }
                else
                {
                    sb.Append(c);
                    inWs = false;
                }
            }
            if (sb.Length > 0 && sb[sb.Length - 1] == ' ')
                sb.Length--;
            return sb.ToString();
        }

        public static string MergeInboxBubbleAndBody(string bubbleClean, string bodyClean)
        {
            string b = (bubbleClean ?? "").Trim();
            string m = (bodyClean ?? "").Trim();
            if (string.IsNullOrEmpty(m)) return b;
            if (string.IsNullOrEmpty(b)) return m;

            string normBody = CollapseWhitespace(m);
            string normBubble = CollapseWhitespace(b);
            if (string.IsNullOrEmpty(normBubble)) return m;
            if (normBody.IndexOf(normBubble, StringComparison.OrdinalIgnoreCase) >= 0)
                return m;
            if (normBubble.IndexOf(normBody, StringComparison.OrdinalIgnoreCase) >= 0)
                return b;

            return b + "\n\n" + m;
        }

        public static string CleanInboxBodyText(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";

            string stripped = StripSimpleMarkupTags(raw);
            string[] lines = stripped.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            var sb = new StringBuilder(stripped.Length);
            bool prevBlank = false;
            int emitted = 0;

            for (int i = 0; i < lines.Length; i++)
            {
                string cleanedLine = MiniJson.CleanRichText(lines[i]);
                if (string.IsNullOrWhiteSpace(cleanedLine))
                {
                    if (emitted > 0 && !prevBlank)
                    {
                        sb.Append('\n');
                        prevBlank = true;
                    }
                    continue;
                }

                if (emitted > 0)
                    sb.Append('\n');
                sb.Append(cleanedLine);
                emitted++;
                prevBlank = false;
            }

            return sb.ToString().Trim();
        }

        private static string BuildLowerComposite(string a, string b)
        {
            string sa = (a ?? "").Trim();
            string sb = (b ?? "").Trim();
            if (sa.Length == 0) return sb.ToLowerInvariant();
            if (sb.Length == 0) return sa.ToLowerInvariant();
            return (sa + " " + sb).ToLowerInvariant();
        }

        private static string MatchDomainCategory(string lowerText)
        {
            if (string.IsNullOrEmpty(lowerText)) return "";
            if (ContainsAnyKeyword(lowerText, InjuryKeywords)) return "injury";
            if (ContainsAnyKeyword(lowerText, ScoutKeywords)) return "scout";
            if (ContainsAnyKeyword(lowerText, ContractKeywords)) return "contract";
            if (ContainsAnyKeyword(lowerText, TransferKeywords)) return "transfer";
            if (ContainsAnyKeyword(lowerText, MediaKeywords)) return "media";
            return "";
        }

        private static bool ContainsAnyKeyword(string haystack, string[] keywords)
        {
            if (string.IsNullOrEmpty(haystack) || keywords == null) return false;
            for (int i = 0; i < keywords.Length; i++)
            {
                if (haystack.IndexOf(keywords[i], StringComparison.Ordinal) >= 0)
                    return true;
            }
            return false;
        }

        private static string StripSimpleMarkupTags(string input)
        {
            if (string.IsNullOrEmpty(input) || input.IndexOf('<') < 0)
                return input ?? "";

            var sb = new StringBuilder(input.Length);
            int i = 0;
            int n = input.Length;
            while (i < n)
            {
                char c = input[i];
                if (c == '<')
                {
                    int close = input.IndexOf('>', i + 1);
                    if (close > i && (close - i) <= 96)
                    {
                        string inner = input.Substring(i + 1, close - i - 1).Trim();
                        if (LooksLikeRichTextTag(inner))
                        {
                            if (inner.Equals("br", StringComparison.OrdinalIgnoreCase)
                                || inner.Equals("br/", StringComparison.OrdinalIgnoreCase)
                                || inner.Equals("/p", StringComparison.OrdinalIgnoreCase))
                            {
                                sb.Append('\n');
                            }
                            i = close + 1;
                            continue;
                        }
                    }
                }
                sb.Append(c);
                i++;
            }
            return sb.ToString();
        }

        private static bool LooksLikeRichTextTag(string inner)
        {
            if (string.IsNullOrEmpty(inner)) return false;
            char first = inner[0];
            if (first == '/')
                return inner.Length > 1 && char.IsLetter(inner[1]);
            if (!char.IsLetter(first))
                return false;

            string lower = inner.ToLowerInvariant();
            return lower == "b" || lower == "i" || lower == "u" || lower == "p" || lower == "br" || lower == "br/"
                || lower.StartsWith("color", StringComparison.Ordinal)
                || lower.StartsWith("link", StringComparison.Ordinal)
                || lower.StartsWith("size", StringComparison.Ordinal)
                || lower.StartsWith("font", StringComparison.Ordinal)
                || lower.StartsWith("sprite", StringComparison.Ordinal)
                || lower.StartsWith("style", StringComparison.Ordinal)
                || lower.StartsWith("mark", StringComparison.Ordinal)
                || lower.StartsWith("align", StringComparison.Ordinal);
        }
    }

    internal sealed partial class BridgeController
    {
        private readonly Dictionary<long, InteropReference> _portalInboxRefById = new Dictionary<long, InteropReference>();
        private readonly Dictionary<long, List<NewsResponseButton>> _portalInboxBtnsById = new Dictionary<long, List<NewsResponseButton>>();
        private int _portalInboxCacheSaveGuid = 0;

        private sealed class PortalInboxItemRecord
        {
            public long Id;
            public long Uid;
            public string Title = "";
            public string Subtitle = "";
            public string Sender = "";
            public string Body = "";
            public string Date = "";
            public string AgeText = "";
            public string TimeSent = "";
            public bool IsRead;
            public bool IsPriority;
            public bool IsImportant;
            public bool CanRespond;
            public bool HasResponded;
            public string TaskTitle = "";
            public string DeadlineText = "";
            public string Tags = "";
            public string Category = "general";
            public InteropReference NewsRef;
            public List<NewsResponseButton> Buttons = new List<NewsResponseButton>();
        }

        private void PortalInboxEnsureCacheForSave()
        {
            if (_portalInboxCacheSaveGuid != _saveGuid)
            {
                _portalInboxRefById.Clear();
                _portalInboxBtnsById.Clear();
                _portalInboxCacheSaveGuid = _saveGuid;
            }
            else if (_portalInboxRefById.Count > 240)
            {
                _portalInboxRefById.Clear();
                _portalInboxBtnsById.Clear();
            }
        }

        private string PortalInboxExtractTagsString(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";

            var list = TryGetTypedList(tv);
            if (list != null && list.Count > 0)
            {
                var parts = new List<string>(list.Count);
                for (int i = 0; i < list.Count && i < 12; i++)
                {
                    var itemTv = list[i];
                    if (itemTv == null || itemTv.IsNull) continue;
                    string tag = "";
                    try
                    {
                        var dyn = itemTv.Get()?.TryCast<DynamicReference>();
                        if (dyn != null)
                        {
                            tag = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "DisplayValue", Cc("qvJ6"))));
                            if (string.IsNullOrEmpty(tag))
                                tag = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "Name", Cc("name"))));
                            if (string.IsNullOrEmpty(tag))
                                tag = MiniJson.CleanRichText(TvToStr(ReadDynamicProp(dyn, "Text", Cc("text"))));
                        }
                    }
                    catch { }
                    if (string.IsNullOrEmpty(tag))
                        tag = MiniJson.CleanRichText(TvToStr(itemTv));
                    tag = PortalInboxHelper.SanitizeTagToken(tag);
                    if (!string.IsNullOrEmpty(tag) && !parts.Contains(tag))
                        parts.Add(tag);
                }
                return string.Join(", ", parts);
            }

            return PortalInboxHelper.SanitizeTagsString(TvToStr(tv));
        }

        private static string PortalInboxReadRawText(TypedValue tv)
        {
            if (tv == null || tv.IsNull) return "";
            try
            {
                string raw = tv.AsString();
                if (!string.IsNullOrEmpty(raw) && !DynamicValueHelper.IsRawTypeNameDump(raw))
                    return raw;
            }
            catch { }
            return TvToStr(tv);
        }

        private static void PortalInboxTryAddRef(
            InteropReference candidate,
            HashSet<string> seenKeys,
            List<InteropReference> target,
            int maxCount)
        {
            if (candidate == null || target.Count >= maxCount) return;
            try
            {
                if (candidate.Pointer == IntPtr.Zero) return;
                string key = SafePersistentId(candidate);
                if (string.IsNullOrEmpty(key))
                    key = "ptr:" + candidate.Pointer.ToInt64().ToString(CultureInfo.InvariantCulture);
                if (seenKeys.Add(key))
                    target.Add(candidate);
            }
            catch { }
        }

        private static void PortalInboxTryAddListRefs(
            TypedValue listTv,
            HashSet<string> seenKeys,
            List<InteropReference> target,
            int maxCount)
        {
            if (listTv == null || listTv.IsNull || target.Count >= maxCount) return;
            var list = TryGetTypedList(listTv);
            if (list == null || list.Count == 0) return;

            for (int i = 0; i < list.Count && target.Count < maxCount; i++)
            {
                var r = AsLiveRef(list[i]);
                if (r != null)
                    PortalInboxTryAddRef(r, seenKeys, target, maxCount);
            }
        }

        private static string PortalInboxBuildMessagesJson(int unreadCount, int agendaTaskCount, string scope, List<PortalInboxItemRecord> items)
        {
            var sb = new StringBuilder(256 + items.Count * 384);
            sb.Append("{\"ok\":true,");
            sb.Append($"\"unreadCount\":{MiniJson.Num(unreadCount)},");
            sb.Append($"\"agendaTaskCount\":{MiniJson.Num(agendaTaskCount)},");
            sb.Append($"\"totalReturned\":{MiniJson.Num(items.Count)},");
            sb.Append($"\"scope\":{MiniJson.Esc(scope)},");
            sb.Append("\"messages\":[");

            for (int i = 0; i < items.Count; i++)
            {
                if (i > 0) sb.Append(',');
                var m = items[i];
                sb.Append('{');
                sb.Append($"\"id\":{MiniJson.Num(m.Id)},");
                sb.Append($"\"uid\":{MiniJson.Num(m.Uid)},");
                sb.Append($"\"title\":{MiniJson.Esc(m.Title)},");
                sb.Append($"\"subtitle\":{MiniJson.Esc(m.Subtitle)},");
                sb.Append($"\"sender\":{MiniJson.Esc(m.Sender)},");
                sb.Append($"\"body\":{MiniJson.Esc(m.Body)},");
                sb.Append($"\"date\":{MiniJson.Esc(m.Date)},");
                sb.Append($"\"ageText\":{MiniJson.Esc(m.AgeText)},");
                sb.Append($"\"timeSent\":{MiniJson.Esc(m.TimeSent)},");
                sb.Append($"\"isRead\":{(m.IsRead ? "true" : "false")},");
                sb.Append($"\"isPriority\":{(m.IsPriority ? "true" : "false")},");
                sb.Append($"\"isImportant\":{(m.IsImportant ? "true" : "false")},");
                sb.Append($"\"canRespond\":{(m.CanRespond ? "true" : "false")},");
                sb.Append($"\"hasResponded\":{(m.HasResponded ? "true" : "false")},");
                sb.Append($"\"taskTitle\":{MiniJson.Esc(m.TaskTitle)},");
                sb.Append($"\"deadlineText\":{MiniJson.Esc(m.DeadlineText)},");
                sb.Append($"\"tags\":{MiniJson.Esc(m.Tags)},");
                sb.Append($"\"category\":{MiniJson.Esc(m.Category)},");
                sb.Append("\"buttons\":[");

                for (int bi = 0; bi < m.Buttons.Count; bi++)
                {
                    if (bi > 0) sb.Append(',');
                    var b = m.Buttons[bi];
                    sb.Append('{');
                    sb.Append($"\"index\":{MiniJson.Num(b.Index)},");
                    sb.Append($"\"title\":{MiniJson.Esc(b.Title)},");
                    sb.Append($"\"subtitle\":{MiniJson.Esc(b.SubTitle)},");
                    sb.Append("\"enabled\":true,");
                    sb.Append($"\"responseId\":{MiniJson.Num(b.ResponseId)},");
                    sb.Append($"\"responseValue\":{MiniJson.Num(b.ResponseValue)}");
                    sb.Append('}');
                }

                sb.Append("]}");
            }

            sb.Append("]}");
            return sb.ToString();
        }

        // ==================== GET /api/inbox/messages ====================
        private void HandlePortalInboxMessages(int limit, string scope, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish($"{{\"ok\":false,\"unreadCount\":0,\"agendaTaskCount\":0,\"totalReturned\":0,\"messages\":[],\"error\":{MiniJson.Esc(err)}}}");
                return;
            }

            int clampedLimit = PortalInboxHelper.ClampInboxLimit(limit > 0 ? limit : PortalInboxHelper.DefaultInboxLimit);
            string normalizedScope = PortalInboxHelper.NormalizeInboxScope(scope);
            int scanCap = (normalizedScope == "unread" || normalizedScope == "priority")
                ? Math.Min(PortalInboxHelper.MaxInboxLimit, Math.Max(clampedLimit, 40))
                : clampedLimit;

            EnsureContextRefsThen(() =>
            {
                if (_cachedMgrRef == null)
                {
                    finish("{\"ok\":false,\"unreadCount\":0,\"agendaTaskCount\":0,\"totalReturned\":0,\"messages\":[],\"error\":\"Manager reference unavailable\"}");
                    return;
                }

                CaptureSaveGuid(_cachedMgrRef);

                var mgrProps = new List<string>
                {
                    "NumberUnreadMessages",
                    "HumanPortalAgendaTaskCount",
                    "AllNews",
                    "HumanPortalUnreadMessages",
                    "HumanPortalNewMessages",
                    "HumanPortalNextPriorityMessage",
                    "HumanPortalLastSelectedMessageReference",
                    "HumanIncomingNews",
                    "HumanPortalCurrentMessageToOpen"
                };

                BindObjPropsWithContext(
                    _cachedMgrRef,
                    mgrProps,
                    480,
                    false,
                    _cachedMgrRef,
                    _cachedTeamRef,
                    _cachedClubRef,
                    (mv, _mgrScope) =>
                    {
                        int unreadCount = 0;
                        int agendaTaskCount = 0;
                        var refs = new List<InteropReference>(scanCap);
                        var seenRefKeys = new HashSet<string>(StringComparer.Ordinal);

                        try
                        {
                            unreadCount = (int)Math.Max(0L, TvToLong(mv.GetValueOrDefault("NumberUnreadMessages")) ?? 0L);
                            agendaTaskCount = (int)Math.Max(0L, TvToLong(mv.GetValueOrDefault("HumanPortalAgendaTaskCount")) ?? 0L);

                            var nextPriorityRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalNextPriorityMessage"));
                            var currentOpenRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalCurrentMessageToOpen"));
                            var lastSelectedRef = AsLiveRef(mv.GetValueOrDefault("HumanPortalLastSelectedMessageReference"));
                            var allNewsTv = mv.GetValueOrDefault("AllNews");
                            var unreadListTv = mv.GetValueOrDefault("HumanPortalUnreadMessages");
                            var newListTv = mv.GetValueOrDefault("HumanPortalNewMessages");
                            var incomingListTv = mv.GetValueOrDefault("HumanIncomingNews");

                            Action<TypedValue> tryAddIncoming = tv =>
                            {
                                if (tv == null || tv.IsNull) return;
                                PortalInboxTryAddRef(AsLiveRef(tv), seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(tv, seenRefKeys, refs, scanCap);
                            };

                            if (normalizedScope == "priority")
                            {
                                PortalInboxTryAddRef(nextPriorityRef, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(allNewsTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(unreadListTv, seenRefKeys, refs, scanCap);
                            }
                            else if (normalizedScope == "unread")
                            {
                                PortalInboxTryAddListRefs(unreadListTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(newListTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(allNewsTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddRef(currentOpenRef, seenRefKeys, refs, scanCap);
                            }
                            else if (normalizedScope == "new")
                            {
                                PortalInboxTryAddListRefs(newListTv, seenRefKeys, refs, scanCap);
                                tryAddIncoming(incomingListTv);
                                PortalInboxTryAddListRefs(unreadListTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(allNewsTv, seenRefKeys, refs, scanCap);
                            }
                            else
                            {
                                // "all": nextPriority (only if non-null) -> AllNews -> unread -> new -> incoming (single + list) -> currentOpen -> lastSelected
                                PortalInboxTryAddRef(nextPriorityRef, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(allNewsTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(unreadListTv, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddListRefs(newListTv, seenRefKeys, refs, scanCap);
                                tryAddIncoming(incomingListTv);
                                PortalInboxTryAddRef(currentOpenRef, seenRefKeys, refs, scanCap);
                                PortalInboxTryAddRef(lastSelectedRef, seenRefKeys, refs, scanCap);
                            }
                        }
                        catch (Exception ex)
                        {
                            Plugin.WriteLog("HandlePortalInboxMessages collect error: " + ex.Message);
                        }

                        if (refs.Count == 0)
                        {
                            finish(PortalInboxBuildMessagesJson(unreadCount, agendaTaskCount, normalizedScope, new List<PortalInboxItemRecord>()));
                            return;
                        }

                        var slots = new PortalInboxItemRecord[refs.Count];
                        var newsProps = new List<string>
                        {
                            "UniqueId",
                            "NewsItemId",
                            "NewsTitleString",
                            "HeadlineSubTitle",
                            "NewsPersonSender",
                            "NewsBodyString",
                            "NewsFirstBubbleSpeechString",
                            "Date",
                            "NewsItemAgeString",
                            "NewsItemTimeSent",
                            "NewsItemHasBeenRead",
                            "NewsItemIsPriority",
                            "NewsItemIsImportant",
                            "CanRespond",
                            "NewsHasResponded",
                            "ManagerTaskTitle",
                            "ManagerTaskDeadlineDateText",
                            "TagsList",
                            "SpeakTo"
                        };

                        BoundedAsyncWindow.Run(
                            refs.Count,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (idx, finishSlot) =>
                            {
                                int slotIdx = idx;
                                var newsRef = refs[slotIdx];
                                int slotDone = 0;
                                Action completeSlot = () =>
                                {
                                    if (Interlocked.Exchange(ref slotDone, 1) == 0)
                                        finishSlot();
                                };

                                if (newsRef == null)
                                {
                                    completeSlot();
                                    return;
                                }

                                CaptureSaveGuid(newsRef);

                                BindObjPropsWithContext(
                                    newsRef,
                                    newsProps,
                                    340,
                                    false,
                                    _cachedMgrRef,
                                    _cachedTeamRef,
                                    _cachedClubRef,
                                    (nv, _newsScope) =>
                                    {
                                        var rec = new PortalInboxItemRecord { NewsRef = newsRef };
                                        InteropReference speakToRef = null;
                                        InteropReference senderRef = null;
                                        string rawDeadlineText = "";
                                        bool shouldReadButtons = false;

                                        try
                                        {
                                            long uid = TvToLong(nv.GetValueOrDefault("UniqueId")) ?? 0L;
                                            long newsItemId = TvToLong(nv.GetValueOrDefault("NewsItemId")) ?? 0L;
                                            rec.Uid = uid > 0L ? uid : newsItemId;
                                            rec.Id = rec.Uid > 0L ? rec.Uid : (1000000L + slotIdx + 1L);

                                            string title = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("NewsTitleString")));
                                            string subtitle = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("HeadlineSubTitle")));
                                            string taskTitle = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("ManagerTaskTitle")));
                                            string bodyRaw = PortalInboxReadRawText(nv.GetValueOrDefault("NewsBodyString"));
                                            string bubbleRaw = PortalInboxReadRawText(nv.GetValueOrDefault("NewsFirstBubbleSpeechString"));

                                            string bodyClean = PortalInboxHelper.CleanInboxBodyText(bodyRaw);
                                            string bubbleClean = PortalInboxHelper.CleanInboxBodyText(bubbleRaw);
                                            bodyClean = PortalInboxHelper.MergeInboxBubbleAndBody(bubbleClean, bodyClean);

                                            if (string.IsNullOrEmpty(title))
                                                title = !string.IsNullOrEmpty(taskTitle) ? taskTitle : subtitle;

                                            rec.Title = title;
                                            rec.Subtitle = string.Equals(subtitle, title, StringComparison.Ordinal) ? "" : subtitle;
                                            rec.TaskTitle = taskTitle;
                                            rec.Body = bodyClean;

                                            string rawDate = FormatDateOrStr(nv.GetValueOrDefault("Date"));
                                            if (GameDateFormatHelper.TryParseToIsoDate(rawDate, out string isoDate))
                                                rec.Date = isoDate;
                                            else
                                                rec.Date = MiniJson.CleanRichText(rawDate);

                                            rec.AgeText = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("NewsItemAgeString")));
                                            rec.TimeSent = MiniJson.CleanRichText(TvToStr(nv.GetValueOrDefault("NewsItemTimeSent")));
                                            rec.IsRead = TvToBool(nv.GetValueOrDefault("NewsItemHasBeenRead"));
                                            rec.IsPriority = TvToBool(nv.GetValueOrDefault("NewsItemIsPriority"));
                                            rec.IsImportant = TvToBool(nv.GetValueOrDefault("NewsItemIsImportant"));
                                            rec.CanRespond = TvToBool(nv.GetValueOrDefault("CanRespond"));
                                            rec.HasResponded = TvToBool(nv.GetValueOrDefault("NewsHasResponded"));
                                            rawDeadlineText = TvToStr(nv.GetValueOrDefault("ManagerTaskDeadlineDateText"));
                                            rec.Tags = PortalInboxExtractTagsString(nv.GetValueOrDefault("TagsList"));

                                            var senderTv = nv.GetValueOrDefault("NewsPersonSender");
                                            senderRef = AsLiveRef(senderTv);
                                            if (senderRef == null)
                                                rec.Sender = MiniJson.CleanRichText(TvToStrOrDyn(senderTv)).Trim();

                                            speakToRef = AsLiveRef(nv.GetValueOrDefault("SpeakTo"));
                                            shouldReadButtons = speakToRef != null && (rec.CanRespond || rec.IsPriority || !rec.HasResponded);
                                        }
                                        catch (Exception ex)
                                        {
                                            Plugin.WriteLog($"HandlePortalInboxMessages item[{slotIdx}] error: {ex.Message}");
                                        }

                                        Action commitRec = () =>
                                        {
                                            bool actionablePriority = rec.IsPriority && !rec.HasResponded;
                                            bool actionableRespond = rec.Buttons.Count > 0 && !rec.HasResponded;
                                            rec.DeadlineText = PortalInboxHelper.FilterEffectiveDeadlineText(
                                                rawDeadlineText,
                                                rec.IsPriority,
                                                rec.Buttons.Count > 0,
                                                rec.HasResponded);
                                            rec.Category = PortalInboxHelper.CategorizeInboxMessage(
                                                !string.IsNullOrEmpty(rec.Title) ? rec.Title : rec.TaskTitle,
                                                rec.Body,
                                                rec.Tags,
                                                actionablePriority,
                                                actionableRespond);
                                            slots[slotIdx] = rec;
                                            completeSlot();
                                        };

                                        bool runButtons = shouldReadButtons && speakToRef != null;
                                        bool runSender = senderRef != null;
                                        int subRemaining = (runButtons ? 1 : 0) + (runSender ? 1 : 0);

                                        if (subRemaining == 0)
                                        {
                                            commitRec();
                                            return;
                                        }

                                        Action finishSub = () =>
                                        {
                                            if (Interlocked.Decrement(ref subRemaining) == 0)
                                                commitRec();
                                        };

                                        if (runButtons)
                                        {
                                            int btnDone = 0;
                                            Action doneBtn = () =>
                                            {
                                                if (Interlocked.Exchange(ref btnDone, 1) == 0)
                                                    finishSub();
                                            };
                                            try
                                            {
                                                BindObjPropsWithContext(
                                                    speakToRef,
                                                    new List<string> { "Actions", "HasActions" },
                                                    280,
                                                    false,
                                                    _cachedMgrRef,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    (sv, _speakScope) =>
                                                    {
                                                        try
                                                        {
                                                            var btns = ExtractNewsResponseButtonsFromSpeakTo(sv.GetValueOrDefault("Actions"));
                                                            if (btns != null && btns.Count > 0)
                                                                rec.Buttons = btns;
                                                        }
                                                        catch { }
                                                        doneBtn();
                                                    });
                                            }
                                            catch
                                            {
                                                doneBtn();
                                            }
                                        }

                                        if (runSender)
                                        {
                                            int senderDone = 0;
                                            Action doneSender = () =>
                                            {
                                                if (Interlocked.Exchange(ref senderDone, 1) == 0)
                                                    finishSub();
                                            };
                                            try
                                            {
                                                BindObjPropsWithContext(
                                                    senderRef,
                                                    new List<string> { "Name", "FullName" },
                                                    240,
                                                    false,
                                                    _cachedMgrRef,
                                                    _cachedTeamRef,
                                                    _cachedClubRef,
                                                    (pv, _senderScope) =>
                                                    {
                                                        try
                                                        {
                                                            string senderName = FirstNonEmptyText(
                                                                MiniJson.CleanRichText(TvToStr(pv.GetValueOrDefault("Name"))),
                                                                MiniJson.CleanRichText(TvToStr(pv.GetValueOrDefault("FullName"))));
                                                            if (!string.IsNullOrEmpty(senderName))
                                                                rec.Sender = senderName;
                                                        }
                                                        catch { }
                                                        doneSender();
                                                    });
                                            }
                                            catch
                                            {
                                                doneSender();
                                            }
                                        }
                                    });
                            },
                            () =>
                            {
                                try
                                {
                                    PortalInboxEnsureCacheForSave();
                                    var finalList = new List<PortalInboxItemRecord>(Math.Min(slots.Length, clampedLimit));
                                    var seenIds = new HashSet<long>();

                                    for (int i = 0; i < slots.Length && finalList.Count < clampedLimit; i++)
                                    {
                                        var item = slots[i];
                                        if (item == null) continue;
                                        if (string.IsNullOrEmpty(item.Title) && string.IsNullOrEmpty(item.Body)) continue;

                                        bool hasActivePriority = item.IsPriority && !item.HasResponded;
                                        bool hasActiveButtons = item.Buttons.Count > 0 && !item.HasResponded;

                                        if (normalizedScope == "priority"
                                            && !item.IsPriority
                                            && item.Buttons.Count == 0)
                                        {
                                            continue;
                                        }

                                        if (normalizedScope == "unread"
                                            && item.IsRead
                                            && !hasActivePriority
                                            && !hasActiveButtons)
                                        {
                                            continue;
                                        }

                                        if (!seenIds.Add(item.Id)) continue;

                                        if (item.NewsRef != null)
                                            _portalInboxRefById[item.Id] = item.NewsRef;
                                        if (item.Buttons != null && item.Buttons.Count > 0)
                                            _portalInboxBtnsById[item.Id] = item.Buttons;
                                        else
                                            _portalInboxBtnsById.Remove(item.Id);

                                        finalList.Add(item);
                                    }

                                    finish(PortalInboxBuildMessagesJson(unreadCount, agendaTaskCount, normalizedScope, finalList));
                                }
                                catch (Exception ex)
                                {
                                    finish($"{{\"ok\":false,\"unreadCount\":0,\"agendaTaskCount\":0,\"totalReturned\":0,\"messages\":[],\"error\":{MiniJson.Esc(ex.Message)}}}");
                                }
                            });
                    });
            });
        }

        // ==================== POST /api/inbox/respond ====================
        private void HandlePortalInboxRespond(string body, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                return;
            }
            if (_readOnlyMode)
            {
                finish(ReadOnlyModeErrorJson);
                return;
            }

            var dict = MiniJson.ParseFlatObject(body ?? "");
            string msgIdRaw = GetDictVal(dict, "messageId", "id", "uid").Trim();
            long messageId = 0L;
            long.TryParse(msgIdRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out messageId);

            string btnIdxRaw = GetDictVal(dict, "buttonIndex", "index").Trim();
            int buttonIndex = -1;
            if (!int.TryParse(btnIdxRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out buttonIndex))
                buttonIndex = -1;

            int reqRespId = 0;
            bool hasRespId = int.TryParse(
                GetDictVal(dict, "responseId").Trim(),
                NumberStyles.Integer,
                CultureInfo.InvariantCulture,
                out reqRespId);

            long reqRespVal = 0L;
            bool hasRespVal = long.TryParse(
                GetDictVal(dict, "responseValue").Trim(),
                NumberStyles.Integer,
                CultureInfo.InvariantCulture,
                out reqRespVal);

            if (_cachedMgrRef != null)
                CaptureSaveGuid(_cachedMgrRef);

            PortalInboxEnsureCacheForSave();

            InteropReference newsRef = null;
            List<NewsResponseButton> btns = null;

            if (messageId != 0L)
            {
                if (_portalInboxRefById.TryGetValue(messageId, out var cachedRef) && cachedRef != null)
                {
                    newsRef = cachedRef;
                    _portalInboxBtnsById.TryGetValue(messageId, out btns);
                }
                else
                {
                    finish("{\"ok\":false,\"error\":\"Tin nhắn không còn trong bộ nhớ tạm — vui lòng làm mới Hộp thư.\"}");
                    return;
                }
            }
            else if (_lastMustRespondNewsRef != null)
            {
                newsRef = _lastMustRespondNewsRef;
                btns = _lastMustRespondNewsButtons;
            }

            if (newsRef == null)
            {
                finish("{\"ok\":false,\"error\":\"Không tìm thấy tin nhắn tương ứng trong bộ nhớ tạm — vui lòng làm mới Hộp thư.\"}");
                return;
            }

            CaptureSaveGuid(newsRef);

            NewsResponseButton chosen = null;
            if (btns != null && btns.Count > 0)
            {
                if (buttonIndex >= 0 && buttonIndex < btns.Count)
                {
                    chosen = btns[buttonIndex];
                }
                else if (hasRespId && hasRespVal)
                {
                    for (int i = 0; i < btns.Count; i++)
                    {
                        if (btns[i].ResponseId == reqRespId && btns[i].ResponseValue == reqRespVal)
                        {
                            chosen = btns[i];
                            break;
                        }
                    }
                }
            }

            if (chosen == null && hasRespId && hasRespVal)
            {
                chosen = new NewsResponseButton
                {
                    Index = buttonIndex >= 0 ? buttonIndex : 0,
                    Title = $"Phản hồi #{reqRespId}:{reqRespVal}",
                    ResponseId = reqRespId,
                    ResponseValue = reqRespVal
                };
            }

            if (chosen == null)
            {
                finish("{\"ok\":false,\"error\":\"Không tìm thấy nút phản hồi khớp với lựa chọn.\"}");
                return;
            }

            ExecuteNewsResponseCore(newsRef, chosen, (ok, btnTitle, rErr) =>
            {
                if (!ok)
                {
                    finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(rErr ?? "Không thể gửi phản hồi tin nhắn vào FM27.")}}}");
                    return;
                }

                if (messageId != 0L)
                    _portalInboxBtnsById.Remove(messageId);

                Plugin.WriteLog($"[PortalInbox] Responded msg={messageId} btn={chosen.Index} ('{btnTitle}')");
                finish($"{{\"ok\":true,\"messageId\":{MiniJson.Num(messageId)},\"buttonIndex\":{MiniJson.Num(chosen.Index)},\"summary\":{MiniJson.Esc(btnTitle)}}}");
            });
        }

        // ==================== POST /api/inbox/action ====================
        private void HandlePortalInboxAction(string body, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(json);
            };

            if (!EnsureSubsystems(out var err))
            {
                finish($"{{\"ok\":false,\"error\":{MiniJson.Esc(err)}}}");
                return;
            }
            if (_readOnlyMode)
            {
                finish(ReadOnlyModeErrorJson);
                return;
            }

            var dict = MiniJson.ParseFlatObject(body ?? "");
            if (!PortalInboxHelper.TryValidateInboxActionOp(GetDictVal(dict, "op", "action"), out string op))
            {
                finish("{\"ok\":false,\"error\":\"Thao tác Hộp thư không hợp lệ (hỗ trợ: mark_all_read, mark_all_unread, conversation_reply, acknowledge_all_advice, apply_all_advice, mark_read, mark_unread).\"}");
                return;
            }

            string valRaw = GetDictVal(dict, "value", "replyIndex", "index").Trim();
            int replyIndex = 0;
            if (int.TryParse(valRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedReply))
            {
                if (parsedReply < 0) parsedReply = 0;
                if (parsedReply > 15) parsedReply = 15;
                replyIndex = parsedReply;
            }

            string msgIdRaw = GetDictVal(dict, "messageId", "id", "uid").Trim();
            long messageId = 0L;
            long.TryParse(msgIdRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out messageId);

            EnsureContextRefsThen(() =>
            {
                if (_cachedMgrRef != null)
                    CaptureSaveGuid(_cachedMgrRef);

                InteropReference gameRef = null;
                try { gameRef = GameReference.Instance; } catch { }

                switch (op)
                {
                    case "mark_all_read":
                        ResolveSubRefAndSendEvent(
                            _cachedMgrRef ?? gameRef,
                            new[] { "Portal", "Inbox" },
                            InteropEventIDs.EventFmxMarkAllHumanMessagesAsRead,
                            TypedValue.Null,
                            op,
                            finish,
                            true);
                        return;

                    case "mark_all_unread":
                        ResolveSubRefAndSendEvent(
                            _cachedMgrRef ?? gameRef,
                            new[] { "Portal", "Inbox" },
                            InteropEventIDs.EventFmxMarkAllHumanMessagesAsUnread,
                            TypedValue.Null,
                            op,
                            finish,
                            true);
                        return;

                    case "conversation_reply":
                        ResolveSubRefAndSendEvent(
                            _cachedMgrRef ?? _cachedTeamRef ?? gameRef,
                            new[] { "ConversationEditSession" },
                            InteropEventIDs.EventFmxConversationReplySelected,
                            TypedValue.Create(replyIndex),
                            op,
                            finish,
                            true);
                        return;

                    case "acknowledge_all_advice":
                        SendTypedInteropEvent(
                            InteropEventIDs.EventFmxAcknowledgeAllAdvice,
                            _cachedClubRef ?? _cachedTeamRef ?? gameRef,
                            TypedValue.Null,
                            op,
                            finish);
                        return;

                    case "apply_all_advice":
                        SendTypedInteropEvent(
                            InteropEventIDs.EventFmxApplyAllAdvice,
                            _cachedClubRef ?? _cachedTeamRef ?? gameRef,
                            TypedValue.Null,
                            op,
                            finish);
                        return;

                    case "mark_read":
                    case "mark_unread":
                    {
                        PortalInboxEnsureCacheForSave();
                        if (messageId == 0L || !_portalInboxRefById.TryGetValue(messageId, out var targetMsgRef) || targetMsgRef == null)
                        {
                            finish("{\"ok\":false,\"error\":\"Không tìm thấy tin nhắn cần đánh dấu — vui lòng làm mới Hộp thư.\"}");
                            return;
                        }
                        CaptureSaveGuid(targetMsgRef);
                        var ev = op == "mark_read"
                            ? InteropEventIDs.EventFmxMarkPortalMessageAsRead
                            : InteropEventIDs.EventFmxMarkPortalMessageAsUnread;
                        SendTypedInteropEvent(ev, targetMsgRef, TypedValue.Null, op, finish);
                        return;
                    }

                    default:
                        finish("{\"ok\":false,\"error\":\"Unsupported inbox action\"}");
                        return;
                }
            });
        }
    }
}
