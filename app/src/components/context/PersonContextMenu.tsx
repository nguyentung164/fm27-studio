import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  Briefcase,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe2,
  GraduationCap,
  Loader2,
  MessageSquare,
  Search,
  Snowflake,
  Star,
  Target,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type { ScoutingActionOp, ShortlistSummary } from "../../types";

// ============================================================================
// Universal Person Context Menu (right-click on any player / staff row)
// ----------------------------------------------------------------------------
// One provider mounted at App level; every table only needs:
//   const personMenu = usePersonContextMenu();
//   <tr onContextMenu={(e) => personMenu.open(e, { refKey, name, uid })}>
// Multi-selection: pass an array of targets (e.g. checked rows).
// ============================================================================

export type PersonMenuKind = "player" | "staff";

export interface PersonMenuTarget {
  refKey: string;
  name: string;
  uid?: number;
  /** Defaults to "player". */
  kind?: PersonMenuKind;
  clubName?: string;
  /** Explicitly mark the person as belonging to the user's club. */
  isMine?: boolean;
}

export type IconCmp = React.ComponentType<{ className?: string }>;

export interface PersonMenuItem {
  id: string;
  label: string;
  icon?: IconCmp;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Renders a thin separator above this item. */
  separatorBefore?: boolean;
  /** Non-clickable small section caption. */
  section?: boolean;
  checked?: boolean;
  onSelect?: () => void | Promise<void>;
  children?: PersonMenuItem[];
  /** Lazy submenu content (e.g. shortlists list while loading). */
  loading?: boolean;
}

export interface PersonMenuOpenOptions {
  /** Table-specific items, rendered after the standard groups. */
  extras?: PersonMenuItem[];
  /** Override header caption. */
  title?: string;
  /** Hide the "Mở trong Editor" entry (e.g. row click already opens it). */
  hideOpen?: boolean;
  /** The shortlist currently being viewed (adds "Gỡ khỏi list này"). */
  viewedShortlist?: { index: number; name: string; kind?: PersonMenuKind };
  /** Called after a shortlist mutation succeeded (e.g. reload the view). */
  onShortlistChanged?: () => void;
}

type ToastTone = "success" | "error" | "warning" | "info";

export interface PersonContextMenuApi {
  /** Open the menu at the mouse position (call from onContextMenu). */
  open: (
    e: React.MouseEvent,
    targets: PersonMenuTarget | PersonMenuTarget[],
    options?: PersonMenuOpenOptions
  ) => void;
  /** Open the menu anchored to an element (e.g. a "Thao tác ▾" button). */
  openAt: (
    anchor: HTMLElement,
    targets: PersonMenuTarget | PersonMenuTarget[],
    options?: PersonMenuOpenOptions & { shortlistOnly?: boolean }
  ) => void;
  /** Quick add to the currently active (player) shortlist. */
  addToActiveShortlist: (targets: PersonMenuTarget[]) => Promise<void>;
  isShortlisted: (t: { refKey?: string; uid?: number }) => boolean;
  refreshShortlistKeys: () => void;
  available: boolean;
}

const noop = () => {};
const DEFAULT_API: PersonContextMenuApi = {
  open: noop,
  openAt: noop,
  addToActiveShortlist: async () => {},
  isShortlisted: () => false,
  refreshShortlistKeys: noop,
  available: false,
};

const PersonContextMenuCtx = createContext<PersonContextMenuApi>(DEFAULT_API);

export const usePersonContextMenu = (): PersonContextMenuApi =>
  useContext(PersonContextMenuCtx);

/**
 * Convenience: returns an onContextMenu handler that uses the multi-selection
 * when the clicked row is part of it, otherwise only the clicked row.
 */
export function pickMenuTargets(
  clicked: PersonMenuTarget,
  selected: PersonMenuTarget[] | undefined
): PersonMenuTarget[] {
  if (
    selected &&
    selected.length > 1 &&
    selected.some((s) => s.refKey === clicked.refKey)
  ) {
    return selected;
  }
  return [clicked];
}

// ----------------------------------------------------------------------------
// Action catalog
// ----------------------------------------------------------------------------

type RunSpec =
  | { type: "action"; action: string; label: string; canonical?: boolean }
  | { type: "scout"; op: ScoutingActionOp; label: string }
  | { type: "training"; op: "praise_training" | "warn_training"; label: string }
  | {
      type: "shortlist";
      op: "add_player" | "remove_player" | "add_dof_target" | "remove_dof_target";
      label: string;
      listIndex?: number;
      listName?: string;
    };

/** Scouting ops the bridge can dispatch for many refKeys in one call. */
const SCOUT_BATCH_LIMIT = 60;
const BATCH_SCOUT_OPS = new Set<ScoutingActionOp>([
  "debug_scout_player",
  "squad_planner_add_club",
  "squad_planner_add_nation",
  "call_up_national",
  "add_nation_shortlist",
  "remove_nation_shortlist",
  "offer_staff_national_job",
]);

const normName = (s?: string) =>
  (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

export interface PersonContextMenuProviderProps {
  children: React.ReactNode;
  /** FM27 ready + save loaded. */
  connected: boolean;
  readOnlyMode?: boolean;
  myClubName?: string;
  pushToast: (title: string, detail?: string, tone?: ToastTone) => unknown;
  runExclusive?: <T>(job: () => Promise<T>) => Promise<T>;
  onOpenRef: (
    refKey: string,
    kind: "person",
    name?: string,
    uid?: number
  ) => unknown;
  /** Called after a mutation succeeded (refresh squads, status …). */
  onAfterMutation?: () => void;
}

interface MenuState {
  x: number;
  y: number;
  targets: PersonMenuTarget[];
  options?: PersonMenuOpenOptions & { shortlistOnly?: boolean };
}

export const PersonContextMenuProvider: React.FC<PersonContextMenuProviderProps> = ({
  children,
  connected,
  readOnlyMode = false,
  myClubName,
  pushToast,
  runExclusive,
  onOpenRef,
  onAfterMutation,
}) => {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [shortlists, setShortlists] = useState<ShortlistSummary[] | null>(null);
  const [shortlistsLoading, setShortlistsLoading] = useState(false);
  const [shortlistKeys, setShortlistKeys] = useState<{
    refKeys: Set<string>;
    uids: Set<number>;
  }>({ refKeys: new Set(), uids: new Set() });
  const keysSeqRef = useRef(0);
  const afterShortlistRef = useRef<(() => void) | undefined>(undefined);

  const exclusive = useCallback(
    <T,>(job: () => Promise<T>): Promise<T> =>
      runExclusive ? runExclusive(job) : job(),
    [runExclusive]
  );

  const loadShortlists = useCallback(async () => {
    if (!connected) return;
    const seq = ++keysSeqRef.current;
    setShortlistsLoading(true);
    try {
      const res = await bridgeApi.getShortlists("player");
      if (seq !== keysSeqRef.current) return;
      setShortlists(res.shortlists ?? []);
      const refKeys = new Set<string>();
      const uids = new Set<number>();
      for (const it of res.items ?? []) {
        if (it.refKey) refKeys.add(it.refKey);
        if (typeof it.uid === "number" && it.uid > 0) uids.add(it.uid);
      }
      setShortlistKeys({ refKeys, uids });
    } catch {
      if (seq === keysSeqRef.current) setShortlists([]);
    } finally {
      if (seq === keysSeqRef.current) setShortlistsLoading(false);
    }
  }, [connected]);

  useEffect(() => {
    if (connected) void loadShortlists();
    else {
      keysSeqRef.current += 1;
      setShortlistsLoading(false);
      setShortlists(null);
      setShortlistKeys({ refKeys: new Set(), uids: new Set() });
    }
  }, [connected, loadShortlists]);

  const isShortlisted = useCallback(
    (t: { refKey?: string; uid?: number }) =>
      Boolean(
        (t.refKey && shortlistKeys.refKeys.has(t.refKey)) ||
          (typeof t.uid === "number" && t.uid > 0 && shortlistKeys.uids.has(t.uid))
      ),
    [shortlistKeys]
  );

  const isMine = useCallback(
    (t: PersonMenuTarget) => {
      if (typeof t.isMine === "boolean") return t.isMine;
      const mine = normName(myClubName);
      return Boolean(mine && normName(t.clubName) === mine);
    },
    [myClubName]
  );

  // ---------------------------- Runner ------------------------------------
  const runSpec = useCallback(
    async (spec: RunSpec, targets: PersonMenuTarget[]) => {
      if (!connected) {
        pushToast(
          "Chưa kết nối FM27",
          "Hãy mở game và nạp save trước khi thực thi lệnh.",
          "warning"
        );
        return;
      }
      if (readOnlyMode) {
        pushToast(
          "Đang bật chế độ Chỉ đọc",
          "Tắt Read-only trong Cài đặt để chạy lệnh lên FM27.",
          "warning"
        );
        return;
      }
      const valid = targets.filter((t) => t.refKey && t.refKey.trim());
      if (valid.length === 0) {
        pushToast("Thiếu định danh", "Không có refKey hợp lệ để thực thi.", "error");
        return;
      }
      const who =
        valid.length === 1 ? valid[0].name : `${valid.length} người`;

      let ok = 0;
      let fail = 0;
      let lastErr = "";
      try {
        await exclusive(async () => {
          if (spec.type === "scout") {
            if (valid.length > 1 && BATCH_SCOUT_OPS.has(spec.op)) {
              for (let i = 0; i < valid.length; i += SCOUT_BATCH_LIMIT) {
                const batch = valid.slice(i, i + SCOUT_BATCH_LIMIT);
                const res = await bridgeApi.runScoutingAction({
                  op: spec.op,
                  refKeys: batch.map((t) => t.refKey),
                });
                const completed = res.dispatched ?? res.scouted ?? 0;
                ok += completed;
                fail += batch.length - completed;
                if (completed < batch.length) {
                  lastErr = res.error || "Bridge chưa xử lý hết mục tiêu";
                }
              }
              return;
            }
            for (const t of valid) {
              try {
                const res = await bridgeApi.runScoutingAction({
                  op: spec.op,
                  refKey: t.refKey,
                });
                if (res.ok) ok += 1;
                else {
                  fail += 1;
                  lastErr = res.error || "Lệnh thất bại";
                }
              } catch (e) {
                fail += 1;
                lastErr = e instanceof Error ? e.message : String(e);
              }
            }
            return;
          }

          if (spec.type === "training") {
            for (const { refKey } of valid) {
              const res = await bridgeApi.runTrainingProAction({ op: spec.op, refKey });
              if ((res.succeeded ?? 0) > 0 || res.results?.[0]?.status === "ok") {
                ok += 1;
              } else {
                fail += 1;
                lastErr = res.results?.[0]?.reason || res.error || "Chưa hoàn tất hội thoại";
              }
            }
            return;
          }

          let restoreIndex: number | null = null;
          if (spec.type === "shortlist" && typeof spec.listIndex === "number") {
            const current = await bridgeApi.getShortlists("player");
            const active = current.shortlists.find((s) => s.isActive);
            const target = current.shortlists.find(
              (s) => s.index === spec.listIndex && s.name === spec.listName
            );
            if (!current.ok || !active || !target) {
              fail = valid.length;
              lastErr = current.error || "Shortlist đã thay đổi. Mở lại menu để cập nhật.";
              return;
            }
            if (active.index !== target.index) {
              const r = await bridgeApi.manageShortlist({
                op: "set_active",
                index: spec.listIndex,
              });
              if (!r.ok) {
                fail = valid.length;
                lastErr = r.error || "Không thể chọn shortlist";
                return;
              }
              restoreIndex = active.index;
              await new Promise((r2) => setTimeout(r2, 120));
            }
          }

          for (const t of valid) {
            try {
              const res =
                spec.type === "shortlist"
                  ? (t.kind ?? "player") === "staff" && spec.op === "add_player"
                    ? await bridgeApi.runAction(
                        "PersonAddNonPlayersToShortlist",
                        "ref",
                        t.refKey
                      )
                    : await bridgeApi.manageShortlist({
                        op: spec.op,
                        personRefKey: t.refKey,
                      })
                  : await bridgeApi.runAction(
                      spec.action,
                      "ref",
                      t.refKey,
                      undefined,
                      spec.canonical !== undefined
                        ? { canonical: spec.canonical }
                        : undefined
                    );
              if (res.ok) ok += 1;
              else {
                fail += 1;
                lastErr = res.error || "Lệnh thất bại";
              }
            } catch (e) {
              fail += 1;
              lastErr = e instanceof Error ? e.message : String(e);
            }
          }

          if (restoreIndex !== null) {
            await new Promise((r2) => setTimeout(r2, 120));
            await bridgeApi
              .manageShortlist({ op: "set_active", index: restoreIndex })
              .catch(() => undefined);
          }
        });
      } catch (e) {
        fail = valid.length - ok;
        lastErr = e instanceof Error ? e.message : String(e);
      }

      const title =
        spec.type === "shortlist" && spec.listName
          ? `${spec.label} "${spec.listName}"`
          : spec.label;
      if (fail === 0) {
        pushToast(`Đã thực thi: ${title}`, who, "success");
      } else if (ok > 0) {
        pushToast(
          `${title}: ${ok} thành công, ${fail} lỗi`,
          lastErr || undefined,
          "warning"
        );
      } else {
        pushToast(`Lỗi: ${title}`, `${who}${lastErr ? ` — ${lastErr}` : ""}`, "error");
      }

      if (ok > 0) {
        if (spec.type === "shortlist") {
          void loadShortlists();
          afterShortlistRef.current?.();
        }
        onAfterMutation?.();
      }
    },
    [connected, readOnlyMode, exclusive, pushToast, loadShortlists, onAfterMutation]
  );

  const addToActiveShortlist = useCallback(
    (targets: PersonMenuTarget[]) =>
      runSpec(
        { type: "shortlist", op: "add_player", label: "Thêm vào Shortlist" },
        targets
      ),
    [runSpec]
  );

  // ---------------------------- Menu model --------------------------------
  const buildItems = useCallback(
    (state: MenuState): PersonMenuItem[] => {
      const { targets, options } = state;
      const single = targets.length === 1 ? targets[0] : null;
      const allStaff = targets.every((t) => (t.kind ?? "player") === "staff");
      const anyStaff = targets.some((t) => (t.kind ?? "player") === "staff");
      const allPlayers = !anyStaff;
      const mineAll = targets.every(isMine);
      const mineNone = targets.every((t) => !isMine(t));
      const act = (
        id: string,
        label: string,
        action: string,
        icon?: IconCmp,
        extra?: Partial<PersonMenuItem> & { canonical?: boolean }
      ): PersonMenuItem => ({
        id,
        label,
        icon,
        ...extra,
        onSelect: () =>
          runSpec({ type: "action", action, label, canonical: extra?.canonical }, targets),
      });
      const scout = (
        id: string,
        label: string,
        op: ScoutingActionOp,
        icon?: IconCmp,
        extra?: Partial<PersonMenuItem>
      ): PersonMenuItem => ({
        id,
        label,
        icon,
        ...extra,
        onSelect: () => runSpec({ type: "scout", op, label }, targets),
      });

      // ---- Shortlist submenu (players) ----
      const activeList = (shortlists ?? []).find((s) => s.isActive);
      const shortlistChildren: PersonMenuItem[] = allStaff
        ? [
            {
              id: "sl-staff-add",
              label: "Thêm vào Shortlist nhân sự",
              icon: Star,
              onSelect: () =>
                runSpec(
                  { type: "shortlist", op: "add_player", label: "Thêm vào Shortlist" },
                  targets
                ),
            },
          ]
        : [
            {
              id: "sl-add-active",
              label: activeList
                ? `Thêm vào list đang dùng (${activeList.name})`
                : "Thêm vào Shortlist đang dùng",
              icon: Star,
              onSelect: () =>
                runSpec(
                  { type: "shortlist", op: "add_player", label: "Thêm vào Shortlist" },
                  targets
                ),
            },
            ...((shortlists ?? []).length > 1
              ? [
                  {
                    id: "sl-section",
                    label: "Chọn danh sách",
                    section: true,
                    separatorBefore: true,
                  } as PersonMenuItem,
                  ...(shortlists ?? []).map(
                    (s): PersonMenuItem => ({
                      id: `sl-${s.index}`,
                      label: `${s.name}${s.countText ? ` · ${s.countText}` : ""}`,
                      checked: s.isActive,
                      onSelect: () =>
                        runSpec(
                          {
                            type: "shortlist",
                            op: "add_player",
                            label: "Thêm vào Shortlist",
                            listIndex: s.index,
                            listName: s.name,
                          },
                          targets
                        ),
                    })
                  ),
                ]
              : shortlistsLoading && shortlists === null
              ? [
                  {
                    id: "sl-loading",
                    label: "Đang tải danh sách…",
                    loading: true,
                    disabled: true,
                    separatorBefore: true,
                  } as PersonMenuItem,
                ]
              : []),
            {
              id: "sl-remove",
              label: "Gỡ khỏi Shortlist đang dùng",
              separatorBefore: true,
              onSelect: () =>
                runSpec(
                  { type: "shortlist", op: "remove_player", label: "Gỡ khỏi Shortlist" },
                  targets
                ),
            },
            {
              id: "sl-dof-add",
              label: "Giao DoF theo dõi (mục tiêu CN)",
              icon: Target,
              separatorBefore: true,
              onSelect: () =>
                runSpec(
                  { type: "shortlist", op: "add_dof_target", label: "Giao DoF theo dõi" },
                  targets
                ),
            },
            {
              id: "sl-dof-remove",
              label: "Bỏ khỏi mục tiêu DoF",
              onSelect: () =>
                runSpec(
                  {
                    type: "shortlist",
                    op: "remove_dof_target",
                    label: "Bỏ mục tiêu DoF",
                  },
                  targets
                ),
            },
          ];

      const viewed = options?.viewedShortlist;
      if (viewed && (viewed.kind ?? "player") === "player" && !allStaff) {
        shortlistChildren.unshift(
          {
            id: "sl-remove-viewed",
            label: `Gỡ khỏi list "${viewed.name}"`,
            danger: true,
            onSelect: () =>
              runSpec(
                {
                  type: "shortlist",
                  op: "remove_player",
                  label: "Gỡ khỏi Shortlist",
                  listIndex: viewed.index,
                  listName: viewed.name,
                },
                targets
              ),
          },
          { ...shortlistChildren[0], id: "sl-add-active-2", separatorBefore: true }
        );
        // drop the original "add to active" (re-inserted after the remove item)
        shortlistChildren.splice(2, 1);
      }

      if (options?.shortlistOnly) return shortlistChildren;

      const items: PersonMenuItem[] = [];

      if (single && !options?.hideOpen) {
        items.push({
          id: "open",
          label: "Mở trong Editor",
          icon: ExternalLink,
          onSelect: () => {
            onOpenRef(single.refKey, "person", single.name, single.uid);
          },
        });
      }
      items.push({
        id: "copy",
        label: single ? "Copy tên" : `Copy ${targets.length} tên`,
        icon: Copy,
        onSelect: async () => {
          const text = targets.map((t) => t.name).join("\n");
          try {
            await navigator.clipboard.writeText(text);
            pushToast("Đã copy", single ? single.name : `${targets.length} tên`, "success");
          } catch {
            pushToast("Không thể copy", undefined, "error");
          }
        },
      });

      items.push({
        id: "shortlist",
        label: "Shortlist",
        icon: Star,
        separatorBefore: true,
        children: shortlistChildren,
      });

      if (allPlayers) {
        items.push({
          id: "scouting",
          label: "Tuyển trạch",
          icon: Search,
          children: [
            scout("sc-quick", "Scout nhanh cho CLB", "quick_scout_club"),
            scout("sc-instant", "Instant Scout 100%", "debug_scout_player"),
            scout(
              "sc-planner-club",
              "Thêm vào Squad Planner CLB",
              "squad_planner_add_club",
              undefined,
              { separatorBefore: true }
            ),
            scout(
              "sc-planner-nation",
              "Thêm vào Squad Planner ĐTQG",
              "squad_planner_add_nation"
            ),
          ],
        });

        const transferChildren: PersonMenuItem[] = [];
        if (mineNone) {
          transferChildren.push(
            act("tr-move", "Chuyển ngay về CLB của tôi", "PersonMoveToMyTeam"),
            act("tr-loan", "Mượn ngay về CLB của tôi", "PersonMoveToMyTeamOnLoan"),
            act("tr-trial", "Mời thử việc (Trial)", "PersonOfferTrialToPlayer")
          );
        }
        if (mineAll) {
          transferChildren.push(
            act(
              "tr-status",
              "Chỉnh trạng thái Chuyển nhượng",
              "PersonSetPlayersTransferStatus",
              undefined,
              { separatorBefore: transferChildren.length > 0 }
            ),
            act("tr-unlist", "Gỡ khỏi danh sách rao bán", "PersonRemovePlayersFromTransferList"),
            act("tr-unloan", "Gỡ khỏi danh sách cho mượn", "PersonRemovePlayersFromLoanList"),
            act("tr-recall", "Gọi về từ cho mượn", "PersonRecallPlayerFromLoan"),
            act("tr-squad", "Chuyển đội trong CLB (Đội 1 / U21 / U18)", "PersonChangePlayersClubSquad")
          );
        }
        items.push({
          id: "transfer",
          label: "Chuyển nhượng",
          icon: ArrowLeftRight,
          children: transferChildren,
        });

        if (mineAll) {
          const mineChildren: PersonMenuItem[] = [
            act("my-praise-perf", "Khen Phong độ thi đấu", "PraisePlayerPerformance"),
            {
              id: "my-praise-train",
              label: "Khen Tập luyện & Tiến bộ",
              onSelect: () => runSpec(
                { type: "training", op: "praise_training", label: "Khen Tập luyện & Tiến bộ" },
                targets
              ),
            },
            act("my-praise-conduct", "Khen Thái độ & Hành xử", "PraisePlayerConduct"),
            act("my-warn-perf", "Cảnh cáo Phong độ kém", "WarnPlayerPerformance", undefined, {
              separatorBefore: true,
            }),
            {
              id: "my-warn-train",
              label: "Cảnh cáo Tập luyện lười",
              onSelect: () => runSpec(
                { type: "training", op: "warn_training", label: "Cảnh cáo Tập luyện lười" },
                targets
              ),
            },
            act("my-injury", "Hỏi thăm chấn thương", "TalkToPlayerAboutInjury"),
            act("my-unhappy", "Xóa bất mãn", "PlayerRemoveAllUnhappiness", undefined, {
              separatorBefore: true,
            }),
            act("my-bans", "Gỡ án treo giò", "PlayerRemoveAllBans"),
            act("my-tactic", "Max thông thạo chiến thuật", "PlayerMaximiseTacticalUnderstanding"),
            act("my-rest", "Cho nghỉ tập 1 tuần", "PersonRestTrainingSchedule"),
          ];
          if (single) {
            mineChildren.push(
              act("my-captain", "Bổ nhiệm Đội trưởng", "PlayerMakeCaptain", undefined, {
                separatorBefore: true,
              }),
              act("my-vice", "Bổ nhiệm Đội phó", "PlayerMakeViceCaptain")
            );
          }
          items.push({
            id: "mine",
            label: "Cầu thủ của tôi",
            icon: MessageSquare,
            children: mineChildren,
          });
        }

        items.push({
          id: "nation",
          label: "ĐTQG",
          icon: Globe2,
          children: [
            scout("nt-callup", "Triệu tập ĐTQG", "call_up_national"),
            scout("nt-sl-add", "Thêm vào Shortlist ĐTQG", "add_nation_shortlist"),
            scout("nt-sl-remove", "Gỡ khỏi Shortlist ĐTQG", "remove_nation_shortlist"),
          ],
        });
      } else if (allStaff) {
        items.push(
          act("st-move", "Chuyển ngay về CLB của tôi", "PersonMoveToMyTeam", ArrowLeftRight),
          scout("st-nation", "Mời làm BHL ĐTQG", "offer_staff_national_job", Briefcase),
          {
            id: "st-courses",
            label: "Đào tạo",
            icon: GraduationCap,
            children: [
              act("st-coach", "Gửi học bằng HLV", "PersonCoachingCourse"),
              act("st-lead", "Gửi học kỹ năng Lãnh đạo", "PersonLeadershipCourse"),
              act("st-lang", "Gửi học ngôn ngữ", "PersonSendOnIntensiveLanguageCourse"),
            ],
          }
        );
      }

      if (options?.extras && options.extras.length > 0) {
        options.extras.forEach((x, i) =>
          items.push(i === 0 ? { ...x, separatorBefore: true } : x)
        );
      }

      items.push(
        act("freeze", "Đóng băng chỉ số", "PersonFreezeAttributes", Snowflake, {
          separatorBefore: true,
        })
      );

      return items.filter((it) => !it.children || it.children.length > 0);
    },
    [isMine, onOpenRef, pushToast, runSpec, shortlists, shortlistsLoading]
  );

  // ---------------------------- Open API ----------------------------------
  const toArr = (t: PersonMenuTarget | PersonMenuTarget[]) =>
    (Array.isArray(t) ? t : [t]).filter((x) => x && x.refKey);

  const open = useCallback<PersonContextMenuApi["open"]>(
    (e, targets, options) => {
      const arr = toArr(targets);
      if (arr.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      afterShortlistRef.current = options?.onShortlistChanged;
      setMenu({ x: e.clientX, y: e.clientY, targets: arr, options });
      if (connected) void loadShortlists();
    },
    [connected, loadShortlists]
  );

  const openAt = useCallback<PersonContextMenuApi["openAt"]>(
    (anchor, targets, options) => {
      const arr = toArr(targets);
      if (arr.length === 0) return;
      const r = anchor.getBoundingClientRect();
      afterShortlistRef.current = options?.onShortlistChanged;
      setMenu({ x: r.left, y: r.bottom + 4, targets: arr, options });
      if (connected) void loadShortlists();
    },
    [connected, loadShortlists]
  );

  const api = useMemo<PersonContextMenuApi>(
    () => ({
      open,
      openAt,
      addToActiveShortlist,
      isShortlisted,
      refreshShortlistKeys: () => void loadShortlists(),
      available: true,
    }),
    [open, openAt, addToActiveShortlist, isShortlisted, loadShortlists]
  );

  const items = menu ? buildItems(menu) : [];
  const title = menu
    ? menu.options?.title ??
      (menu.targets.length === 1
        ? menu.targets[0].name
        : `${menu.targets.length} người đã chọn`)
    : "";
  const subtitle =
    menu && menu.targets.length === 1 ? menu.targets[0].clubName : undefined;

  return (
    <PersonContextMenuCtx.Provider value={api}>
      {children}
      {menu
        ? createPortal(
            <ContextMenuSurface
              x={menu.x}
              y={menu.y}
              title={title}
              subtitle={subtitle}
              items={items}
              disabled={!connected}
              onClose={() => setMenu(null)}
            />,
            document.body
          )
        : null}
    </PersonContextMenuCtx.Provider>
  );
};

// ============================================================================
// Generic floating menu surface (with flyout submenus + viewport clamping)
// ============================================================================

interface SurfaceProps {
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  items: PersonMenuItem[];
  disabled?: boolean;
  onClose: () => void;
}

const MENU_W = 248;

export const ContextMenuSurface: React.FC<SurfaceProps> = ({
  x,
  y,
  title,
  subtitle,
  items,
  disabled,
  onClose,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [openSub, setOpenSub] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x;
    let top = y;
    if (left + r.width > vw - 8) left = Math.max(8, vw - r.width - 8);
    if (top + r.height > vh - 8) top = Math.max(8, vh - r.height - 8);
    setPos({ left, top });
  }, [x, y, items.length]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const root = rootRef.current;
      if (root && e.target instanceof Node && root.contains(e.target)) return;
      // Allow submenus portaled within the root only.
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onScroll = (e: Event) => {
      const root = rootRef.current;
      if (root && e.target instanceof Node && root.contains(e.target)) return;
      onClose();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top, width: MENU_W }}
      className="fixed z-[9999] surface-modal rounded-xl p-1 text-[12px] select-none"
    >
      {title ? (
        <div className="px-2.5 pt-1.5 pb-1 min-w-0">
          <div className="font-bold ink-primary truncate">{title}</div>
          {subtitle ? (
            <div className="text-[10.5px] ink-muted truncate">{subtitle}</div>
          ) : null}
          {disabled ? (
            <div className="text-[10.5px] text-amber-500 mt-0.5">
              Chưa kết nối FM27 — lệnh game bị khóa
            </div>
          ) : null}
        </div>
      ) : null}
      <MenuList
        items={items}
        disabled={disabled}
        openSub={openSub}
        setOpenSub={setOpenSub}
        onClose={onClose}
        depth={0}
      />
    </div>
  );
};

interface MenuListProps {
  items: PersonMenuItem[];
  disabled?: boolean;
  openSub: string | null;
  setOpenSub: (id: string | null) => void;
  onClose: () => void;
  depth: number;
}

const OFFLINE_SAFE = new Set(["open", "copy"]);

const MenuList: React.FC<MenuListProps> = ({
  items,
  disabled,
  openSub,
  setOpenSub,
  onClose,
  depth,
}) => {
  return (
    <div className="flex flex-col">
      {items.map((it) => (
        <React.Fragment key={it.id}>
          {it.separatorBefore ? (
            <div className="my-1 mx-2 h-px bg-[var(--bg-elevated)]" />
          ) : null}
          {it.section ? (
            <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-bold uppercase tracking-wide ink-muted">
              {it.label}
            </div>
          ) : it.children ? (
            <SubmenuRow
              item={it}
              disabled={disabled}
              open={openSub === it.id}
              onHover={() => setOpenSub(it.id)}
              onClose={onClose}
              depth={depth}
            />
          ) : (
            <MenuRow
              item={it}
              disabled={
                it.disabled || (disabled && !OFFLINE_SAFE.has(it.id))
              }
              onEnter={depth === 0 ? () => setOpenSub(null) : undefined}
              onClose={onClose}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );
};

const MenuRow: React.FC<{
  item: PersonMenuItem;
  disabled?: boolean;
  onEnter?: () => void;
  onClose: () => void;
}> = ({ item, disabled, onEnter, onClose }) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={item.hint}
      onMouseEnter={onEnter}
      onClick={() => {
        if (disabled) return;
        onClose();
        void item.onSelect?.();
      }}
      className={`w-full h-7 px-2.5 rounded-md flex items-center gap-2 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        item.danger
          ? "text-rose-500 hover:bg-rose-500/12"
          : "ink-primary hover:bg-[var(--bg-elevated-hover)]"
      }`}
    >
      <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
        {item.loading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin ink-muted" />
        ) : item.checked ? (
          <Check className="w-3.5 h-3.5 text-accent" />
        ) : Icon ? (
          <Icon className="w-3.5 h-3.5 ink-secondary" />
        ) : null}
      </span>
      <span className="flex-1 truncate">{item.label}</span>
    </button>
  );
};

const SubmenuRow: React.FC<{
  item: PersonMenuItem;
  disabled?: boolean;
  open: boolean;
  onHover: () => void;
  onClose: () => void;
  depth: number;
}> = ({ item, disabled, open, onHover, onClose, depth }) => {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const [side, setSide] = useState<{ left: boolean; top: number }>({
    left: false,
    top: 0,
  });
  const [childOpen, setChildOpen] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const row = rowRef.current;
    const sub = subRef.current;
    if (!row || !sub) return;
    const rr = row.getBoundingClientRect();
    const sr = sub.getBoundingClientRect();
    const left = rr.right + sr.width > window.innerWidth - 8;
    let top = -4;
    const bottom = rr.top + top + sr.height;
    if (bottom > window.innerHeight - 8) {
      top = Math.min(-4, window.innerHeight - 8 - sr.height - rr.top);
    }
    setSide({ left, top });
  }, [open, item.children?.length]);

  const Icon = item.icon;
  return (
    <div ref={rowRef} className="relative" onMouseEnter={onHover}>
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={onHover}
        className={`w-full h-7 px-2.5 rounded-md flex items-center gap-2 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ink-primary ${
          open ? "bg-[var(--bg-elevated-hover)]" : "hover:bg-[var(--bg-elevated-hover)]"
        }`}
      >
        <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
          {Icon ? <Icon className="w-3.5 h-3.5 ink-secondary" /> : null}
        </span>
        <span className="flex-1 truncate">{item.label}</span>
        <ChevronRight className="w-3.5 h-3.5 ink-muted" />
      </button>
      {open && !disabled ? (
        <div
          ref={subRef}
          role="menu"
          style={{
            width: MENU_W,
            top: side.top,
            ...(side.left
              ? { right: "100%", marginRight: 4 }
              : { left: "100%", marginLeft: 4 }),
          }}
          className="absolute z-10 surface-modal rounded-xl p-1 max-h-[70vh] overflow-y-auto"
        >
          <MenuList
            items={item.children ?? []}
            disabled={disabled}
            openSub={childOpen}
            setOpenSub={setChildOpen}
            onClose={onClose}
            depth={depth + 1}
          />
        </div>
      ) : null}
    </div>
  );
};

// ============================================================================
// Row selection helper + floating bulk bar (used by tables with checkboxes)
// ============================================================================

export function useRowSelection() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const toggle = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const setAll = useCallback((keys: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, toggle, setAll, clear };
}

export const PersonBulkBar: React.FC<{
  targets: PersonMenuTarget[];
  onClear: () => void;
  disabled?: boolean;
}> = ({ targets, onClear, disabled }) => {
  const menu = usePersonContextMenu();
  const [busy, setBusy] = useState(false);
  if (targets.length === 0) return null;
  return (
    <div className="sticky bottom-2 z-20 mt-2 flex justify-center pointer-events-none">
      <div className="pointer-events-auto surface-dock rounded-xl px-2 py-1.5 flex items-center gap-1.5 text-[12px]">
        <span className="px-2 font-semibold ink-primary">
          Đã chọn {targets.length}
        </span>
        <button
          type="button"
          disabled={disabled || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await menu.addToActiveShortlist(targets);
            } finally {
              setBusy(false);
            }
          }}
          className="h-7 px-2.5 rounded-md btn-primary inline-flex items-center gap-1.5 disabled:opacity-45"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Star className="w-3.5 h-3.5" />
          )}
          Thêm vào Shortlist
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={(e) =>
            menu.openAt(e.currentTarget, targets, {
              shortlistOnly: true,
              title: `Shortlist · ${targets.length} cầu thủ`,
            })
          }
          className="h-7 px-2 rounded-md btn-tonal inline-flex items-center gap-1 disabled:opacity-45"
          title="Chọn shortlist cụ thể / Giao DoF"
        >
          Chọn list
          <ChevronRight className="w-3.5 h-3.5 rotate-90" />
        </button>
        <button
          type="button"
          onClick={(e) => menu.openAt(e.currentTarget, targets)}
          className="h-7 px-2 rounded-md btn-tonal inline-flex items-center gap-1"
        >
          Thao tác khác
          <ChevronRight className="w-3.5 h-3.5 rotate-90" />
        </button>
        <button
          type="button"
          onClick={onClear}
          className="h-7 px-2 rounded-md btn-ghost ink-secondary"
        >
          Bỏ chọn
        </button>
      </div>
    </div>
  );
};
