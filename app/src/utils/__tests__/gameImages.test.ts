import { describe, it, expect, beforeEach } from "vitest";
import {
  bumpAssetGeneration,
  clearImageMissCache,
  getAssetGeneration,
  getClubCrestPalette,
  getEntityMonogram,
  getGameImageUrl,
  getPersonAvatarPalette,
  isImageKnownMissing,
  markImageFailed,
  subscribeAssetGeneration,
} from "../gameImages";

describe("gameImages — getEntityMonogram", () => {
  it("extracts accurate monograms for players including mononyms and diacritics", () => {
    expect(getEntityMonogram("Bruno Fernandes", "person")).toBe("BF");
    expect(getEntityMonogram("Pedri", "person")).toBe("PE");
    expect(getEntityMonogram("Šeško", "person")).toBe("ŠE");
    expect(getEntityMonogram("Benjamin Šeško", "person")).toBe("BŠ");
    expect(getEntityMonogram("Trent Alexander-Arnold", "person")).toBe("TA");
    expect(getEntityMonogram("", "person")).toBe("?");
    expect(getEntityMonogram("---", "person")).toBe("?");
  });

  it("filters club noise tokens (FC, CF, AC, etc.) for club and kit monograms", () => {
    expect(getEntityMonogram("Manchester United FC", "club")).toBe("MU");
    expect(getEntityMonogram("Real Madrid CF", "club")).toBe("RM");
    expect(getEntityMonogram("AC Milan", "club")).toBe("MI");
    expect(getEntityMonogram("FC Barcelona", "club")).toBe("BA");
    expect(getEntityMonogram("AS Roma", "kit")).toBe("RO");
  });

  it("extracts 3-letter single-word and 2-letter multi-word monograms for nations", () => {
    expect(getEntityMonogram("England", "nation")).toBe("ENG");
    expect(getEntityMonogram("South Korea", "nation")).toBe("SK");
    expect(getEntityMonogram("Việt Nam", "nation")).toBe("VN");
  });
});

describe("gameImages — getGameImageUrl", () => {
  it("constructs /image URLs with uid, kind, refKey, and name query parameters cleanly", () => {
    const fullUrl = new URL(
      getGameImageUrl(28108498, "person", "p_1234", "  Bruno Fernandes  ")
    );
    expect(fullUrl.pathname).toBe("/image");
    expect(fullUrl.searchParams.get("uid")).toBe("28108498");
    expect(fullUrl.searchParams.get("kind")).toBe("person");
    expect(fullUrl.searchParams.get("name")).toBe("Bruno Fernandes");
    expect(fullUrl.searchParams.get("refKey")).toBe("p_1234");

    // Omits uid when <= 0 and omits blank optional params
    const nameOnlyUrl = new URL(getGameImageUrl(0, "club", "   ", "Arsenal"));
    expect(nameOnlyUrl.searchParams.get("uid")).toBeNull();
    expect(nameOnlyUrl.searchParams.get("kind")).toBe("club");
    expect(nameOnlyUrl.searchParams.get("name")).toBe("Arsenal");
    expect(nameOnlyUrl.searchParams.get("refKey")).toBeNull();

    // Truncates float uid
    const floatUidUrl = new URL(getGameImageUrl(602.9, "kit"));
    expect(floatUidUrl.searchParams.get("uid")).toBe("602");
    expect(floatUidUrl.searchParams.get("kind")).toBe("kit");
  });
});

describe("gameImages — miss cache lifecycle", () => {
  beforeEach(() => {
    clearImageMissCache();
  });

  it("tracks failed images by uid/kind/name, normalizes name case, and clears cleanly", () => {
    expect(isImageKnownMissing(1001, "person", "Bukayo Saka")).toBe(false);

    markImageFailed(1001, "person", "  Bukayo Saka ");
    expect(isImageKnownMissing(1001, "person", "bukayo saka")).toBe(true);
    // Different kind or uid is not affected
    expect(isImageKnownMissing(1001, "club", "Bukayo Saka")).toBe(false);
    expect(isImageKnownMissing(1002, "person", "Bukayo Saka")).toBe(false);

    // Invalid key (uid <= 0 and name length < 2) is treated as known missing
    expect(isImageKnownMissing(0, "person", "")).toBe(true);
    expect(isImageKnownMissing(0, "person", "A")).toBe(true);
    expect(isImageKnownMissing(0, "club", "Arsenal")).toBe(false);

    markImageFailed(0, "club", "Arsenal");
    expect(isImageKnownMissing(0, "club", "arsenal")).toBe(true);

    clearImageMissCache();
    expect(isImageKnownMissing(1001, "person", "Bukayo Saka")).toBe(false);
    expect(isImageKnownMissing(0, "club", "Arsenal")).toBe(false);
  });
});

describe("gameImages — palette determinism & dark/light distinction", () => {
  it("returns deterministic palettes for clubs and persons and distinguishes dark vs light modes", () => {
    const clubDark1 = getClubCrestPalette("Arsenal", 602, true);
    const clubDark2 = getClubCrestPalette("Arsenal", 602, true);
    const clubLight = getClubCrestPalette("Arsenal", 602, false);

    expect(clubDark1).toEqual(clubDark2);
    expect(clubDark1.bgFrom).not.toBe(clubLight.bgFrom);
    expect(clubDark1.fg).toMatch(/^#/);
    expect(clubLight.fg).toMatch(/^#/);

    // Name-based seeding is case/whitespace invariant when uid is omitted
    const personDarkA = getPersonAvatarPalette("  Martin Odegaard ", null, true);
    const personDarkB = getPersonAvatarPalette("martin odegaard", undefined, true);
    const personLight = getPersonAvatarPalette("Martin Odegaard", null, false);

    expect(personDarkA).toEqual(personDarkB);
    expect(personDarkA.bgFrom).not.toBe(personLight.bgFrom);
    expect(personDarkA.fg).not.toBe(personLight.fg);
  });
});

describe("gameImages — reactive asset generation & cache-busting", () => {
  it("notifies subscribers, clears miss cache, and appends ?v=<gen> after bumpAssetGeneration", () => {
    let notified = 0;
    const unsubscribe = subscribeAssetGeneration(() => {
      notified += 1;
    });

    try {
      markImageFailed(99999, "person", "Rescan Player");
      expect(isImageKnownMissing(99999, "person", "Rescan Player")).toBe(true);

      const before = getAssetGeneration();
      const next = bumpAssetGeneration(before + 3);
      expect(next).toBe(before + 3);
      expect(getAssetGeneration()).toBe(next);
      expect(notified).toBe(1);
      expect(isImageKnownMissing(99999, "person", "Rescan Player")).toBe(false);

      const url = new URL(getGameImageUrl(99999, "person", undefined, "Rescan Player"));
      expect(url.searchParams.get("v")).toBe(String(next));

      // Monotonic even when lower generation is passed
      const mono = bumpAssetGeneration(1);
      expect(mono).toBe(next + 1);
      expect(notified).toBe(2);
    } finally {
      unsubscribe();
    }
  });
});
