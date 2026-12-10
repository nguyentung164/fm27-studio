import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Terminal,
  Trash2,
  User,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { desktopApi } from "../api";
import type {
  AiAuthMode,
  AiChatMessage,
  AiCliToolStatus,
  AiCoPilotStore,
  AiProviderId,
  EntityKind,
  RamReleaseClauseHit,
  SquadPlayer,
} from "../types";
import {
  AI_COPILOT_SYSTEM_PROMPT,
  AI_QUICK_PROMPTS,
  DEFAULT_COPILOT_STORE,
  buildCompactSaveContext,
  runOfflineSportingDirector,
  sanitizeCoPilotStore,
  type SaveContextInput,
} from "../utils/aiCoPilotContext";
import { formatRelativeTime } from "../utils/text";

export interface AiCoPilotViewProps {
  dark: boolean;
  connected: boolean;
  saveGuid: number;
  clubName: string;
  managerName?: string;
  gameDate?: string;
  currencySymbol: string;
  squad: SquadPlayer[];
  clubBalance?: number;
  transferBudget?: number;
  wageBudget?: number;
  releaseClauses?: RamReleaseClauseHit[];
  onOpenEntity?: (refKey: string, name: string, kind?: EntityKind) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type CloudProviderId = "anthropic" | "openai" | "google";

interface ProviderMeta {
  id: AiProviderId;
  shortName: string;
  title: string;
  subtitle: string;
  defaultModelPlaceholder?: string;
  defaultInstallCmd?: string;
  defaultLoginCmd?: string;
  badgeDark: string;
  badgeLight: string;
  dotColor: string;
}

const PROVIDER_META: readonly ProviderMeta[] = [
  {
    id: "anthropic",
    shortName: "Anthropic",
    title: "Anthropic (Claude Pro/Max)",
    subtitle: "Claude Code CLI",
    defaultModelPlaceholder: "claude-sonnet-4-5",
    defaultInstallCmd: "npm i -g @anthropic-ai/claude-code",
    defaultLoginCmd: "claude login",
    badgeDark: "bg-amber-400/16 text-amber-300",
    badgeLight: "bg-amber-500/14 text-amber-700",
    dotColor: "#f59e0b",
  },
  {
    id: "openai",
    shortName: "OpenAI",
    title: "OpenAI (ChatGPT Plus/Pro)",
    subtitle: "Codex CLI",
    defaultModelPlaceholder: "gpt-5.4",
    defaultInstallCmd: "npm i -g @openai/codex",
    defaultLoginCmd: "codex login",
    badgeDark: "bg-emerald-400/16 text-emerald-300",
    badgeLight: "bg-emerald-500/14 text-emerald-700",
    dotColor: "#22d36b",
  },
  {
    id: "google",
    shortName: "Google",
    title: "Google (Gemini / Google AI)",
    subtitle: "Gemini CLI",
    defaultModelPlaceholder: "gemini-2.5-pro",
    defaultInstallCmd: "npm i -g @google/gemini-cli",
    defaultLoginCmd: "gemini",
    badgeDark: "bg-sky-400/16 text-sky-300",
    badgeLight: "bg-sky-500/14 text-sky-700",
    dotColor: "#38bdf8",
  },
  {
    id: "offline",
    shortName: "Offline Engine",
    title: "Offline Engine (Tức thì)",
    subtitle: "Phân tích nội bộ 0ms",
    badgeDark: "bg-violet-400/16 text-violet-300",
    badgeLight: "bg-violet-500/14 text-violet-700",
    dotColor: "#a78bfa",
  },
];

const CLOUD_PROVIDER_IDS: readonly CloudProviderId[] = [
  "anthropic",
  "openai",
  "google",
];

function getProviderMeta(id?: AiProviderId): ProviderMeta {
  return (
    PROVIDER_META.find((p) => p.id === id) ??
    PROVIDER_META[PROVIDER_META.length - 1]
  );
}

function formatLatency(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "";
  if (ms === 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ---------------------------------------------------------------------------
// Lightweight Zero-Dependency Structured Markdown Renderer
// ---------------------------------------------------------------------------

function renderInlineSpans(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold ink-primary">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="font-mono-code text-[12px] px-1.5 py-0.5 rounded-md surface-well text-accent"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${keyIdx++}`} className="italic ink-secondary">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

const StructuredMessageContent: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    if (listOrdered) {
      blocks.push(
        <ol
          key={`ol-${blockKey++}`}
          className="space-y-1.5 pl-5 list-decimal text-[13.5px] leading-relaxed ink-secondary"
        >
          {listItems.map((item, idx) => (
            <li key={idx} className="pl-0.5">
              {renderInlineSpans(item)}
            </li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul
          key={`ul-${blockKey++}`}
          className="space-y-1.5 text-[13.5px] leading-relaxed ink-secondary"
        >
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
              <span className="flex-1">{renderInlineSpans(item)}</span>
            </li>
          ))}
        </ul>
      );
    }
    listItems = [];
    listOrdered = false;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      blocks.push(
        <h4
          key={`h-${blockKey++}`}
          className={
            level === 1
              ? "text-[15px] font-bold ink-primary pt-1"
              : level === 2
              ? "text-[14px] font-bold ink-primary pt-1"
              : "text-[13.5px] font-bold text-accent pt-1.5 tracking-tight"
          }
        >
          {renderInlineSpans(headingText)}
        </h4>
      );
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listOrdered) flushList();
      listOrdered = false;
      listItems.push(bulletMatch[1]);
      continue;
    }

    const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listOrdered) flushList();
      listOrdered = true;
      listItems.push(orderedMatch[1]);
      continue;
    }

    flushList();
    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className="text-[13.5px] leading-relaxed ink-secondary"
      >
        {renderInlineSpans(trimmed)}
      </p>
    );
  }

  flushList();

  return <div className="space-y-2">{blocks}</div>;
};

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

interface FailedAttemptState {
  question: string;
  provider: AiProviderId;
  authMode: AiAuthMode;
  error: string;
  hint?: string;
}

export const AiCoPilotView: React.FC<AiCoPilotViewProps> = ({
  dark,
  connected,
  saveGuid,
  clubName,
  managerName,
  gameDate,
  currencySymbol,
  squad,
  clubBalance,
  transferBudget,
  wageBudget,
  releaseClauses,
  onOpenEntity,
  onToast,
}) => {
  const [store, setStore] = useState<AiCoPilotStore>(DEFAULT_COPILOT_STORE);
  const [storeLoaded, setStoreLoaded] = useState(false);

  const [cliStatuses, setCliStatuses] = useState<
    Record<CloudProviderId, AiCliToolStatus | undefined>
  >({
    anthropic: undefined,
    openai: undefined,
    google: undefined,
  });
  const [checkingCli, setCheckingCli] = useState(false);
  const [cliCheckedAt, setCliCheckedAt] = useState<string | null>(null);

  const [setupTipProvider, setSetupTipProvider] =
    useState<CloudProviderId | null>(null);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<
    Partial<Record<CloudProviderId, boolean>>
  >({});

  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [failedAttempt, setFailedAttempt] = useState<FailedAttemptState | null>(
    null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isComposingRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasAutoSelectedCliRef = useRef(false);

  const saveKey = useMemo(
    () => String(saveGuid > 0 ? Math.trunc(saveGuid) : 0),
    [saveGuid]
  );

  // Hydrate copilot.json on mount
  useEffect(() => {
    let active = true;
    desktopApi
      .loadStudioStore<unknown>("copilot.json", DEFAULT_COPILOT_STORE)
      .then((raw) => {
        if (!active) return;
        setStore(sanitizeCoPilotStore(raw));
        setStoreLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setStore(DEFAULT_COPILOT_STORE);
        setStoreLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistStore = useCallback(
    (updater: (prev: AiCoPilotStore) => AiCoPilotStore) => {
      setStore((prev) => {
        const next = sanitizeCoPilotStore(updater(prev));
        void desktopApi.saveStudioStore("copilot.json", next);
        return next;
      });
    },
    []
  );

  // Check installed subscription CLIs (Claude Code / Codex / Gemini)
  const runCliCheck = useCallback(
    async (notify = false) => {
      setCheckingCli(true);
      try {
        const res = await desktopApi.checkAiSubscriptionClis();
        const nextMap: Record<CloudProviderId, AiCliToolStatus | undefined> = {
          anthropic: undefined,
          openai: undefined,
          google: undefined,
        };
        if (Array.isArray(res.providers)) {
          for (const item of res.providers) {
            if (
              item.provider === "anthropic" ||
              item.provider === "openai" ||
              item.provider === "google"
            ) {
              nextMap[item.provider] = item;
            }
          }
        }
        setCliStatuses(nextMap);
        setCliCheckedAt(res.checkedAt ?? new Date().toISOString());

        // On first detection, if user has default offline and a CLI is ready, auto-select it
        if (
          !hasAutoSelectedCliRef.current &&
          res.recommendedProvider &&
          res.recommendedProvider !== "offline"
        ) {
          hasAutoSelectedCliRef.current = true;
          setStore((prev) => {
            const hasSavedThreads = Object.keys(prev.threadsBySave).length > 0;
            if (prev.preferredProvider === "offline" && !hasSavedThreads) {
              const next = sanitizeCoPilotStore({
                ...prev,
                preferredProvider: res.recommendedProvider,
                preferredAuthMode: "subscription_cli",
              });
              void desktopApi.saveStudioStore("copilot.json", next);
              return next;
            }
            return prev;
          });
        }

        if (notify) {
          const installedList = Object.values(nextMap).filter(
            (s) => s?.installed
          );
          onToast?.(
            "Đã kiểm tra CLI gói đăng ký",
            installedList.length > 0
              ? `Sẵn sàng: ${installedList.map((s) => s!.cliName).join(", ")}`
              : "Chưa phát hiện CLI nào — bạn vẫn có thể dùng Offline Engine hoặc API Key.",
            installedList.length > 0 ? "success" : "info"
          );
        }
      } catch (err) {
        if (notify) {
          onToast?.(
            "Không thể kiểm tra CLI",
            err instanceof Error ? err.message : String(err),
            "error"
          );
        }
      } finally {
        setCheckingCli(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (!storeLoaded) return;
    void runCliCheck(false);
  }, [storeLoaded, runCliCheck]);

  // Build live SaveContextInput & compact briefing
  const saveContextInput = useMemo<SaveContextInput>(
    () => ({
      clubName: clubName || "CLB của bạn",
      managerName,
      gameDate,
      currencySymbol: currencySymbol || "£",
      squad: squad ?? [],
      clubBalance,
      transferBudget,
      wageBudget,
      releaseClauses: releaseClauses ?? [],
    }),
    [
      clubName,
      managerName,
      gameDate,
      currencySymbol,
      squad,
      clubBalance,
      transferBudget,
      wageBudget,
      releaseClauses,
    ]
  );

  const compactContext = useMemo(
    () => buildCompactSaveContext(saveContextInput),
    [saveContextInput]
  );

  const contextSummaryText = useMemo(() => {
    const parts: string[] = [];
    parts.push(`${squad?.length ?? 0} cầu thủ`);
    if (
      typeof clubBalance === "number" ||
      typeof transferBudget === "number" ||
      typeof wageBudget === "number"
    ) {
      parts.push("Tài chính");
    }
    if (releaseClauses && releaseClauses.length > 0) {
      parts.push(`${releaseClauses.length} Điều khoản phá vỡ`);
    }
    return `Ngữ cảnh trực tiếp: ${parts.join(" · ")}`;
  }, [squad, clubBalance, transferBudget, wageBudget, releaseClauses]);

  const currentThread = useMemo<AiChatMessage[]>(
    () => store.threadsBySave[saveKey] ?? [],
    [store.threadsBySave, saveKey]
  );

  // Scroll to bottom when thread updates
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [currentThread.length, sending, failedAttempt]);

  // Helper: copy text with short visual badge
  const copyText = useCallback(
    async (text: string, id: string, label?: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(id);
        setTimeout(() => {
          setCopiedId((cur) => (cur === id ? null : cur));
        }, 1600);
        if (label) {
          onToast?.("Đã sao chép", label, "success");
        }
      } catch {
        onToast?.("Không thể sao chép vào clipboard", undefined, "error");
      }
    },
    [onToast]
  );

  // Select engine pill
  const handleSelectEngine = useCallback(
    (provider: AiProviderId) => {
      setFailedAttempt(null);
      if (provider === "offline") {
        setSetupTipProvider(null);
        persistStore((prev) => ({
          ...prev,
          preferredProvider: "offline",
          preferredAuthMode: "offline",
        }));
        return;
      }

      const cli = cliStatuses[provider];
      const hasApiKey = Boolean(store.apiKeys[provider]?.trim());

      if (cli?.installed) {
        setSetupTipProvider(null);
        persistStore((prev) => ({
          ...prev,
          preferredProvider: provider,
          preferredAuthMode:
            prev.preferredAuthMode === "api_key" && hasApiKey
              ? "api_key"
              : "subscription_cli",
        }));
        return;
      }

      if (hasApiKey) {
        setSetupTipProvider(null);
        persistStore((prev) => ({
          ...prev,
          preferredProvider: provider,
          preferredAuthMode: "api_key",
        }));
        return;
      }

      // Not installed & no API key -> show setup tip banner and select provider so user sees setup instructions
      setSetupTipProvider((cur) => (cur === provider ? null : provider));
      persistStore((prev) => ({
        ...prev,
        preferredProvider: provider,
        preferredAuthMode: "subscription_cli",
      }));
    },
    [cliStatuses, store.apiKeys, persistStore]
  );

  const handleSelectAuthMode = useCallback(
    (mode: AiAuthMode) => {
      setFailedAttempt(null);
      if (mode === "offline") {
        setSetupTipProvider(null);
        persistStore((prev) => ({
          ...prev,
          preferredProvider: "offline",
          preferredAuthMode: "offline",
        }));
        return;
      }
      persistStore((prev) => {
        const nextProvider: AiProviderId =
          prev.preferredProvider === "offline"
            ? (CLOUD_PROVIDER_IDS.find((id) => cliStatuses[id]?.installed) ??
              "anthropic")
            : prev.preferredProvider;
        return {
          ...prev,
          preferredProvider: nextProvider,
          preferredAuthMode: mode,
        };
      });
    },
    [cliStatuses, persistStore]
  );

  const handleUpdateModel = useCallback(
    (provider: CloudProviderId, value: string) => {
      persistStore((prev) => {
        const nextModels = { ...prev.models };
        if (value.trim()) {
          nextModels[provider] = value;
        } else {
          delete nextModels[provider];
        }
        return { ...prev, models: nextModels };
      });
    },
    [persistStore]
  );

  const handleUpdateApiKey = useCallback(
    (provider: CloudProviderId, value: string) => {
      persistStore((prev) => {
        const nextKeys = { ...prev.apiKeys };
        if (value.trim()) {
          nextKeys[provider] = value;
        } else {
          delete nextKeys[provider];
        }
        return { ...prev, apiKeys: nextKeys };
      });
    },
    [persistStore]
  );

  const appendMessages = useCallback(
    (newMsgs: AiChatMessage[]) => {
      persistStore((prev) => ({
        ...prev,
        threadsBySave: {
          ...prev.threadsBySave,
          [saveKey]: [...(prev.threadsBySave[saveKey] ?? []), ...newMsgs],
        },
      }));
    },
    [persistStore, saveKey]
  );

  const handleClearThread = useCallback(() => {
    setFailedAttempt(null);
    persistStore((prev) => {
      const nextThreads = { ...prev.threadsBySave };
      delete nextThreads[saveKey];
      return { ...prev, threadsBySave: nextThreads };
    });
    onToast?.("Đã xóa hội thoại của save hiện tại", undefined, "info");
  }, [persistStore, saveKey, onToast]);

  // Execute instant Offline Engine answer for a question (either direct or fallback)
  const executeOfflineReply = useCallback(
    (question: string, appendUserMessage: boolean) => {
      const t0 = performance.now();
      const reply = runOfflineSportingDirector(question, saveContextInput);
      const elapsedMs = Math.max(0, Math.round(performance.now() - t0));
      const nowIso = new Date().toISOString();

      const batch: AiChatMessage[] = [];
      if (appendUserMessage) {
        batch.push({
          id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: "user",
          content: question,
          createdAt: nowIso,
        });
      }
      batch.push({
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: "assistant",
        content: reply,
        createdAt: new Date().toISOString(),
        provider: "offline",
        authMode: "offline",
        modelUsed: "Sporting Director Engine",
        elapsedMs,
      });

      appendMessages(batch);
      setFailedAttempt(null);
    },
    [saveContextInput, appendMessages]
  );

  // Main send handler
  const handleSend = useCallback(
    async (overridePrompt?: string) => {
      const question = (overridePrompt ?? inputText).trim();
      if (!question || sending) return;

      if (!overridePrompt) {
        setInputText("");
      }
      setFailedAttempt(null);

      const activeProvider = store.preferredProvider;
      const activeAuthMode: AiAuthMode =
        activeProvider === "offline" ? "offline" : store.preferredAuthMode;

      // Instant 0ms Offline Engine path
      if (activeProvider === "offline" || activeAuthMode === "offline") {
        executeOfflineReply(question, true);
        return;
      }

      // Append user message immediately
      const userMsg: AiChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: question,
        createdAt: new Date().toISOString(),
      };
      const recentHistory = currentThread.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      appendMessages([userMsg]);
      setSending(true);

      try {
        const cloudId = activeProvider as CloudProviderId;
        const modelOverride = store.models[cloudId]?.trim() || undefined;
        const apiKeyVal =
          activeAuthMode === "api_key"
            ? store.apiKeys[cloudId]?.trim() || undefined
            : undefined;

        if (activeAuthMode === "api_key" && !apiKeyVal) {
          setFailedAttempt({
            question,
            provider: activeProvider,
            authMode: activeAuthMode,
            error: `Chưa nhập API Key cho ${getProviderMeta(activeProvider).shortName}.`,
            hint: "Mở mục Cài đặt Model / API Key để nhập key hoặc chuyển sang chế độ CLI / Offline Engine.",
          });
          setSending(false);
          return;
        }

        const res = await desktopApi.askAiCoPilot({
          provider: activeProvider,
          authMode: activeAuthMode,
          model: modelOverride,
          apiKey: apiKeyVal,
          systemPrompt: AI_COPILOT_SYSTEM_PROMPT,
          userPrompt: question,
          contextSummary: compactContext,
          history: recentHistory,
          timeoutSec: 90,
        });

        if (res.ok && res.reply.trim()) {
          const assistantMsg: AiChatMessage = {
            id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            role: "assistant",
            content: res.reply.trim(),
            createdAt: new Date().toISOString(),
            provider: res.provider,
            authMode: res.authMode,
            modelUsed: res.modelUsed || modelOverride,
            elapsedMs: res.elapsedMs,
          };
          appendMessages([assistantMsg]);
        } else {
          setFailedAttempt({
            question,
            provider: activeProvider,
            authMode: activeAuthMode,
            error:
              res.error ||
              "Không nhận được phản hồi hợp lệ từ công cụ AI đã chọn.",
            hint: res.hint,
          });
        }
      } catch (err) {
        setFailedAttempt({
          question,
          provider: activeProvider,
          authMode: activeAuthMode,
          error: err instanceof Error ? err.message : String(err),
          hint: "Kiểm tra lại kết nối hoặc dùng Offline Engine ngay lập tức.",
        });
      } finally {
        setSending(false);
      }
    },
    [
      inputText,
      sending,
      store.preferredProvider,
      store.preferredAuthMode,
      store.models,
      store.apiKeys,
      currentThread,
      compactContext,
      appendMessages,
      executeOfflineReply,
    ]
  );

  // Detect mentioned entities (squad players & release clause hits) for quick jump chips
  const mentionCatalog = useMemo(() => {
    const items: Array<{ refKey: string; name: string }> = [];
    const seen = new Set<string>();
    for (const p of squad ?? []) {
      if (p.refKey && p.name && p.name.length >= 4 && !seen.has(p.refKey)) {
        seen.add(p.refKey);
        items.push({ refKey: p.refKey, name: p.name });
      }
    }
    for (const rc of releaseClauses ?? []) {
      if (rc.refKey && rc.name && rc.name.length >= 4 && !seen.has(rc.refKey)) {
        seen.add(rc.refKey);
        items.push({ refKey: rc.refKey, name: rc.name });
      }
    }
    return items;
  }, [squad, releaseClauses]);

  const findMentionedEntities = useCallback(
    (content: string) => {
      if (!onOpenEntity || mentionCatalog.length === 0) return [];
      const lower = content.toLowerCase();
      const matched: Array<{ refKey: string; name: string }> = [];
      for (const item of mentionCatalog) {
        if (lower.includes(item.name.toLowerCase())) {
          matched.push(item);
          if (matched.length >= 6) break;
        }
      }
      return matched;
    },
    [onOpenEntity, mentionCatalog]
  );

  const activeProviderMeta = getProviderMeta(store.preferredProvider);
  const activeSetupMeta = setupTipProvider
    ? getProviderMeta(setupTipProvider)
    : null;
  const activeSetupCli = setupTipProvider
    ? cliStatuses[setupTipProvider]
    : undefined;

  const inputCls =
    "w-full surface-well rounded-xl px-3.5 py-2.5 text-sm ink-primary placeholder:ink-muted focus:outline-none";

  return (
    <div className="space-y-5 animate-enter pb-8">
      {/* ================================================================= */}
      {/* HERO HEADER & SUBSCRIPTION ENGINE BAR                             */}
      {/* ================================================================= */}
      <div className="surface-hero rounded-3xl p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-accent-soft text-accent">
                <Sparkles className="w-3.5 h-3.5" />
                AI Sporting Director Co-Pilot
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold surface-elevated ink-secondary">
                <Bot className="w-3.5 h-3.5 text-accent" />
                {activeProviderMeta.shortName}
                {store.preferredProvider !== "offline" &&
                  ` · ${
                    store.preferredAuthMode === "api_key"
                      ? "API Key"
                      : "Subscription CLI"
                  }`}
              </span>
              {!connected && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                    dark
                      ? "bg-amber-400/16 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  Chưa kết nối FM27
                </span>
              )}
            </div>

            <h1 className="text-2xl font-bold tracking-tight ink-primary">
              Trợ Lý Giám Đốc Thể Thao AI
            </h1>
            <p className="text-sm ink-secondary">
              {clubName ? (
                <>
                  Cố vấn chiến thuật, chuyển nhượng & FFP trực tiếp cho{" "}
                  <span className="font-semibold ink-primary">{clubName}</span>
                  {managerName && (
                    <>
                      {" "}
                      • HLV{" "}
                      <span className="font-semibold ink-primary">
                        {managerName}
                      </span>
                    </>
                  )}
                  {gameDate && (
                    <span className="ink-muted tabular-nums"> • {gameDate}</span>
                  )}
                </>
              ) : (
                "Hỗ trợ gói đăng ký Claude Pro/Max, ChatGPT Plus/Pro (Codex), Google AI Gemini, API Key trực tiếp và Offline Engine 0ms."
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runCliCheck(true)}
              disabled={checkingCli}
              className="btn-tonal inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingCli ? "animate-spin" : ""}`}
              />
              Kiểm tra lại CLI
            </button>
            <button
              type="button"
              onClick={() => setShowSettingsPanel((v) => !v)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                showSettingsPanel ? "btn-primary" : "btn-tonal"
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              Cài đặt Model / API Key
              {showSettingsPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* 4 Engine Live Status Pills */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {PROVIDER_META.map((meta) => {
            const isSelected = store.preferredProvider === meta.id;
            const isOffline = meta.id === "offline";
            const cli = !isOffline
              ? cliStatuses[meta.id as CloudProviderId]
              : undefined;
            const hasKey = !isOffline
              ? Boolean(store.apiKeys[meta.id as CloudProviderId]?.trim())
              : false;
            const isReady = isOffline || Boolean(cli?.installed) || hasKey;

            return (
              <button
                key={meta.id}
                type="button"
                onClick={() => handleSelectEngine(meta.id)}
                className={`text-left rounded-2xl p-3.5 transition-all cursor-pointer ${
                  isSelected
                    ? "bg-accent-soft"
                    : "surface-well hover:opacity-95"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: meta.dotColor }}
                    />
                    <span className="text-[13px] font-bold ink-primary truncate">
                      {meta.title}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-accent shrink-0">
                      Đang chọn
                    </span>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  {isOffline ? (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        dark
                          ? "bg-emerald-400/18 text-emerald-300"
                          : "bg-emerald-500/14 text-emerald-700"
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      Sẵn sàng · 0ms
                    </span>
                  ) : cli?.installed ? (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full truncate max-w-full ${
                        dark
                          ? "bg-emerald-400/18 text-emerald-300"
                          : "bg-emerald-500/14 text-emerald-700"
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        Sẵn sàng{cli.version ? ` · ${cli.version}` : ""}
                      </span>
                    </span>
                  ) : hasKey ? (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        dark
                          ? "bg-sky-400/18 text-sky-300"
                          : "bg-sky-500/14 text-sky-700"
                      }`}
                    >
                      <KeyRound className="w-3 h-3" />
                      Sẵn sàng · API Key
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium ink-muted">
                      <Terminal className="w-3 h-3" />
                      Chưa cài CLI · Bấm xem hướng dẫn
                    </span>
                  )}

                  {!isReady && !isOffline && (
                    <span className="text-[10px] font-semibold text-accent shrink-0">
                      Cài đặt
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Clickable Setup Tip Drawer for uninstalled CLI */}
        {setupTipProvider && activeSetupMeta && (
          <div className="surface-elevated rounded-2xl p-4 space-y-3 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Terminal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold ink-primary">
                    Cài đặt {activeSetupMeta.title} ({activeSetupMeta.subtitle})
                  </h3>
                  <p className="text-xs ink-secondary">
                    Chạy 2 lệnh sau trong Terminal để dùng trực tiếp gói thuê bao sẵn có mà không tốn phí API riêng.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSetupTipProvider(null)}
                className="btn-ghost p-1.5 rounded-lg cursor-pointer"
                aria-label="Đóng hướng dẫn cài đặt"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {[
                {
                  id: `install-${setupTipProvider}`,
                  step: "1. Cài đặt CLI",
                  cmd:
                    activeSetupCli?.installCommand ||
                    activeSetupMeta.defaultInstallCmd ||
                    "",
                },
                {
                  id: `login-${setupTipProvider}`,
                  step: "2. Đăng nhập gói Subscription",
                  cmd:
                    activeSetupCli?.loginCommand ||
                    activeSetupMeta.defaultLoginCmd ||
                    "",
                },
              ].map((item) => (
                <div
                  key={item.id}
                  className="surface-well rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold ink-muted">
                      {item.step}
                    </div>
                    <code className="font-mono-code text-xs ink-primary block truncate mt-0.5">
                      {item.cmd}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(item.cmd, item.id, item.cmd)}
                    className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-3 h-3 text-accent" />
                        Đã chép
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Chép
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-xs ink-muted">
                Sau khi cài xong, bấm <strong>Kiểm tra lại CLI</strong> ở góc trên.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSetupTipProvider(null);
                    setShowSettingsPanel(true);
                    handleSelectAuthMode("api_key");
                  }}
                  className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Hoặc dùng API Key trực tiếp
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectEngine("offline")}
                  className="btn-primary px-3 py-1.5 rounded-xl text-xs cursor-pointer"
                >
                  Dùng Offline Engine (0ms)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Context Summary Pill & Collapsible Preview Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setShowContextPreview((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl surface-elevated hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-xs font-semibold ink-primary">
              {contextSummaryText}
            </span>
            <span className="text-[11px] ink-muted tabular-nums">
              ({compactContext.length.toLocaleString("en-US")}/3,500 ký tự)
            </span>
            <span className="text-[11px] font-semibold text-accent inline-flex items-center gap-0.5">
              {showContextPreview ? "Ẩn dữ liệu" : "Xem ngữ cảnh gửi AI"}
              {showContextPreview ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          {cliCheckedAt && (
            <span className="text-[11px] ink-muted tabular-nums">
              Kiểm tra CLI: {formatRelativeTime(cliCheckedAt)}
            </span>
          )}
        </div>

        {/* Collapsible Context Preview Drawer */}
        {showContextPreview && (
          <div className="surface-well rounded-2xl p-4 space-y-2.5 animate-enter">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-accent" />
                <span className="text-xs font-bold ink-primary">
                  Bản tóm tắt ngữ cảnh thực tế sẽ được đính kèm cho AI
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      compactContext,
                      "ctx-preview",
                      "Đã sao chép ngữ cảnh save FM27"
                    )
                  }
                  className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === "ctx-preview" ? (
                    <>
                      <Check className="w-3 h-3 text-accent" />
                      Đã chép
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Sao chép ngữ cảnh
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowContextPreview(false)}
                  className="btn-ghost p-1.5 rounded-lg cursor-pointer"
                  aria-label="Đóng xem trước ngữ cảnh"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <pre className="font-mono-code text-[11.5px] leading-relaxed ink-secondary whitespace-pre-wrap break-words max-h-64 overflow-y-auto surface-card rounded-xl p-3.5">
              {compactContext}
            </pre>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* COLLAPSIBLE SETTINGS PANEL: AUTH MODE, MODEL OVERRIDE & API KEYS  */}
      {/* ================================================================= */}
      {showSettingsPanel && (
        <div className="surface-card rounded-3xl p-5 space-y-5 animate-enter">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                <Settings2 className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="text-base font-bold ink-primary">
                  Cài Đặt Chế Độ Xác Thực, Model & API Key
                </h2>
                <p className="text-xs ink-secondary">
                  Lưu cục bộ trong <code className="font-mono-code">copilot.json</code> trên máy bạn — không đồng bộ ra ngoài.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowSettingsPanel(false)}
              className="btn-ghost p-2 rounded-xl cursor-pointer"
              aria-label="Đóng cài đặt"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Auth Mode Switcher */}
          <div className="space-y-2">
            <div className="text-xs font-semibold ink-secondary">
              Phương thức chạy AI
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: "subscription_cli" as AiAuthMode,
                    label: "Gói Subscription (CLI)",
                    desc: "Dùng Claude Pro/Max, ChatGPT Plus/Pro, Gemini CLI đã đăng nhập",
                  },
                  {
                    id: "api_key" as AiAuthMode,
                    label: "API Key trực tiếp",
                    desc: "Gọi thẳng API chính thức của Anthropic / OpenAI / Google",
                  },
                  {
                    id: "offline" as AiAuthMode,
                    label: "Offline tức thì",
                    desc: "Phân tích nội bộ 0ms không cần internet hay tài khoản",
                  },
                ] as const
              ).map((opt) => {
                const active =
                  (store.preferredProvider === "offline"
                    ? "offline"
                    : store.preferredAuthMode) === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectAuthMode(opt.id)}
                    className={`text-left rounded-2xl p-3.5 transition-all cursor-pointer ${
                      active ? "bg-accent-soft" : "surface-well hover:opacity-90"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold ${
                          active ? "text-accent" : "ink-primary"
                        }`}
                      >
                        {opt.label}
                      </span>
                      {active && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-accent shrink-0" />
                      )}
                    </div>
                    <p className="text-[11.5px] ink-muted mt-1 leading-snug">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Model Override & API Keys per Cloud Provider */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {CLOUD_PROVIDER_IDS.map((pid) => {
              const meta = getProviderMeta(pid);
              const revealed = Boolean(revealedKeys[pid]);
              const isCurrent = store.preferredProvider === pid;
              return (
                <div
                  key={pid}
                  className={`rounded-2xl p-4 space-y-3 ${
                    isCurrent ? "bg-accent-soft" : "surface-elevated"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: meta.dotColor }}
                      />
                      <span className="text-xs font-bold ink-primary">
                        {meta.shortName}
                      </span>
                    </div>
                    {cliStatuses[pid]?.installed && (
                      <span className="text-[10.5px] font-semibold text-accent">
                        CLI đã cài
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold ink-secondary mb-1">
                      Model tùy chọn (để trống = mặc định)
                    </label>
                    <input
                      type="text"
                      value={store.models[pid] ?? ""}
                      onChange={(e) => handleUpdateModel(pid, e.target.value)}
                      placeholder={meta.defaultModelPlaceholder}
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold ink-secondary mb-1">
                      API Key (tùy chọn — chế độ API Key)
                    </label>
                    <div className="relative">
                      <input
                        type={revealed ? "text" : "password"}
                        value={store.apiKeys[pid] ?? ""}
                        onChange={(e) => handleUpdateApiKey(pid, e.target.value)}
                        placeholder={`Nhập ${meta.shortName} API Key...`}
                        className={`${inputCls} pr-9 font-mono-code text-xs`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedKeys((prev) => ({
                            ...prev,
                            [pid]: !prev[pid],
                          }))
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 ink-muted hover:ink-primary cursor-pointer"
                        aria-label={revealed ? "Ẩn API Key" : "Hiện API Key"}
                      >
                        {revealed ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MAIN CHAT WORKSPACE                                               */}
      {/* ================================================================= */}
      <div className="surface-card rounded-3xl overflow-hidden flex flex-col">
        {/* Chat Workspace Top Bar */}
        <div className="px-5 py-3.5 surface-elevated flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold ink-primary">
                Phòng Họp Giám Đốc Thể Thao
              </div>
              <div className="text-[11.5px] ink-muted tabular-nums">
                {currentThread.length > 0
                  ? `${currentThread.length} tin nhắn đã lưu cho Save #${saveKey}`
                  : `Sẵn sàng tư vấn cho ${clubName || "CLB của bạn"}`}
              </div>
            </div>
          </div>

          {currentThread.length > 0 && (
            <button
              type="button"
              onClick={handleClearThread}
              className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Xóa hội thoại
            </button>
          )}
        </div>

        {/* Scrollable Conversation Thread */}
        <div className="px-5 py-5 space-y-4 min-h-[340px] max-h-[540px] overflow-y-auto">
          {currentThread.length === 0 ? (
            <div className="py-10 text-center max-w-xl mx-auto space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-accent-soft text-accent flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold ink-primary">
                Hỏi Co-Pilot bất cứ điều gì về đội hình {clubName || "của bạn"}
              </h3>
              <p className="text-xs leading-relaxed ink-secondary">
                Mọi câu hỏi đều được đính kèm dữ liệu đội hình, tài chính, hợp đồng, chấn thương và điều khoản phá vỡ RAM theo thời gian thực. Bấm nhanh một gợi ý bên dưới để bắt đầu ngay.
              </p>
            </div>
          ) : (
            currentThread.map((msg) => {
              const isUser = msg.role === "user";
              const msgProviderMeta = getProviderMeta(msg.provider);
              const mentioned = !isUser
                ? findMentionedEntities(msg.content)
                : [];

              if (isUser) {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] lg:max-w-[72%] space-y-1">
                      <div className="bg-accent-soft rounded-2xl rounded-tr-md px-4 py-3 text-[13.5px] leading-relaxed ink-primary whitespace-pre-wrap">
                        {msg.content}
                      </div>
                      <div className="flex items-center justify-end gap-1.5 text-[10.5px] ink-muted px-1">
                        <User className="w-3 h-3" />
                        <span>{managerName || "HLV"}</span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="max-w-[94%] lg:max-w-[84%] surface-elevated rounded-2xl rounded-tl-md p-4 space-y-3">
                    {/* Assistant Header Meta */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            dark
                              ? msgProviderMeta.badgeDark
                              : msgProviderMeta.badgeLight
                          }`}
                        >
                          {msg.provider === "offline" ? (
                            <Zap className="w-3 h-3" />
                          ) : (
                            <Bot className="w-3 h-3" />
                          )}
                          {msgProviderMeta.shortName}
                        </span>
                        {msg.modelUsed && (
                          <span className="text-[11px] font-mono-code px-2 py-0.5 rounded-full surface-well ink-secondary">
                            {msg.modelUsed}
                          </span>
                        )}
                        {msg.elapsedMs !== undefined && (
                          <span className="text-[11px] ink-muted tabular-nums">
                            {formatLatency(msg.elapsedMs)}
                          </span>
                        )}
                        <span className="text-[11px] ink-muted tabular-nums">
                          · {formatRelativeTime(msg.createdAt)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            msg.content,
                            msg.id,
                            "Đã sao chép phản hồi AI"
                          )
                        }
                        className="btn-ghost px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-accent" />
                            Đã chép
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Sao chép
                          </>
                        )}
                      </button>
                    </div>

                    {/* Structured Markdown Body */}
                    <StructuredMessageContent content={msg.content} />

                    {/* Clickable Entity Jump Chips */}
                    {mentioned.length > 0 && onOpenEntity && (
                      <div className="pt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] font-semibold ink-muted mr-1">
                          Mở hồ sơ nhanh:
                        </span>
                        {mentioned.map((ent) => (
                          <button
                            key={ent.refKey}
                            type="button"
                            onClick={() =>
                              onOpenEntity(ent.refKey, ent.name, "person")
                            }
                            className="surface-well hover:bg-accent-soft hover:text-accent px-2.5 py-1 rounded-full text-[11px] font-semibold ink-secondary transition-colors cursor-pointer"
                          >
                            {ent.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Loading Bubble */}
          {sending && (
            <div className="flex justify-start animate-enter">
              <div className="surface-elevated rounded-2xl rounded-tl-md px-4 py-3 flex items-center gap-2.5 text-xs ink-secondary">
                <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                <span>
                  Đang phân tích dữ liệu save bằng{" "}
                  <strong className="ink-primary">
                    {activeProviderMeta.title}
                  </strong>
                  ...
                </span>
              </div>
            </div>
          )}

          {/* Graceful Fallback Offer on CLI / API Error */}
          {failedAttempt && !sending && (
            <div
              className={`rounded-2xl p-4 space-y-2.5 animate-enter ${
                dark ? "bg-rose-500/12" : "bg-rose-500/10"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${
                    dark ? "text-rose-300" : "text-rose-600"
                  }`}
                />
                <div className="space-y-1 flex-1 min-w-0">
                  <div
                    className={`text-xs font-bold ${
                      dark ? "text-rose-200" : "text-rose-700"
                    }`}
                  >
                    Không thể gọi {getProviderMeta(failedAttempt.provider).title}
                  </div>
                  <p className="text-xs ink-secondary break-words">
                    {failedAttempt.error}
                  </p>
                  {failedAttempt.hint && (
                    <p className="text-[11.5px] ink-muted">
                      Gợi ý: {failedAttempt.hint}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-7">
                <button
                  type="button"
                  onClick={() =>
                    executeOfflineReply(failedAttempt.question, false)
                  }
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Chạy bằng Offline Engine ngay
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettingsPanel(true)}
                  className="btn-tonal inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  Kiểm tra Cài đặt
                </button>
                <button
                  type="button"
                  onClick={() => setFailedAttempt(null)}
                  className="btn-ghost px-2.5 py-2 rounded-xl text-xs cursor-pointer"
                >
                  Bỏ qua
                </button>
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Bottom Dock: 6 Quick Prompt Chips + Multi-line Composer */}
        <div className="px-5 py-4 surface-elevated space-y-3">
          {/* 6 Quick Prompt Chips */}
          <div className="flex flex-wrap gap-2">
            {AI_QUICK_PROMPTS.map((qp) => (
              <button
                key={qp.id}
                type="button"
                disabled={sending}
                onClick={() => void handleSend(qp.prompt)}
                className="surface-card hover:bg-accent-soft hover:text-accent px-3 py-1.5 rounded-full text-xs font-semibold ink-secondary transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                title={qp.prompt}
              >
                <Sparkles className="w-3 h-3 text-accent shrink-0" />
                <span>{qp.label}</span>
              </button>
            ))}
          </div>

          {/* Multi-line Input Box */}
          <div className="surface-well rounded-2xl p-2 flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  !isComposingRef.current
                ) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Hỏi Giám đốc Thể thao AI (Enter để gửi, Shift+Enter xuống dòng)..."
              disabled={sending}
              className="flex-1 bg-transparent px-3 py-2 text-sm ink-primary placeholder:ink-muted resize-none focus:outline-none max-h-36 leading-relaxed"
            />
            <button
              type="button"
              disabled={sending || !inputText.trim()}
              onClick={() => void handleSend()}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs shrink-0 cursor-pointer disabled:opacity-45"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>Gửi</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AiCoPilotView;
