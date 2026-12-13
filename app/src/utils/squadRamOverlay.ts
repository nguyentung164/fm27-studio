import type { RamDirectBatchEdit, RamDirectBatchItemResult, SquadPlayer } from "../types";
import { RAM_PLAYER_FIELD_TEMPLATES } from "./ramEntityHydrator";

/**
 * FM27's UI bindings used by /api/squad keep returning cached values after a
 * direct RAM write. These fields are re-read from RAM so the squad table shows
 * edits immediately.
 */
const OVERLAY_FIELDS: ReadonlyArray<{
  ramKey: string;
  squadKey: "ca" | "pa" | "condition" | "sharpness" | "fatigue" | "morale" | "reputation";
  scale?: number;
}> = [
  { ramKey: "ca", squadKey: "ca" },
  { ramKey: "pa", squadKey: "pa" },
  { ramKey: "condition", squadKey: "condition", scale: 100 },
  { ramKey: "sharpness", squadKey: "sharpness", scale: 100 },
  { ramKey: "fatigue", squadKey: "fatigue" },
  { ramKey: "morale", squadKey: "morale" },
  { ramKey: "world_rep", squadKey: "reputation" },
];

const SEP = "|";

export function buildSquadRamReadEdits(players: readonly SquadPlayer[]): RamDirectBatchEdit[] {
  const edits: RamDirectBatchEdit[] = [];
  for (const player of players) {
    if (!(player.uid > 0) || !player.refKey) continue;
    for (const field of OVERLAY_FIELDS) {
      const tpl = RAM_PLAYER_FIELD_TEMPLATES.find((t) => t.key === field.ramKey);
      if (!tpl) continue;
      edits.push({
        key: `${player.uid}${SEP}${field.ramKey}`,
        refKey: player.refKey,
        uid: player.uid,
        sectionGroup: tpl.sectionGroup,
        path: tpl.path,
        name: tpl.name,
        value: "",
        mode: "read",
      });
    }
  }
  return edits;
}

export function applySquadRamOverlay(
  players: readonly SquadPlayer[],
  results: readonly RamDirectBatchItemResult[]
): SquadPlayer[] {
  const values = new Map<string, number>();
  for (const result of results) {
    if (!result.ok || result.fallbackNeeded) continue;
    const raw = String(result.value ?? "").trim();
    if (!/^-?\d+$/.test(raw)) continue;
    values.set(result.key, Number(raw));
  }
  if (values.size === 0) return [...players];

  return players.map((player) => {
    let next: SquadPlayer | undefined;
    for (const field of OVERLAY_FIELDS) {
      const raw = values.get(`${player.uid}${SEP}${field.ramKey}`);
      if (raw === undefined) continue;
      const value = field.scale ? Math.round(raw / field.scale) : raw;
      if (player[field.squadKey] === value) continue;
      next ??= { ...player };
      next[field.squadKey] = value;
    }
    return next ?? player;
  });
}
