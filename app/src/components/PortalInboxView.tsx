import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileSignature,
  HeartPulse,
  Inbox,
  Loader2,
  Lock,
  Mail,
  MailOpen,
  Megaphone,
  MessageSquare,
  Radar,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Tag,
  WifiOff,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";
import {
  INBOX_SCOPE_OPTIONS,
  PORTAL_INBOX_CATEGORIES,
  classifyResponseButtonTone,
  countInboxCategories,
  filterInboxMessages,
  formatInboxParagraphs,
  getInboxCategoryMeta,
  isMessageActionable,
  sortInboxMessages,
  type PortalInboxButton,
  type PortalInboxFilterCategory,
  type PortalInboxMessage,
  type PortalInboxResponse,
  type PortalInboxScope,
  type ResponseButtonTone,
} from "../utils/portalInbox";

export interface PortalInboxViewProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  gameDate?: string;
  onLoadMessages: (
    limit?: number,
    scope?: string
  ) => Promise<PortalInboxResponse>;
  onRespondMessage: (params: {
    messageId: number;
    buttonIndex: number;
    responseId?: number;
    responseValue?: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRunInboxAction: (
    op: string,
    value?: number,
    label?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onToast: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

const CONVERSATION_REPLIES: ReadonlyArray<{
  index: number;
  label: string;
  hint: string;
}> = [
  { index: 0, label: "Phương án 1", hint: "Tích cực / Khẳng định (#0)" },
  { index: 1, label: "Phương án 2", hint: "Trung lập / Cân bằng (#1)" },
  { index: 2, label: "Phương án 3", hint: "Thận trọng / Giải thích (#2)" },
  { index: 3, label: "Phương án 4", hint: "Cứng rắn / Từ chối (#3)" },
];

const DEFAULT_FETCH_LIMIT = 30;

function renderCategoryIcon(
  category: PortalInboxFilterCategory,
  className = "w-3.5 h-3.5"
): React.ReactNode {
  switch (category) {
    case "must_respond":
      return <AlertTriangle className={className} />;
    case "transfer":
      return <ArrowRightLeft className={className} />;
    case "injury":
      return <HeartPulse className={className} />;
    case "scout":
      return <Radar className={className} />;
    case "contract":
      return <FileSignature className={className} />;
    case "media":
      return <Megaphone className={className} />;
    case "general":
      return <Mail className={className} />;
    default:
      return <Inbox className={className} />;
  }
}

function getResponseButtonToneClasses(
  tone: ResponseButtonTone,
  dark: boolean
): string {
  switch (tone) {
    case "emerald":
      return dark
        ? "bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-200"
        : "bg-emerald-500/14 hover:bg-emerald-500/24 text-emerald-800";
    case "rose":
      return dark
        ? "bg-rose-500/18 hover:bg-rose-500/28 text-rose-200"
        : "bg-rose-500/14 hover:bg-rose-500/24 text-rose-800";
    case "amber":
      return dark
        ? "bg-amber-500/18 hover:bg-amber-500/28 text-amber-200"
        : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-900";
    default:
      return "btn-tonal";
  }
}

function renderResponseToneIcon(tone: ResponseButtonTone): React.ReactNode {
  switch (tone) {
    case "emerald":
      return <CheckCircle2 className="w-4 h-4 shrink-0" />;
    case "rose":
      return <XCircle className="w-4 h-4 shrink-0" />;
    case "amber":
      return <AlertTriangle className="w-4 h-4 shrink-0" />;
    default:
      return <Send className="w-4 h-4 shrink-0" />;
  }
}

function isInGameOnlyPriorityMessage(msg: PortalInboxMessage): boolean {
  return Boolean(
    msg.isPriority &&
      !msg.hasResponded &&
      (!Array.isArray(msg.buttons) || msg.buttons.length === 0)
  );
}

function formatMessageListTimestamp(msg: PortalInboxMessage): string {
  const time = (msg.timeSent ?? "").trim();
  const age = (msg.ageText ?? "").trim();
  const date = (msg.date ?? "").trim();
  if (time && age) {
    return age.includes(time) ? age : `${time} · ${age}`;
  }
  if (time && date) {
    return date.includes(time) ? date : `${date} · ${time}`;
  }
  return age || time || date;
}

export const PortalInboxView: React.FC<PortalInboxViewProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  gameDate,
  onLoadMessages,
  onRespondMessage,
  onRunInboxAction,
  onToast,
}) => {
  const [scope, setScope] = useState<PortalInboxScope>("all");
  const [activeCategory, setActiveCategory] =
    useState<PortalInboxFilterCategory>("all");
  const [query, setQuery] = useState("");
  const [mustRespondOnly, setMustRespondOnly] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [messages, setMessages] = useState<PortalInboxMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [agendaTaskCount, setAgendaTaskCount] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [respondingKey, setRespondingKey] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>("");

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const prevGameDateRef = useRef<string | undefined>(gameDate);
  const busyActionRef = useRef<string | null>(busyAction);
  busyActionRef.current = busyAction;
  const respondingKeyRef = useRef<string | null>(respondingKey);
  respondingKeyRef.current = respondingKey;

  const onLoadMessagesRef = useRef(onLoadMessages);
  onLoadMessagesRef.current = onLoadMessages;
  const onRespondMessageRef = useRef(onRespondMessage);
  onRespondMessageRef.current = onRespondMessage;
  const onRunInboxActionRef = useRef(onRunInboxAction);
  onRunInboxActionRef.current = onRunInboxAction;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  const loadInbox = useCallback(
    async (opts?: { silent?: boolean; scopeOverride?: PortalInboxScope }) => {
      if (!connected) {
        setMessages([]);
        setUnreadCount(0);
        setAgendaTaskCount(0);
        setLoadError(null);
        return;
      }

      const targetScope = opts?.scopeOverride ?? scope;
      const reqSeq = ++requestSeqRef.current;
      if (!opts?.silent) setLoading(true);
      setLoadError(null);

      try {
        const res = await onLoadMessagesRef.current(
          DEFAULT_FETCH_LIMIT,
          targetScope
        );
        if (!mountedRef.current || reqSeq !== requestSeqRef.current) return;

        if (!res || !res.ok) {
          const msg = res?.error || "Không thể đọc Hộp thư từ FM27.";
          setLoadError(msg);
          return;
        }

        const sorted = sortInboxMessages(res.messages ?? []);
        setMessages(sorted);
        setUnreadCount(
          typeof res.unreadCount === "number" ? res.unreadCount : 0
        );
        setAgendaTaskCount(
          typeof res.agendaTaskCount === "number" && res.agendaTaskCount > 0
            ? res.agendaTaskCount
            : 0
        );
        setLastUpdatedAt(
          new Date().toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );

        setSelectedId((prev) => {
          if (prev !== null && sorted.some((m) => m.id === prev)) {
            return prev;
          }
          return sorted.length > 0 ? sorted[0].id : null;
        });
      } catch (err) {
        if (!mountedRef.current || reqSeq !== requestSeqRef.current) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Lỗi kết nối khi tải Hộp thư FM27."
        );
      } finally {
        if (mountedRef.current && reqSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [connected, scope]
  );

  useEffect(() => {
    if (connected) {
      void loadInbox();
    } else {
      setMessages([]);
      setUnreadCount(0);
      setAgendaTaskCount(0);
      setSelectedId(null);
      setLoadError(null);
    }
  }, [connected, scope, loadInbox]);

  // Silent auto-reload whenever FM27 gameDate advances (e.g. via Qua ngày / Auto)
  useEffect(() => {
    const prev = prevGameDateRef.current;
    prevGameDateRef.current = gameDate;
    if (connected && gameDate && prev && prev !== gameDate) {
      void loadInbox({ silent: true });
    }
  }, [connected, gameDate, loadInbox]);

  // Gentle periodic silent sync (15s) while visible & idle so in-game advances stay live
  useEffect(() => {
    if (!connected) return;
    const intervalId = window.setInterval(() => {
      if (
        !mountedRef.current ||
        busyActionRef.current !== null ||
        respondingKeyRef.current !== null ||
        (typeof document !== "undefined" && document.visibilityState !== "visible")
      ) {
        return;
      }
      void loadInbox({ silent: true });
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, [connected, loadInbox]);

  const scheduleAutoRefresh = useCallback(
    (delayMs = 450) => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void loadInbox({ silent: true });
      }, delayMs);
    },
    [loadInbox]
  );

  const categoryCounts = useMemo(
    () => countInboxCategories(messages),
    [messages]
  );

  const filteredMessages = useMemo(
    () =>
      filterInboxMessages(messages, {
        category: activeCategory,
        query,
        mustRespondOnly,
        unreadOnly,
      }),
    [messages, activeCategory, query, mustRespondOnly, unreadOnly]
  );

  const selectedMessage = useMemo(() => {
    if (filteredMessages.length === 0) return null;
    if (selectedId !== null) {
      const exact = filteredMessages.find((m) => m.id === selectedId);
      if (exact) return exact;
    }
    return filteredMessages[0];
  }, [filteredMessages, selectedId]);

  const bodyParagraphs = useMemo(
    () => (selectedMessage ? formatInboxParagraphs(selectedMessage.body) : []),
    [selectedMessage]
  );

  const tagList = useMemo(() => {
    if (!selectedMessage?.tags) return [];
    return selectedMessage.tags
      .split(",")
      .map((t) => t.trim())
      .filter((t) => Boolean(t) && !/^\d+$/.test(t));
  }, [selectedMessage]);

  const scopeOptions: ReadonlyArray<AppSelectOption> = useMemo(
    () =>
      INBOX_SCOPE_OPTIONS.map((opt) => ({
        value: opt.value,
        label: opt.label,
        hint: opt.hint,
      })),
    []
  );

  const handleRespondButton = useCallback(
    async (msg: PortalInboxMessage, btn: PortalInboxButton) => {
      if (readOnlyMode) {
        onToastRef.current(
          "Chế độ Chỉ Đọc đang bật",
          "Tắt khóa Chỉ Đọc ở thanh tiêu đề để gửi phản hồi vào FM27.",
          "warning"
        );
        return;
      }
      if (!connected) {
        onToastRef.current("Chưa kết nối FM27", "Hãy mở FM27 và vào file save.", "error");
        return;
      }

      const key = `${msg.id}:${btn.index}:${btn.responseId}:${btn.responseValue}`;
      setRespondingKey(key);
      try {
        const res = await onRespondMessageRef.current({
          messageId: msg.id,
          buttonIndex: btn.index,
          responseId: btn.responseId,
          responseValue: btn.responseValue,
        });
        if (!mountedRef.current) return;
        if (res?.ok) {
          onToastRef.current(
            "Đã gửi phản hồi trực tiếp vào FM27",
            `${btn.title}${msg.title ? ` — ${msg.title}` : ""}`,
            "success"
          );
          // Optimistically mark responded while FM27 updates Portal state
          setMessages((prev) =>
            prev.map((item) =>
              item.id === msg.id
                ? { ...item, hasResponded: true, isRead: true, buttons: [] }
                : item
            )
          );
          scheduleAutoRefresh(500);
        } else {
          onToastRef.current(
            "Không thể gửi phản hồi",
            res?.error || "FM27 chưa chấp nhận nút phản hồi này.",
            "error"
          );
        }
      } catch (err) {
        if (!mountedRef.current) return;
        onToastRef.current(
          "Lỗi gửi phản hồi",
          err instanceof Error ? err.message : "Lỗi không xác định.",
          "error"
        );
      } finally {
        if (mountedRef.current) {
          setRespondingKey(null);
        }
      }
    },
    [connected, readOnlyMode, scheduleAutoRefresh]
  );

  const handleInboxAction = useCallback(
    async (op: string, label: string, value?: number) => {
      if (readOnlyMode) {
        onToastRef.current(
          "Chế độ Chỉ Đọc đang bật",
          "Tắt khóa Chỉ Đọc để thực hiện thao tác lên Hộp thư FM27.",
          "warning"
        );
        return;
      }
      if (!connected) {
        onToastRef.current("Chưa kết nối FM27", "Hãy mở FM27 trước.", "error");
        return;
      }

      const actionKey = `${op}:${value ?? ""}`;
      setBusyAction(actionKey);
      try {
        const res = await onRunInboxActionRef.current(op, value, label);
        if (!mountedRef.current) return;
        if (res?.ok) {
          onToastRef.current("Thao tác Hộp thư thành công", label, "success");
          if (op === "mark_all_read") {
            setUnreadCount(0);
            setMessages((prev) => prev.map((m) => ({ ...m, isRead: true })));
          }
          scheduleAutoRefresh(450);
        } else {
          onToastRef.current(
            "Thao tác chưa thực hiện được",
            res?.error || `FM27 không phản hồi lệnh '${label}'.`,
            "error"
          );
        }
      } catch (err) {
        if (!mountedRef.current) return;
        onToastRef.current(
          "Lỗi thao tác Hộp thư",
          err instanceof Error ? err.message : "Lỗi không xác định.",
          "error"
        );
      } finally {
        if (mountedRef.current) {
          setBusyAction(null);
        }
      }
    },
    [connected, readOnlyMode, scheduleAutoRefresh]
  );

  const clearAllFilters = () => {
    setActiveCategory("all");
    setQuery("");
    setMustRespondOnly(false);
    setUnreadOnly(false);
  };

  const hasActiveFilters =
    activeCategory !== "all" ||
    query.trim().length > 0 ||
    mustRespondOnly ||
    unreadOnly;

  const actionableCount = categoryCounts.must_respond;
  const urgentActionCount = Math.max(agendaTaskCount, actionableCount);

  return (
    <div className="space-y-4 animate-enter">
      {/* Top Hero Header & Toolbar */}
      <section className="surface-hero rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Inbox className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight ink-primary">
                  Hộp thư &amp; Hội thoại FM27
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                    unreadCount > 0
                      ? dark
                        ? "bg-emerald-500/18 text-emerald-300"
                        : "bg-emerald-500/14 text-emerald-800"
                      : "surface-elevated ink-secondary"
                  }`}
                >
                  <Mail className="w-3 h-3" />
                  {unreadCount} chưa đọc
                </span>
                {urgentActionCount > 0 && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                      dark
                        ? "bg-amber-500/20 text-amber-200"
                        : "bg-amber-500/16 text-amber-900"
                    }`}
                    title={
                      agendaTaskCount > 0
                        ? `${agendaTaskCount} nhiệm vụ FM27 Agenda · ${actionableCount} tin cần phản hồi`
                        : undefined
                    }
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    {actionableCount > 0
                      ? `${urgentActionCount} cần phản hồi`
                      : `${agendaTaskCount} nhiệm vụ`}
                  </span>
                )}
                {readOnlyMode && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      dark
                        ? "bg-rose-500/18 text-rose-300"
                        : "bg-rose-500/12 text-rose-700"
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    Chỉ đọc
                  </span>
                )}
              </div>
              <p className="text-xs ink-secondary mt-1">
                Đọc tin nhắn trực tiếp từ FM27 Portal, lọc theo chủ đề và bấm
                nút phản hồi gốc ngay trong Studio.
                {lastUpdatedAt ? ` · Cập nhật lúc ${lastUpdatedAt}` : ""}
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48">
              <AppSelect
                value={scope}
                onChange={(val) => setScope(val as PortalInboxScope)}
                options={scopeOptions}
                size="sm"
                disabled={!connected || loading}
                aria-label="Phạm vi tin nhắn Hộp thư"
              />
            </div>

            <button
              type="button"
              disabled={!connected || readOnlyMode || busyAction !== null}
              onClick={() =>
                void handleInboxAction(
                  "mark_all_read",
                  "Đánh dấu đã đọc tất cả tin nhắn"
                )
              }
              className="btn-tonal h-8 px-3 rounded-xl text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              title="Đánh dấu toàn bộ Hộp thư FM27 là đã đọc"
            >
              {busyAction === "mark_all_read:" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5 text-emerald-500" />
              )}
              <span>Đánh dấu đã đọc tất cả</span>
            </button>

            <button
              type="button"
              disabled={!connected || readOnlyMode || busyAction !== null}
              onClick={() =>
                void handleInboxAction(
                  "mark_all_unread",
                  "Đánh dấu chưa đọc tất cả"
                )
              }
              className="btn-ghost h-8 px-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              title="Đánh dấu tất cả tin nhắn là chưa đọc"
            >
              {busyAction === "mark_all_unread:" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mail className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Chưa đọc tất cả</span>
            </button>

            <button
              type="button"
              disabled={!connected || readOnlyMode || busyAction !== null}
              onClick={() =>
                void handleInboxAction(
                  "apply_all_advice",
                  "Áp dụng toàn bộ Cố vấn BHL"
                )
              }
              className="btn-tonal h-8 px-3 rounded-xl text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              title="Áp dụng tất cả đề xuất cố vấn từ Ban huấn luyện"
            >
              {busyAction === "apply_all_advice:" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>Áp dụng cố vấn</span>
            </button>

            <button
              type="button"
              disabled={!connected || readOnlyMode || busyAction !== null}
              onClick={() =>
                void handleInboxAction(
                  "acknowledge_all_advice",
                  "Xác nhận đã xem toàn bộ Cố vấn BHL"
                )
              }
              className="btn-ghost h-8 px-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              title="Xác nhận (Acknowledge) toàn bộ lời khuyên BHL"
            >
              {busyAction === "acknowledge_all_advice:" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden xl:inline">Xác nhận cố vấn</span>
            </button>

            <button
              type="button"
              disabled={!connected || loading}
              onClick={() => void loadInbox()}
              className="btn-primary h-8 px-3 rounded-xl text-xs inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              title="Làm mới danh sách tin nhắn từ FM27"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Search & Quick Toggle Row */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="surface-well rounded-xl h-9 px-3 flex items-center gap-2 flex-1 min-w-[220px]">
            <Search className="w-4 h-4 ink-muted shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tiêu đề, nội dung, cầu thủ, hoặc nút phản hồi..."
              className="bg-transparent w-full text-xs ink-primary placeholder:ink-muted focus:outline-none"
              aria-label="Tìm kiếm trong Hộp thư"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="btn-ghost w-5 h-5 rounded-md inline-flex items-center justify-center cursor-pointer"
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMustRespondOnly((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
              mustRespondOnly
                ? dark
                  ? "bg-amber-500/22 text-amber-200"
                  : "bg-amber-500/18 text-amber-900"
                : "btn-tonal ink-secondary"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Chỉ Cần phản hồi</span>
          </button>

          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`h-9 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
              unreadOnly
                ? "bg-accent-soft text-accent"
                : "btn-tonal ink-secondary"
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Chỉ Chưa đọc</span>
          </button>
        </div>

        {/* Category Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {PORTAL_INBOX_CATEGORIES.map((cat) => {
            const meta = getInboxCategoryMeta(cat);
            const count = categoryCounts[cat];
            const isActive = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`h-8 px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ${
                  isActive ? meta.chipActiveClass : "btn-ghost ink-secondary"
                }`}
              >
                {renderCategoryIcon(cat, "w-3.5 h-3.5")}
                <span>{meta.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-md text-[11px] tabular-nums ${
                    isActive
                      ? "bg-black/10 dark:bg-white/15 font-semibold"
                      : "surface-elevated ink-muted"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Error Banner */}
      {loadError && (
        <div
          className={`rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs ${
            dark
              ? "bg-rose-500/15 text-rose-200"
              : "bg-rose-500/12 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadInbox()}
            className="btn-tonal h-7 px-2.5 rounded-lg text-xs shrink-0 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Split-Pane Mail Reader Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Pane: Scrollable Message List */}
        <div className="lg:col-span-5 surface-card rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 surface-elevated flex items-center justify-between gap-2">
            <span className="text-xs font-semibold ink-secondary tabular-nums">
              Hiển thị {filteredMessages.length} / {messages.length} tin nhắn
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs text-accent hover:underline cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>

          {!connected ? (
            <div className="p-8 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
                <WifiOff className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold ink-primary">
                Chưa kết nối FM27 Bridge
              </p>
              <p className="text-xs ink-secondary">
                Mở FM27 và tải file save để đọc Hộp thư trực tiếp từ Studio.
              </p>
            </div>
          ) : loading && messages.length === 0 ? (
            <div className="p-4 space-y-2.5">
              {[0, 1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="surface-well rounded-xl p-3.5 space-y-2 animate-pulse"
                >
                  <div className="h-3.5 w-3/4 rounded-md surface-elevated" />
                  <div className="h-3 w-1/2 rounded-md surface-elevated" />
                  <div className="flex gap-2 pt-1">
                    <div className="h-4 w-16 rounded-md surface-elevated" />
                    <div className="h-4 w-12 rounded-md surface-elevated" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
                <MailOpen className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold ink-primary">
                  {messages.length === 0
                    ? "Hộp thư hiện không có tin nhắn mới"
                    : "Không có tin nhắn khớp bộ lọc"}
                </p>
                <p className="text-xs ink-secondary mt-1">
                  {messages.length === 0
                    ? "Thử chuyển phạm vi sang 'Tất cả tin gần đây' hoặc bấm Làm mới."
                    : "Thử xóa từ khóa tìm kiếm hoặc chọn danh mục 'Tất cả'."}
                </p>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="btn-tonal h-8 px-3 rounded-xl text-xs cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-[650px] overflow-y-auto p-2 space-y-1">
              {filteredMessages.map((msg) => {
                const isSelected = selectedMessage?.id === msg.id;
                const meta = getInboxCategoryMeta(msg.category);
                const actionable = isMessageActionable(msg);
                const inGameOnly = isInGameOnlyPriorityMessage(msg);
                const enabledBtnCount = msg.buttons.filter(
                  (b) => b.enabled
                ).length;
                const senderLabel = (msg.sender || msg.subtitle || "").trim();
                const fallbackPreview = !senderLabel ? msg.body : "";
                const timestampLabel = formatMessageListTimestamp(msg);

                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setSelectedId(msg.id)}
                    className={`w-full text-left rounded-xl p-3 transition cursor-pointer flex flex-col gap-1.5 ${
                      isSelected
                        ? "bg-accent-soft"
                        : "row-zebra row-interactive"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                            actionable
                              ? "bg-amber-500"
                              : !msg.isRead
                                ? "bg-emerald-500"
                                : "bg-transparent"
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`text-xs leading-snug line-clamp-2 ${
                            !msg.isRead || actionable
                              ? "font-semibold ink-primary"
                              : "font-medium ink-secondary"
                          }`}
                        >
                          {msg.title || msg.taskTitle || `Tin nhắn #${msg.id}`}
                        </span>
                      </div>
                      {timestampLabel && (
                        <span className="text-[11px] ink-muted shrink-0 tabular-nums whitespace-nowrap">
                          {timestampLabel}
                        </span>
                      )}
                    </div>

                    {senderLabel ? (
                      <p className="text-[11px] font-medium ink-secondary line-clamp-1 pl-4">
                        {senderLabel}
                      </p>
                    ) : fallbackPreview ? (
                      <p className="text-[11px] ink-muted line-clamp-1 pl-4">
                        {fallbackPreview}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5 pl-4 pt-0.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold ${meta.badgeClass}`}
                      >
                        {inGameOnly && msg.category === "must_respond"
                          ? "Xử lý trong game"
                          : meta.shortLabel}
                      </span>

                      {inGameOnly && msg.category !== "must_respond" && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold ${
                            dark
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-amber-500/15 text-amber-900"
                          }`}
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Xử lý trong game
                        </span>
                      )}

                      {enabledBtnCount > 0 && !msg.hasResponded && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold tabular-nums ${
                            dark
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-amber-500/15 text-amber-900"
                          }`}
                        >
                          <Zap className="w-2.5 h-2.5" />
                          {enabledBtnCount} phản hồi
                        </span>
                      )}

                      {msg.hasResponded && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium ${
                            dark
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-emerald-500/12 text-emerald-700"
                          }`}
                        >
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          Đã trả lời
                        </span>
                      )}

                      {msg.deadlineText && actionable && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] surface-elevated ink-secondary">
                          <Clock className="w-2.5 h-2.5" />
                          {msg.deadlineText}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Pane: Message Reader + Live Native Response Buttons + Conversation Reply Bar */}
        <div className="lg:col-span-7 space-y-4">
          <div className="surface-card rounded-2xl p-5 space-y-5 min-h-[420px] flex flex-col justify-between">
            {selectedMessage ? (
              <>
                <div className="space-y-4">
                  {/* Reader Header */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(() => {
                          const meta = getInboxCategoryMeta(
                            selectedMessage.category
                          );
                          const inGameOnly =
                            isInGameOnlyPriorityMessage(selectedMessage);
                          return (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold ${meta.badgeClass}`}
                            >
                              {renderCategoryIcon(
                                selectedMessage.category,
                                "w-3.5 h-3.5"
                              )}
                              {inGameOnly &&
                              selectedMessage.category === "must_respond"
                                ? "Xử lý trong game"
                                : meta.label}
                            </span>
                          );
                        })()}

                        {selectedMessage.isPriority &&
                          !selectedMessage.hasResponded && (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold ${
                                dark
                                  ? "bg-amber-500/20 text-amber-200"
                                  : "bg-amber-500/16 text-amber-900"
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {isInGameOnlyPriorityMessage(selectedMessage) &&
                              selectedMessage.category !== "must_respond"
                                ? "Xử lý trong game"
                                : "Ưu tiên"}
                            </span>
                          )}

                        {selectedMessage.deadlineText &&
                          isMessageActionable(selectedMessage) && (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium ${
                                dark
                                  ? "bg-rose-500/16 text-rose-200"
                                  : "bg-rose-500/12 text-rose-800"
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              {selectedMessage.deadlineText}
                            </span>
                          )}

                        {selectedMessage.hasResponded && (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold ${
                              dark
                                ? "bg-emerald-500/18 text-emerald-300"
                                : "bg-emerald-500/14 text-emerald-800"
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Đã phản hồi
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs ink-muted tabular-nums">
                        {selectedMessage.date && (
                          <span>{selectedMessage.date}</span>
                        )}
                        {selectedMessage.timeSent && (
                          <span>
                            {selectedMessage.date ? "· " : ""}
                            {selectedMessage.timeSent}
                          </span>
                        )}
                        {selectedMessage.ageText &&
                          selectedMessage.ageText !== selectedMessage.timeSent && (
                            <span>({selectedMessage.ageText})</span>
                          )}
                        {selectedMessage.uid > 0 && (
                          <span className="font-mono-code text-[11px] px-1.5 py-0.5 rounded-md surface-elevated">
                            #{selectedMessage.uid}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold tracking-tight ink-primary leading-snug">
                        {selectedMessage.title ||
                          selectedMessage.taskTitle ||
                          `Tin nhắn #${selectedMessage.id}`}
                      </h3>
                      {(selectedMessage.sender || selectedMessage.subtitle) && (
                        <p className="text-xs font-medium ink-secondary mt-1">
                          {selectedMessage.sender || selectedMessage.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Message Body */}
                  <div className="surface-well rounded-xl p-4 space-y-3">
                    {bodyParagraphs.length > 0 ? (
                      bodyParagraphs.map((para, idx) => (
                        <p
                          key={idx}
                          className="text-sm leading-relaxed ink-primary whitespace-pre-wrap"
                        >
                          {para}
                        </p>
                      ))
                    ) : (
                      <p className="text-xs ink-muted italic">
                        Tin nhắn này không có phần nội dung chi tiết bổ sung.
                      </p>
                    )}

                    {tagList.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2">
                        <Tag className="w-3 h-3 ink-muted" />
                        {tagList.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-lg text-[11px] surface-elevated ink-secondary"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Native Response Buttons Bar */}
                <div className="surface-elevated rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-accent" />
                      <span className="text-xs font-bold uppercase tracking-wider ink-primary">
                        Nút phản hồi gốc từ FM27
                      </span>
                    </div>
                    <span className="text-[11px] ink-muted">
                      Bấm 1 lần để gửi thẳng vào game &amp; tự làm mới Hộp thư
                    </span>
                  </div>

                  {selectedMessage.buttons.length > 0 &&
                  !selectedMessage.hasResponded ? (
                    <div className="flex flex-wrap gap-2">
                      {selectedMessage.buttons.map((btn) => {
                        const tone = classifyResponseButtonTone(
                          btn.title,
                          btn.subtitle
                        );
                        const btnKey = `${selectedMessage.id}:${btn.index}:${btn.responseId}:${btn.responseValue}`;
                        const isSending = respondingKey === btnKey;
                        const disabled =
                          !btn.enabled ||
                          !connected ||
                          readOnlyMode ||
                          respondingKey !== null;

                        return (
                          <button
                            key={btnKey}
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              void handleRespondButton(selectedMessage, btn)
                            }
                            className={`rounded-xl px-3.5 py-2.5 text-left transition inline-flex items-center gap-2.5 disabled:opacity-45 cursor-pointer ${getResponseButtonToneClasses(
                              tone,
                              dark
                            )}`}
                          >
                            {isSending ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              renderResponseToneIcon(tone)
                            )}
                            <span className="flex flex-col">
                              <span className="text-xs font-semibold leading-tight">
                                {btn.title}
                              </span>
                              {btn.subtitle && (
                                <span className="text-[11px] opacity-80 mt-0.5 leading-tight">
                                  {btn.subtitle}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : selectedMessage.hasResponded ? (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs inline-flex items-center gap-2 ${
                        dark
                          ? "bg-emerald-500/14 text-emerald-300"
                          : "bg-emerald-500/12 text-emerald-800"
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Tin nhắn này đã được phản hồi trong FM27.</span>
                    </div>
                  ) : isInGameOnlyPriorityMessage(selectedMessage) ? (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                        dark
                          ? "bg-amber-500/14 text-amber-200"
                          : "bg-amber-500/12 text-amber-900"
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Mục này yêu cầu thao tác trực tiếp trên màn hình FM27
                        (ví dụ chọn danh sách cầu thủ U21 / lời hứa).
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs ink-muted">
                      Tin nhắn dạng thông báo — không có nút phản hồi bắt buộc
                      từ FM27 Portal.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="my-auto py-12 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
                  <Inbox className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold ink-primary">
                  Chọn một tin nhắn ở cột bên trái để xem chi tiết
                </p>
                <p className="text-xs ink-secondary max-w-md mx-auto">
                  Mọi tin nhắn Cần phản hồi (chấn thương, đề nghị chuyển nhượng,
                  hợp đồng, cố vấn BHL...) sẽ hiển thị nút xử lý trực tiếp tại
                  đây.
                </p>
              </div>
            )}
          </div>

          {/* Quick Conversation Reply Bar (0..3) */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                  <MessageSquare className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold ink-primary">
                    Phản hồi nhanh Hội thoại cầu thủ / BHL đang mở
                  </h4>
                  <p className="text-[11px] ink-muted">
                    Gửi lựa chọn trả lời trực tiếp (chỉ số 0..3) khi màn hình
                    hội thoại đang mở trong FM27
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CONVERSATION_REPLIES.map((reply) => {
                const key = `conversation_reply:${reply.index}`;
                const isBusy = busyAction === key;
                return (
                  <button
                    key={reply.index}
                    type="button"
                    disabled={!connected || readOnlyMode || busyAction !== null}
                    onClick={() =>
                      void handleInboxAction(
                        "conversation_reply",
                        `Chọn ${reply.label} trong hội thoại FM27`,
                        reply.index
                      )
                    }
                    className="btn-tonal rounded-xl px-3 py-2.5 text-left transition flex flex-col gap-0.5 disabled:opacity-45 cursor-pointer"
                    title={reply.hint}
                  >
                    <span className="flex items-center justify-between gap-1 text-xs font-semibold ink-primary">
                      <span>{reply.label}</span>
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                      ) : (
                        <span className="font-mono-code text-[10px] px-1.5 py-0.5 rounded-md surface-well ink-muted">
                          #{reply.index}
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] ink-muted truncate">
                      {reply.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
