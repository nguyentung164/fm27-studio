import { describe, expect, it } from "vitest";
import {
  computeVirtualRange,
  DEFAULT_VIRTUAL_OVERSCAN,
  DEFAULT_VIRTUAL_THRESHOLD,
} from "../useVirtualRows";

describe("useVirtualRows — computeVirtualRange", () => {
  describe("below-threshold and bypass conditions", () => {
    it("bypasses virtualization when totalCount is at or below default threshold (60)", () => {
      const atThreshold = computeVirtualRange({
        totalCount: DEFAULT_VIRTUAL_THRESHOLD,
        scrollTop: 500,
        viewportHeight: 400,
        rowHeight: 46,
      });

      expect(atThreshold).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 60,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 60 * 46,
      });

      const belowThreshold = computeVirtualRange({
        totalCount: 25,
        scrollTop: 0,
        viewportHeight: 500,
        rowHeight: 46,
      });

      expect(belowThreshold).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 25,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 25 * 46,
      });
    });

    it("respects custom threshold values", () => {
      const bypass = computeVirtualRange({
        totalCount: 100,
        scrollTop: 200,
        viewportHeight: 400,
        rowHeight: 40,
        threshold: 100,
      });
      expect(bypass.isVirtualized).toBe(false);
      expect(bypass.startIndex).toBe(0);
      expect(bypass.endIndex).toBe(100);

      const active = computeVirtualRange({
        totalCount: 101,
        scrollTop: 200,
        viewportHeight: 400,
        rowHeight: 40,
        threshold: 100,
      });
      expect(active.isVirtualized).toBe(true);
    });

    it("bypasses virtualization when viewportHeight is 0 or negative", () => {
      const zeroVp = computeVirtualRange({
        totalCount: 250,
        scrollTop: 0,
        viewportHeight: 0,
        rowHeight: 50,
      });
      expect(zeroVp).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 250,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 12500,
      });

      const negVp = computeVirtualRange({
        totalCount: 250,
        scrollTop: 100,
        viewportHeight: -20,
        rowHeight: 50,
      });
      expect(negVp.isVirtualized).toBe(false);
      expect(negVp.endIndex).toBe(250);
    });

    it("handles zero rows cleanly", () => {
      const empty = computeVirtualRange({
        totalCount: 0,
        scrollTop: 0,
        viewportHeight: 600,
        rowHeight: 48,
      });

      expect(empty).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 0,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 0,
      });
    });
  });

  describe("top, middle, and bottom scroll ranges", () => {
    it("computes exact top-of-list range with overscan clamped at 0", () => {
      const res = computeVirtualRange({
        totalCount: 500,
        scrollTop: 0,
        viewportHeight: 500,
        rowHeight: 50,
        overscan: 10,
      });

      expect(res).toEqual({
        isVirtualized: true,
        startIndex: 0,
        endIndex: 20, // ceil(500 / 50) + 10
        topSpacerHeight: 0,
        bottomSpacerHeight: 480 * 50,
        totalHeight: 500 * 50,
      });
    });

    it("computes exact middle-of-list range and invariant total height", () => {
      const rowHeight = 46;
      const totalCount = 1000;
      const res = computeVirtualRange({
        totalCount,
        scrollTop: 4600, // exactly row 100
        viewportHeight: 460, // 10 visible rows
        rowHeight,
        overscan: 8,
      });

      expect(res.isVirtualized).toBe(true);
      expect(res.startIndex).toBe(92); // 100 - 8
      expect(res.endIndex).toBe(118); // 110 + 8
      expect(res.topSpacerHeight).toBe(92 * rowHeight);
      expect(res.bottomSpacerHeight).toBe((totalCount - 118) * rowHeight);
      expect(res.totalHeight).toBe(totalCount * rowHeight);

      // Spacer + rendered rows height invariant
      const renderedHeight = (res.endIndex - res.startIndex) * rowHeight;
      expect(res.topSpacerHeight + renderedHeight + res.bottomSpacerHeight).toBe(
        res.totalHeight
      );
    });

    it("computes bottom-of-list range with endIndex clamped to totalCount and zero bottom spacer", () => {
      const rowHeight = 50;
      const totalCount = 200;
      const viewportHeight = 500; // 10 rows
      const maxScrollTop = totalCount * rowHeight - viewportHeight; // 9500

      const res = computeVirtualRange({
        totalCount,
        scrollTop: maxScrollTop,
        viewportHeight,
        rowHeight,
        overscan: DEFAULT_VIRTUAL_OVERSCAN,
      });

      expect(res).toEqual({
        isVirtualized: true,
        startIndex: 180, // floor(9500/50) - 10 = 190 - 10
        endIndex: 200, // clamped from 210 -> 200
        topSpacerHeight: 180 * 50,
        bottomSpacerHeight: 0,
        totalHeight: 10000,
      });
    });

    it("handles non-exact pixel scroll offsets using floor for start and ceil for end", () => {
      const res = computeVirtualRange({
        totalCount: 150,
        scrollTop: 525, // row 10.5
        viewportHeight: 310, // ends at 835 -> row 16.7 -> ceil = 17
        rowHeight: 50,
        overscan: 2,
      });

      expect(res.isVirtualized).toBe(true);
      expect(res.startIndex).toBe(8); // floor(10.5) - 2 = 8
      expect(res.endIndex).toBe(19); // ceil(16.7) + 2 = 19
      expect(res.topSpacerHeight).toBe(400);
      expect(res.bottomSpacerHeight).toBe((150 - 19) * 50);
    });
  });

  describe("overscan clamping and edge cases", () => {
    it("supports overscan = 0 without extra buffer rows", () => {
      const res = computeVirtualRange({
        totalCount: 200,
        scrollTop: 1000,
        viewportHeight: 500,
        rowHeight: 50,
        overscan: 0,
      });

      expect(res.isVirtualized).toBe(true);
      expect(res.startIndex).toBe(20);
      expect(res.endIndex).toBe(30);
      expect(res.topSpacerHeight).toBe(1000);
      expect(res.bottomSpacerHeight).toBe(170 * 50);
    });

    it("clamps negative scrollTop and negative overscan safely", () => {
      const res = computeVirtualRange({
        totalCount: 200,
        scrollTop: -120,
        viewportHeight: 400,
        rowHeight: 40,
        overscan: -5,
      });

      expect(res.isVirtualized).toBe(true);
      expect(res.startIndex).toBe(0);
      expect(res.endIndex).toBe(10);
      expect(res.topSpacerHeight).toBe(0);
      expect(res.bottomSpacerHeight).toBe(190 * 40);
    });

    it("clamps extreme overscan cleanly to [0, totalCount]", () => {
      const res = computeVirtualRange({
        totalCount: 80,
        scrollTop: 1000,
        viewportHeight: 400,
        rowHeight: 40,
        overscan: 500,
      });

      expect(res).toEqual({
        isVirtualized: true,
        startIndex: 0,
        endIndex: 80,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 80 * 40,
      });
    });

    it("handles scrollTop beyond totalHeight without startIndex exceeding totalCount", () => {
      const res = computeVirtualRange({
        totalCount: 100,
        scrollTop: 999999,
        viewportHeight: 400,
        rowHeight: 40,
        overscan: 5,
      });

      expect(res.isVirtualized).toBe(true);
      expect(res.startIndex).toBe(100);
      expect(res.endIndex).toBe(100);
      expect(res.topSpacerHeight).toBe(4000);
      expect(res.bottomSpacerHeight).toBe(0);
    });

    it("safely bypasses virtualization on non-positive or non-finite rowHeight / totalCount", () => {
      expect(
        computeVirtualRange({
          totalCount: 500,
          scrollTop: 100,
          viewportHeight: 500,
          rowHeight: 0,
        })
      ).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 500,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 0,
      });

      expect(
        computeVirtualRange({
          totalCount: -10,
          scrollTop: Number.NaN,
          viewportHeight: 500,
          rowHeight: 46,
        })
      ).toEqual({
        isVirtualized: false,
        startIndex: 0,
        endIndex: 0,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: 0,
      });
    });
  });
});
