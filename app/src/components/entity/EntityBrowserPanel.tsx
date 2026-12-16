import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Flag,
  Loader2,
  Pencil,
  Search,
  Shield,
  UserRound,
  Users,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type { EntityKind, SquadPlayer, StaffMember } from "../../types";
import { GameAvatar } from "../GameAvatar";
import { matchesQuery } from "../../utils/text";

/** A club or national team the panel can browse. An empty refKey means the managed club. */
export interface BrowserTeam {
  refKey: string;
  uid: number;
  name: string;
  kind: "club" | "national_team";
  isFemale?: boolean;
  /** Matching nation entity for a national team (opens the nation editor). */
  nationRefKey?: string;
}

const STORAGE_KEY = "fm27studio.editor.browserTeam";
const COLLAPSED_KEY = "fm27studio.editor.browserCollapsed";

const POSITION_ORDER: Array<[RegExp, number]> = [
  [/^GK/, 0],
  [/^D\b|^D\/|^D \(|^D[A-Z]?\s*\(/, 1],
  [/^WB/, 2],
  [/^DM/, 3],
  [/^M\b|^M\/|^M \(/, 4],
  [/^AM/, 5],
  [/^ST|^F/, 6],
];

function positionRank(pos: string): number {
  const p = (pos || "").trim().toUpperCase();
  for (const [rx, rank] of POSITION_ORDER) if (rx.test(p)) return rank;
  return 7;
}

function readStoredTeam(): BrowserTeam | null {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (raw && typeof raw.refKey === "string" && typeof raw.name === "string") return raw;
  } catch {
    // ignore
  }
  return null;
}

export interface EntityBrowserPanelProps {
  connected: boolean;
  dark: boolean;
  saveGuid?: number;
  managedClub?: { name: string; uid: number } | null;
  currentRefKey?: string;
  currentUid?: number;
  onOpenRef: (refKey: string, kind: EntityKind, name?: string, uid?: number) => void;
}

export const EntityBrowserPanel: React.FC<EntityBrowserPanelProps> = ({
  connected,
  dark,
  saveGuid,
  managedClub,
  currentRefKey,
  currentUid,
  onOpenRef,
}) => {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [team, setTeam] = useState<BrowserTeam | null>(() => readStoredTeam());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<BrowserTeam[]>([]);
  const [listTab, setListTab] = useState<"players" | "staff">("players");
  const [players, setPlayers] = useState<SquadPlayer[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const pickerRef = useRef<HTMLDivElement>(null);

  // Default to the managed club when nothing was picked yet.
  const effectiveTeam: BrowserTeam | null = useMemo(() => {
    if (team) return team;
    if (managedClub && managedClub.uid > 0) {
      return { refKey: "", uid: managedClub.uid, name: managedClub.name, kind: "club" };
    }
    return null;
  }, [team, managedClub]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const selectTeam = (t: BrowserTeam | null) => {
    setTeam(t);
    setPickerOpen(false);
    setQuery("");
    setFilter("");
    try {
      if (t) localStorage.setItem(STORAGE_KEY, JSON.stringify(t));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Close the picker on outside click.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  // Debounced club / national team search.
  useEffect(() => {
    const q = query.trim();
    if (!pickerOpen || q.length < 2 || !connected) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await bridgeApi.globalSearch(q, 40, () => cancelled);
        if (cancelled) return;
        const nations = new Map<string, string>();
        for (const r of res.results) {
          if (r.kind === "nation") nations.set(`${r.uid}:${r.isFemale ? 1 : 0}`, r.refKey);
        }
        const teams: BrowserTeam[] = res.results
          .filter((r) => r.kind === "club" || r.kind === "national_team")
          .map((r) => ({
            refKey: r.refKey,
            uid: r.uid,
            name: r.name,
            kind: r.kind as "club" | "national_team",
            isFemale: r.isFemale,
            nationRefKey:
              r.kind === "national_team"
                ? nations.get(`${r.uid}:${r.isFemale ? 1 : 0}`) ?? nations.get(`${r.uid}:0`)
                : undefined,
          }));
        setResults(teams);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, pickerOpen, connected]);

  // Load players + staff of the selected team.
  const teamKey = effectiveTeam ? `${effectiveTeam.refKey}|${effectiveTeam.uid}` : "";
  useEffect(() => {
    if (!effectiveTeam || !connected || collapsed) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const ref = effectiveTeam.refKey;
    Promise.all([
      ref ? bridgeApi.getClubSquad(ref) : bridgeApi.getSquad(),
      ref ? bridgeApi.getClubStaff(ref) : bridgeApi.getStaff().then((r) => r.staff),
    ])
      .then(([p, s]) => {
        if (cancelled) return;
        setPlayers(p);
        setStaff(s.filter((m) => !m.isBoard));
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setPlayers([]);
        setStaff([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey, connected, collapsed, saveGuid]);

  const sortedPlayers = useMemo(() => {
    const list = players.filter((p) => !filter || matchesQuery(`${p.name} ${p.position}`, filter));
    return list.sort(
      (a, b) =>
        positionRank(a.position) - positionRank(b.position) ||
        (b.ca ?? 0) - (a.ca ?? 0) ||
        a.name.localeCompare(b.name)
    );
  }, [players, filter]);

  const sortedStaff = useMemo(() => {
    const list = staff.filter((s) => !filter || matchesQuery(`${s.name} ${s.job}`, filter));
    return list.sort((a, b) => (b.ca ?? 0) - (a.ca ?? 0) || a.name.localeCompare(b.name));
  }, [staff, filter]);

  const openTeam = async (target: "team" | "nation") => {
    if (!effectiveTeam) return;
    if (target === "nation" && effectiveTeam.nationRefKey) {
      onOpenRef(effectiveTeam.nationRefKey, "nation", effectiveTeam.name, effectiveTeam.uid);
      return;
    }
    if (effectiveTeam.refKey) {
      onOpenRef(effectiveTeam.refKey, effectiveTeam.kind, effectiveTeam.name, effectiveTeam.uid);
      return;
    }
    // Managed club has no refKey yet: look it up once by name.
    try {
      const res = await bridgeApi.globalSearch(effectiveTeam.name, 20);
      const hit = res.results.find((r) => r.kind === "club" && r.uid === effectiveTeam.uid);
      if (hit) {
        onOpenRef(hit.refKey, "club", hit.name, hit.uid);
        return;
      }
    } catch {
      // fall through
    }
    onOpenRef("", "club", effectiveTeam.name, effectiveTeam.uid);
  };

  if (collapsed) {
    return (
      <aside className="w-10 shrink-0 flex flex-col items-center gap-2 py-3 surface-sidebar border-r border-[var(--border-subtle,transparent)]">
        <button
          type="button"
          onClick={toggleCollapsed}
          title="Mở bảng duyệt CLB / ĐTQG"
          className="btn-ghost p-1.5 rounded-lg cursor-pointer"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
        {effectiveTeam && (
          <span title={effectiveTeam.name}>
            <GameAvatar
              uid={effectiveTeam.uid}
              name={effectiveTeam.name}
              kind={effectiveTeam.kind === "club" ? "club" : "nation"}
              size="xs"
              dark={dark}
              enabled={connected}
            />
          </span>
        )}
      </aside>
    );
  }

  const isActive = (refKey: string, uid: number) =>
    (currentRefKey && refKey === currentRefKey) || (currentUid !== undefined && uid === currentUid);

  return (
    <aside className="w-[248px] shrink-0 flex flex-col min-h-0 surface-sidebar animate-enter">
      {/* Team picker */}
      <div className="p-2.5 pb-2 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted px-1">
            Duyệt CLB / ĐTQG
          </span>
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Thu gọn bảng duyệt"
            className="btn-ghost p-1 rounded-md cursor-pointer"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div ref={pickerRef} className="relative">
          <button
            type="button"
            disabled={!connected}
            onClick={() => setPickerOpen((o) => !o)}
            className="surface-well w-full h-10 px-2 rounded-lg flex items-center gap-2 text-left cursor-pointer disabled:opacity-50"
          >
            {effectiveTeam ? (
              <GameAvatar
                uid={effectiveTeam.uid}
                name={effectiveTeam.name}
                kind={effectiveTeam.kind === "club" ? "club" : "nation"}
                size="xs"
                dark={dark}
                enabled={connected}
              />
            ) : (
              <Shield className="w-4 h-4 ink-muted" />
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-[12.5px] font-semibold ink-primary truncate">
                {effectiveTeam?.name ?? "Chọn CLB / ĐTQG"}
              </span>
              {effectiveTeam && (
                <span className="block text-[10px] ink-muted truncate">
                  {effectiveTeam.kind === "national_team" ? "Đội tuyển quốc gia" : "Câu lạc bộ"}
                  {effectiveTeam.isFemale ? " · Nữ" : ""}
                  {!effectiveTeam.refKey ? " · Đội của bạn" : ""}
                </span>
              )}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 ink-muted shrink-0 transition-transform ${pickerOpen ? "rotate-180" : ""}`}
            />
          </button>

          {pickerOpen && (
            <div className="absolute z-30 left-0 right-0 mt-1 surface-modal rounded-xl shadow-xl overflow-hidden animate-enter">
              <div className="p-1.5">
                <div className="surface-well h-8 px-2 rounded-lg flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm CLB hoặc quốc gia..."
                    className="flex-1 min-w-0 bg-transparent outline-none text-[12px] ink-primary"
                  />
                  {searching && <Loader2 className="w-3.5 h-3.5 animate-spin ink-muted" />}
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto p-1 pt-0">
                {managedClub && managedClub.uid > 0 && (
                  <button
                    type="button"
                    onClick={() => selectTeam(null)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-row-hover)] text-left cursor-pointer"
                  >
                    <GameAvatar
                      uid={managedClub.uid}
                      name={managedClub.name}
                      kind="club"
                      size="xs"
                      dark={dark}
                      enabled={connected}
                    />
                    <span className="flex-1 min-w-0 text-[12px] ink-primary truncate">
                      {managedClub.name}
                    </span>
                    <span className="text-[10px] text-accent font-semibold shrink-0">Đội của bạn</span>
                  </button>
                )}
                {query.trim().length >= 2 && !searching && results.length === 0 && (
                  <div className="px-2 py-3 text-[11.5px] ink-muted text-center">Không tìm thấy</div>
                )}
                {query.trim().length < 2 && (
                  <div className="px-2 py-2 text-[11px] ink-muted">Gõ ít nhất 2 ký tự để tìm.</div>
                )}
                {results.map((r) => (
                  <button
                    key={r.refKey}
                    type="button"
                    onClick={() => selectTeam(r)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-row-hover)] text-left cursor-pointer"
                  >
                    <GameAvatar
                      uid={r.uid}
                      name={r.name}
                      kind={r.kind === "club" ? "club" : "nation"}
                      size="xs"
                      dark={dark}
                      enabled={connected}
                    />
                    <span className="flex-1 min-w-0 text-[12px] ink-primary truncate">{r.name}</span>
                    <span
                      className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                        r.kind === "national_team" ? "bg-sky-500/15 text-sky-400" : "surface-well ink-muted"
                      }`}
                    >
                      {r.kind === "national_team" ? "ĐTQG" : "CLB"}
                      {r.isFemale ? " Nữ" : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Open the club / national team / nation editor */}
        {effectiveTeam && (
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void openTeam("team")}
              className="btn-tonal flex-1 h-7 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              title={`Mở trình sửa ${effectiveTeam.kind === "club" ? "CLB" : "ĐTQG"} ${effectiveTeam.name}`}
            >
              <Pencil className="w-3 h-3" />
              Sửa {effectiveTeam.kind === "club" ? "CLB" : "ĐTQG"}
            </button>
            {effectiveTeam.kind === "national_team" && effectiveTeam.nationRefKey && (
              <button
                type="button"
                onClick={() => void openTeam("nation")}
                className="btn-tonal flex-1 h-7 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                title={`Mở trình sửa Quốc gia ${effectiveTeam.name}`}
              >
                <Flag className="w-3 h-3" />
                Sửa Quốc gia
              </button>
            )}
          </div>
        )}

        {/* Players / Staff tabs */}
        <div className="surface-well p-0.5 rounded-lg grid grid-cols-2 gap-0.5">
          {(
            [
              ["players", "Cầu thủ", Users, players.length],
              ["staff", "HLV", UserRound, staff.length],
            ] as const
          ).map(([id, label, Icon, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setListTab(id)}
              className={`h-7 rounded-md text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                listTab === id ? "surface-elevated ink-primary" : "ink-muted hover:text-[var(--ink-primary)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {!loading && <span className="tabular-nums opacity-60">{count}</span>}
            </button>
          ))}
        </div>

        <div className="surface-well h-7 px-2 rounded-lg flex items-center gap-1.5">
          <Search className="w-3 h-3 ink-muted shrink-0" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={listTab === "players" ? "Lọc tên, vị trí..." : "Lọc tên, vai trò..."}
            className="flex-1 min-w-0 bg-transparent outline-none text-[11.5px] ink-primary"
          />
        </div>
      </div>

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-2">
        {!connected ? (
          <div className="px-2 py-6 text-center text-[11.5px] ink-muted">Chưa kết nối FM27</div>
        ) : loading ? (
          <div className="px-2 py-6 flex justify-center">
            <Loader2 className="w-4 h-4 animate-spin ink-muted" />
          </div>
        ) : error ? (
          <div className="px-2 py-4 text-[11.5px] text-rose-400">{error}</div>
        ) : listTab === "players" ? (
          sortedPlayers.length === 0 ? (
            <div className="px-2 py-6 text-center text-[11.5px] ink-muted">Không có cầu thủ</div>
          ) : (
            sortedPlayers.map((p) => {
              const active = isActive(p.refKey, p.uid);
              return (
                <button
                  key={p.refKey}
                  type="button"
                  onClick={() => onOpenRef(p.refKey, "person", p.name, p.uid)}
                  className={`w-full flex items-center gap-2 px-1.5 py-1 rounded-lg text-left cursor-pointer transition ${
                    active ? "surface-elevated" : "hover:bg-[var(--bg-row-hover)]"
                  }`}
                >
                  <span className="w-6 text-right text-[10.5px] font-bold tabular-nums ink-muted shrink-0">
                    {p.squadNumber > 0 ? p.squadNumber : ""}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span
                      className={`block text-[12px] truncate ${active ? "text-accent font-semibold" : "ink-primary font-medium"}`}
                    >
                      {p.name}
                    </span>
                    <span className="block text-[10px] ink-muted truncate">
                      {p.position}
                      {p.age ? ` · ${p.age}t` : ""}
                    </span>
                  </span>
                  <span className="text-[10.5px] tabular-nums shrink-0 text-right leading-tight">
                    <span className="block font-bold ink-primary">{p.ca}</span>
                    <span className="block ink-muted">{p.pa}</span>
                  </span>
                </button>
              );
            })
          )
        ) : sortedStaff.length === 0 ? (
          <div className="px-2 py-6 text-center text-[11.5px] ink-muted">Không có nhân sự</div>
        ) : (
          sortedStaff.map((s) => {
            const active = isActive(s.refKey, s.uid);
            return (
              <button
                key={s.refKey}
                type="button"
                onClick={() => onOpenRef(s.refKey, "person", s.name, s.uid)}
                className={`w-full flex items-center gap-2 px-1.5 py-1 rounded-lg text-left cursor-pointer transition ${
                  active ? "surface-elevated" : "hover:bg-[var(--bg-row-hover)]"
                }`}
              >
                <span className="flex-1 min-w-0">
                  <span
                    className={`block text-[12px] truncate ${active ? "text-accent font-semibold" : "ink-primary font-medium"}`}
                  >
                    {s.name}
                  </span>
                  <span className="block text-[10px] ink-muted truncate">
                    {s.job}
                    {s.age ? ` · ${s.age}t` : ""}
                  </span>
                </span>
                <span className="text-[10.5px] tabular-nums shrink-0 text-right leading-tight">
                  <span className="block font-bold ink-primary">{s.ca}</span>
                  <span className="block ink-muted">{s.pa}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
