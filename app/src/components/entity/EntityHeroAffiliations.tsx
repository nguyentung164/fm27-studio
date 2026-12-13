import { useEffect, useState } from "react";
import { bridgeApi } from "../../api";
import type { EntityKind, GlobalSearchResult, NationEntry } from "../../types";
import { footRatingWord, type FootAbility } from "../../utils/footAbility";
import { parseDbRefKey } from "../../utils/tableSnapshot";
import { normalizeSearch } from "../../utils/text";
import { GameAvatar } from "../GameAvatar";

interface EntityHeroAffiliationsProps {
  clubName?: string;
  clubUid?: number;
  clubRefKey?: string;
  nationalTeam?: string;
  nationality?: string;
  isFemale?: boolean;
  /** Player-only 1–20 foot ratings; omit for non-players. */
  feet?: FootAbility;
  connected: boolean;
  dark: boolean;
  onOpenRelatedEntity?: (refKey: string, kind: EntityKind, name: string, uid?: number) => void;
}

export function EntityHeroAffiliations({
  clubName,
  clubUid,
  clubRefKey,
  nationalTeam,
  nationality,
  isFemale,
  feet,
  connected,
  dark,
  onOpenRelatedEntity,
}: EntityHeroAffiliationsProps) {
  const [searchedClub, setSearchedClub] = useState<{
    key: string;
    club: GlobalSearchResult;
  }>();
  const [nations, setNations] = useState<NationEntry[]>([]);

  const officialTeamName = nationalTeam?.replace(/\s+\(tuyển trẻ\)$/i, "").trim();
  const teamKey = normalizeSearch(officialTeamName ?? "");
  const hasNationalTeam = teamKey !== "" && teamKey !== "chua chon";
  const clubKey = `${normalizeSearch(clubName ?? "")}:${isFemale ?? ""}`;
  const knownClubUid = clubUid || parseDbRefKey(clubRefKey).uid;

  useEffect(() => {
    if (!connected || !clubName || knownClubUid) return;
    let cancelled = false;
    const normalizedName = normalizeSearch(clubName);

    void bridgeApi.globalSearch(clubName).then(({ results }) => {
      if (cancelled) return;
      const exactClubs = results.filter((entry) =>
        entry.kind === "club" &&
        normalizeSearch(entry.name) === normalizedName &&
        (isFemale === undefined || entry.isFemale === undefined || entry.isFemale === isFemale)
      );
      if (exactClubs.length === 1) {
        setSearchedClub({ key: clubKey, club: exactClubs[0] });
      }
    }).catch(() => {});

    return () => { cancelled = true; };
  }, [clubKey, clubName, connected, isFemale, knownClubUid]);

  useEffect(() => {
    if (!connected || !hasNationalTeam) return;
    let cancelled = false;

    void bridgeApi.getNations().then((result) => {
      if (!cancelled && result.ok) setNations(result.nations);
    }).catch(() => {});

    return () => { cancelled = true; };
  }, [connected, hasNationalTeam]);

  const hasFeet = feet !== undefined && (feet.left !== null || feet.right !== null);
  if (!clubName && !nationalTeam && !nationality && !hasFeet) return null;

  const matchingClub = connected && searchedClub?.key === clubKey ? searchedClub.club : undefined;
  const resolvedClubUid = knownClubUid ?? matchingClub?.uid;
  const resolvedClubRef = clubRefKey || matchingClub?.refKey;
  const nation = hasNationalTeam
    ? nations.find((entry) => normalizeSearch(entry.name) === teamKey) ??
      nations.find((entry) =>
        normalizeSearch(entry.shortName) === teamKey ||
        normalizeSearch(entry.threeLetter) === teamKey
      )
    : undefined;
  const showNationality = Boolean(nationality) && normalizeSearch(nationality ?? "") !== teamKey;
  const dot = <span aria-hidden="true" className="ink-muted opacity-60">·</span>;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ink-secondary">
      {clubName && (
        <div className="inline-flex min-w-0 max-w-full items-center gap-1.5">
          <span className="shrink-0 ink-muted">CLB</span>
          <span aria-hidden="true" className="shrink-0">
            <GameAvatar
              uid={resolvedClubUid}
              refKey={resolvedClubRef}
              name={clubName}
              kind="club"
              size="xs"
              dark={dark}
              enabled={connected}
            />
          </span>
          {resolvedClubRef && onOpenRelatedEntity ? (
            <button
              type="button"
              onClick={() => onOpenRelatedEntity(resolvedClubRef, "club", clubName, resolvedClubUid)}
              className="min-w-0 truncate text-left font-semibold text-accent hover:underline"
              title={clubName}
            >
              {clubName}
            </button>
          ) : (
            <span className="min-w-0 truncate font-semibold ink-primary" title={clubName}>{clubName}</span>
          )}
        </div>
      )}
      {nationalTeam && clubName && dot}
      {nationalTeam && (
        <div className="inline-flex min-w-0 max-w-full items-center gap-1.5">
          <span className="shrink-0 ink-muted">ĐTQG</span>
          {hasNationalTeam && (
            <span aria-hidden="true" className="shrink-0">
              <GameAvatar
                uid={nation?.uid}
                refKey={nation?.refKey}
                name={nation?.name ?? nationalTeam}
                kind="nation"
                size="xs"
                dark={dark}
                enabled={connected}
              />
            </span>
          )}
          <span className="min-w-0 truncate font-semibold ink-primary" title={nationalTeam}>{nationalTeam}</span>
        </div>
      )}
      {showNationality && (clubName || nationalTeam) && dot}
      {showNationality && (
        <span>
          <span className="ink-muted">Quốc tịch</span>{" "}
          <span className="font-semibold ink-primary">{nationality}</span>
        </span>
      )}
      {hasFeet && (clubName || nationalTeam || showNationality) && dot}
      {hasFeet && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {(["left", "right"] as const).map((side, index) => {
            const value = feet?.[side];
            if (value === null || value === undefined) return null;
            const label = side === "left" ? "Chân trái" : "Chân phải";
            return (
              <span key={side} className="inline-flex items-center gap-1" title={`${label}: ${value}/20 · ${footRatingWord(value)}`}>
                {index > 0 && feet?.left !== null && <span aria-hidden="true" className="ink-muted">·</span>}
                <span className="ink-muted">{label}</span>
                <span className="font-semibold ink-primary">{footRatingWord(value)}</span>
                <span className="tabular-nums ink-muted">{value}</span>
              </span>
            );
          })}
        </span>
      )}
    </div>
  );
}
