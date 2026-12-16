import { matchesQuery, normalizeSearch } from "./text";

export type PortalInboxCategory =
  | "must_respond"
  | "transfer"
  | "injury"
  | "scout"
  | "contract"
  | "media"
  | "general";

export type PortalInboxFilterCategory = "all" | PortalInboxCategory;

export type PortalInboxScope = "unread" | "new" | "priority" | "all";

export type PortalInboxTone =
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "violet"
  | "slate";

export type ResponseButtonTone = "emerald" | "rose" | "amber" | "neutral";

export interface PortalInboxButton {
  index: number;
  title: string;
  subtitle?: string;
  enabled: boolean;
  responseId: number;
  responseValue: number;
}

export interface PortalInboxMessage {
  id: number;
  uid: number;
  title: string;
  subtitle: string;
  body: string;
  date: string;
  ageText: string;
  timeSent: string;
  isRead: boolean;
  isPriority: boolean;
  isImportant: boolean;
  canRespond: boolean;
  hasResponded: boolean;
  taskTitle?: string;
  deadlineText: string;
  tags?: string;
  category: PortalInboxCategory;
  buttons: PortalInboxButton[];
}

export interface PortalInboxResponse {
  ok: boolean;
  unreadCount: number;
  totalReturned: number;
  scope?: PortalInboxScope;
  messages: PortalInboxMessage[];
  error?: string;
}

export interface InboxCategoryMeta {
  id: PortalInboxFilterCategory;
  label: string;
  shortLabel: string;
  tone: PortalInboxTone;
  badgeClass: string;
  dotClass: string;
  chipActiveClass: string;
}

export interface InboxFilterOptions {
  category?: PortalInboxFilterCategory;
  query?: string;
  mustRespondOnly?: boolean;
  unreadOnly?: boolean;
}

export const PORTAL_INBOX_CATEGORIES: ReadonlyArray<PortalInboxFilterCategory> =
  [
    "all",
    "must_respond",
    "transfer",
    "injury",
    "scout",
    "contract",
    "media",
    "general",
  ];

export const INBOX_SCOPE_OPTIONS: ReadonlyArray<{
  value: PortalInboxScope;
  label: string;
  hint: string;
}> = [
  { value: "all", label: "Tất cả tin gần đây", hint: "Ưu tiên + chưa đọc + mới nhất" },
  { value: "unread", label: "Chưa đọc", hint: "Chỉ hiện tin chưa đọc" },
  { value: "priority", label: "Ưu tiên / Cần phản hồi", hint: "Tin bắt buộc xử lý" },
  { value: "new", label: "Tin mới nhất", hint: "Tin vừa đến hôm nay" },
];

const CATEGORY_META_MAP: Readonly<
  Record<PortalInboxFilterCategory, InboxCategoryMeta>
> = {
  all: {
    id: "all",
    label: "Tất cả",
    shortLabel: "Tất cả",
    tone: "slate",
    badgeClass: "surface-elevated ink-secondary",
    dotClass: "bg-slate-400",
    chipActiveClass: "bg-accent",
  },
  must_respond: {
    id: "must_respond",
    label: "Cần phản hồi",
    shortLabel: "Phản hồi",
    tone: "amber",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
    chipActiveClass: "bg-amber-500/22 text-amber-800 dark:text-amber-200",
  },
  transfer: {
    id: "transfer",
    label: "Chuyển nhượng",
    shortLabel: "Chuyển nhượng",
    tone: "emerald",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
    chipActiveClass: "bg-emerald-500/22 text-emerald-800 dark:text-emerald-200",
  },
  injury: {
    id: "injury",
    label: "Chấn thương",
    shortLabel: "Chấn thương",
    tone: "rose",
    badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    dotClass: "bg-rose-500",
    chipActiveClass: "bg-rose-500/22 text-rose-800 dark:text-rose-200",
  },
  scout: {
    id: "scout",
    label: "Scout",
    shortLabel: "Scout",
    tone: "sky",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    dotClass: "bg-sky-500",
    chipActiveClass: "bg-sky-500/22 text-sky-800 dark:text-sky-200",
  },
  contract: {
    id: "contract",
    label: "Hợp đồng",
    shortLabel: "Hợp đồng",
    tone: "violet",
    badgeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
    dotClass: "bg-violet-500",
    chipActiveClass: "bg-violet-500/22 text-violet-800 dark:text-violet-200",
  },
  media: {
    id: "media",
    label: "Truyền thông",
    shortLabel: "Truyền thông",
    tone: "sky",
    badgeClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
    dotClass: "bg-cyan-500",
    chipActiveClass: "bg-cyan-500/22 text-cyan-800 dark:text-cyan-200",
  },
  general: {
    id: "general",
    label: "Chung",
    shortLabel: "Chung",
    tone: "slate",
    badgeClass: "surface-elevated ink-secondary",
    dotClass: "bg-slate-400",
    chipActiveClass: "surface-elevated ink-primary",
  },
};

export function getInboxCategoryMeta(
  category: PortalInboxFilterCategory | string
): InboxCategoryMeta {
  const key = (category ?? "").trim().toLowerCase() as PortalInboxFilterCategory;
  return CATEGORY_META_MAP[key] ?? CATEGORY_META_MAP.general;
}

export function isMessageActionable(msg: PortalInboxMessage): boolean {
  if (!msg || msg.hasResponded) return false;
  if (msg.category === "must_respond" || msg.isPriority || msg.canRespond) {
    return true;
  }
  const buttons: ReadonlyArray<PortalInboxButton> = Array.isArray(msg.buttons)
    ? msg.buttons
    : [];
  return buttons.some((b: PortalInboxButton) => b.enabled);
}

export function filterInboxMessages(
  messages: ReadonlyArray<PortalInboxMessage>,
  options: InboxFilterOptions = {}
): PortalInboxMessage[] {
  const list: ReadonlyArray<PortalInboxMessage> = Array.isArray(messages)
    ? messages
    : [];
  if (list.length === 0) return [];

  const category = options.category ?? "all";
  const query = (options.query ?? "").trim();
  const mustRespondOnly = Boolean(options.mustRespondOnly);
  const unreadOnly = Boolean(options.unreadOnly);

  return list.filter((msg: PortalInboxMessage) => {
    if (mustRespondOnly && !isMessageActionable(msg)) {
      return false;
    }
    if (unreadOnly && msg.isRead) {
      return false;
    }
    if (category !== "all") {
      if (category === "must_respond") {
        if (msg.category !== "must_respond" && !isMessageActionable(msg)) {
          return false;
        }
      } else if (msg.category !== category) {
        return false;
      }
    }
    if (query) {
      const buttons: ReadonlyArray<PortalInboxButton> = Array.isArray(
        msg.buttons
      )
        ? msg.buttons
        : [];
      const buttonText = buttons
        .map((b: PortalInboxButton) => `${b.title} ${b.subtitle ?? ""}`)
        .join(" ");
      const haystack = [
        msg.title,
        msg.subtitle,
        msg.body,
        msg.taskTitle ?? "",
        msg.deadlineText,
        msg.tags ?? "",
        buttonText,
      ].join(" ");
      if (!matchesQuery(haystack, query)) {
        return false;
      }
    }
    return true;
  });
}

export function countInboxCategories(
  messages: ReadonlyArray<PortalInboxMessage>
): Record<PortalInboxFilterCategory, number> {
  const counts: Record<PortalInboxFilterCategory, number> = {
    all: 0,
    must_respond: 0,
    transfer: 0,
    injury: 0,
    scout: 0,
    contract: 0,
    media: 0,
    general: 0,
  };

  const list: ReadonlyArray<PortalInboxMessage> = Array.isArray(messages)
    ? messages
    : [];
  if (list.length === 0) return counts;

  counts.all = list.length;
  for (const msg of list) {
    const actionable = isMessageActionable(msg);
    if (msg.category === "must_respond" || actionable) {
      counts.must_respond += 1;
    }
    if (msg.category !== "must_respond" && msg.category in counts) {
      counts[msg.category] += 1;
    }
  }

  return counts;
}

// Caution / injection / delay keywords checked BEFORE emerald so e.g. "Confirm Injection"
// or "Tiêm giảm đau" is always surfaced with an amber risk cue.
const AMBER_BUTTON_KEYWORDS = [
  "injection",
  "tiem giam dau",
  "tiem thuoc",
  "mui tiem",
  "painkiller",
  "caution",
  "canh bao",
  "delay",
  "hoan",
  "stall",
  "tri hoan",
  "negotiate",
  "negotiating",
  "dam phan",
  "thuong luong",
  "specialist",
  "chuyen gia",
  "risk",
  "rui ro",
  "leave to",
  "giao cho",
  "assistant",
  "tro ly",
  "dof",
  "warn",
  "nhac nho",
  "reconsider",
  "can nhac",
];

const ROSE_BUTTON_KEYWORDS = [
  "reject",
  "tu choi",
  "dismiss",
  "bo qua",
  "cancel",
  "huy",
  "refuse",
  "decline",
  "withdraw",
  "rut lai",
  "terminate",
  "cham dut",
  "release",
  "giai phong",
  "thanh ly",
  "fine",
  "phat",
  "storm out",
  "bo hop bao",
  "no comment",
  "khong binh luan",
  "discard",
  "loai bo",
  "remove",
  "xoa",
  "walk away",
  "bo di",
];

const EMERALD_BUTTON_KEYWORDS = [
  "accept",
  "chap nhan",
  "dong y",
  "physio",
  "vat ly tri lieu",
  "bac si",
  "clb dieu tri",
  "confirm",
  "xac nhan",
  "approve",
  "phe duyet",
  "sign",
  "ky ket",
  "agree",
  "acknowledge",
  "ghi nhan",
  "praise",
  "khen ngoi",
  "apply",
  "ap dung",
  "attend",
  "tham du",
  "proceed",
  "tiep tuc",
  "keep",
  "giu lai",
  "rest",
  "nghi ngoi",
  "rehab",
  "phuc hoi",
  "submit",
  "nop",
  "yes",
  "ok",
];

function containsKeywordPhrase(normalized: string, keywords: ReadonlyArray<string>): boolean {
  for (const kw of keywords) {
    if (kw.includes(" ")) {
      if (normalized.includes(kw)) return true;
    } else if (kw.length <= 4) {
      const pattern = new RegExp(`(^|[^a-z0-9])${kw}([^a-z0-9]|$)`);
      if (pattern.test(normalized)) return true;
    } else {
      const pattern = new RegExp(`(^|[^a-z0-9])${kw}`);
      if (pattern.test(normalized)) return true;
    }
  }
  return false;
}

export function classifyResponseButtonTone(
  title: string,
  subtitle?: string
): ResponseButtonTone {
  const normalized = normalizeSearch(`${title ?? ""} ${subtitle ?? ""}`);
  if (!normalized) return "neutral";

  if (containsKeywordPhrase(normalized, AMBER_BUTTON_KEYWORDS)) {
    return "amber";
  }
  if (containsKeywordPhrase(normalized, ROSE_BUTTON_KEYWORDS)) {
    return "rose";
  }
  if (containsKeywordPhrase(normalized, EMERALD_BUTTON_KEYWORDS)) {
    return "emerald";
  }
  return "neutral";
}

export function formatInboxParagraphs(body: string): string[] {
  if (!body || !body.trim()) return [];
  return body
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function sortInboxMessages(
  messages: ReadonlyArray<PortalInboxMessage>
): PortalInboxMessage[] {
  const list: ReadonlyArray<PortalInboxMessage> = Array.isArray(messages)
    ? messages
    : [];
  if (list.length <= 1) {
    return [...list];
  }

  return list
    .map((msg, idx) => ({ msg, idx }))
    .sort((a, b) => {
      const aAct = isMessageActionable(a.msg) ? 1 : 0;
      const bAct = isMessageActionable(b.msg) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;

      const aPri = a.msg.isPriority && !a.msg.hasResponded ? 1 : 0;
      const bPri = b.msg.isPriority && !b.msg.hasResponded ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;

      const aUnread = a.msg.isRead ? 0 : 1;
      const bUnread = b.msg.isRead ? 0 : 1;
      if (aUnread !== bUnread) return bUnread - aUnread;

      return a.idx - b.idx;
    })
    .map((entry) => entry.msg);
}
