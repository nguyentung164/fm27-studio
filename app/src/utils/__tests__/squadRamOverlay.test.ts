import { describe, expect, it } from "vitest";
import type { SquadPlayer } from "../../types";
import { applySquadRamOverlay, buildSquadRamReadEdits } from "../squadRamOverlay";

const player = (uid: number, extra: Partial<SquadPlayer> = {}): SquadPlayer => ({
  refKey: `p_${uid}`, uid, name: `P${uid}`, sortName: `P${uid}`, ca: 100, pa: 110,
  height: 180, squadNumber: 1, position: "ST", condition: 92, sharpness: 79, morale: 14, ...extra,
});

describe("squadRamOverlay", () => {
  it("reads the overlay fields for every player with a uid", () => {
    const edits = buildSquadRamReadEdits([player(1), player(0)]);
    expect(edits.map((e) => e.key)).toEqual([
      "1|ca", "1|pa", "1|condition", "1|sharpness", "1|fatigue", "1|morale", "1|world_rep",
    ]);
    expect(edits.every((e) => e.mode === "read" && e.refKey === "p_1")).toBe(true);
  });

  it("applies fresh RAM values and converts condition and sharpness", () => {
    const [next] = applySquadRamOverlay([player(1)], [
      { key: "1|pa", ok: true, written: false, skipped: false, fallbackNeeded: false, value: "111" },
      { key: "1|condition", ok: true, written: false, skipped: false, fallbackNeeded: false, value: "10000" },
      { key: "1|sharpness", ok: true, written: false, skipped: false, fallbackNeeded: false, value: "7900" },
      { key: "1|world_rep", ok: true, written: false, skipped: false, fallbackNeeded: false, value: "4750" },
    ]);
    expect(next).toMatchObject({ pa: 111, condition: 100, sharpness: 79, reputation: 4750, ca: 100 });
  });

  it("keeps binding values when RAM reads fail or are not numeric", () => {
    const original = player(1);
    const [next] = applySquadRamOverlay([original], [
      { key: "1|ca", ok: false, written: false, skipped: false, fallbackNeeded: true, value: "150" },
      { key: "1|pa", ok: true, written: false, skipped: false, fallbackNeeded: false, value: "" },
    ]);
    expect(next).toBe(original);
  });
});
