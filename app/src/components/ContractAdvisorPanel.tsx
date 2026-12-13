import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Coins,
  Crown,
  RotateCcw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Wallet,
} from "lucide-react";
import type { SquadPlayer, WagePeriod } from "../types";
import {
  extractSquadWeeklyWages,
  parsePlayerWeeklyWage,
  simulateContractImpact,
  UEFA_FFP_MAX_AMORTIZATION_YEARS,
} from "../utils/contractAdvisor";
import { formatWageByPeriod, getWagePeriodLabel } from "../utils/displayUnits";
import { formatMoney } from "../utils/text";
import { MoneyInput } from "./MoneyInput";

export interface ContractAdvisorPanelProps {
  squad: SquadPlayer[];
  clubWeeklyWageBudget?: number;
  clubCurrentWeeklyWageBill?: number;
  clubBalance?: number;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  dark: boolean;
  initialPlayer?: { name: string; currentWeeklyWage?: number };
}

function toNum(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export const ContractAdvisorPanel: React.FC<ContractAdvisorPanelProps> = ({
  squad,
  clubWeeklyWageBudget,
  clubCurrentWeeklyWageBill,
  clubBalance,
  currencySymbol,
  wagePeriod = "weekly",
  dark,
  initialPlayer,
}) => {
  const [selectedPlayerKey, setSelectedPlayerKey] = useState<string>(
    initialPlayer ? "__initial__" : "__new__"
  );
  const [activePlayerName, setActivePlayerName] = useState<string>(
    initialPlayer?.name ?? ""
  );

  const [transferFeeRaw, setTransferFeeRaw] = useState<string>(
    initialPlayer ? "0" : "25000000"
  );
  const [proposedWageRaw, setProposedWageRaw] = useState<string>(() => {
    if (initialPlayer?.currentWeeklyWage && initialPlayer.currentWeeklyWage > 0) {
      return String(Math.round(initialPlayer.currentWeeklyWage * 1.15));
    }
    return "120000";
  });
  const [currentWageRaw, setCurrentWageRaw] = useState<string>(() =>
    initialPlayer?.currentWeeklyWage && initialPlayer.currentWeeklyWage > 0
      ? String(Math.round(initialPlayer.currentWeeklyWage))
      : "0"
  );
  const [contractYears, setContractYears] = useState<number>(4);
  const [signingBonusRaw, setSigningBonusRaw] = useState<string>("2500000");
  const [agentFeeRaw, setAgentFeeRaw] = useState<string>("1500000");
  const [appearanceFeeRaw, setAppearanceFeeRaw] = useState<string>("15000");
  const [expectedApps, setExpectedApps] = useState<number>(35);
  const [goalBonusRaw, setGoalBonusRaw] = useState<string>("10000");
  const [expectedGoals, setExpectedGoals] = useState<number>(10);

  // Sync if parent supplies a new initialPlayer
  useEffect(() => {
    if (!initialPlayer) return;
    setSelectedPlayerKey("__initial__");
    setActivePlayerName(initialPlayer.name);
    setTransferFeeRaw("0");
    const baseWage =
      typeof initialPlayer.currentWeeklyWage === "number" &&
      Number.isFinite(initialPlayer.currentWeeklyWage) &&
      initialPlayer.currentWeeklyWage > 0
        ? Math.round(initialPlayer.currentWeeklyWage)
        : 0;
    setCurrentWageRaw(String(baseWage));
    if (baseWage > 0) {
      setProposedWageRaw(String(Math.round(baseWage * 1.15)));
    }
  }, [initialPlayer]);

  // Squad sorted by highest weekly wage for quick picker & wage pyramid visualization
  const squadWithWages = useMemo(() => {
    return (Array.isArray(squad) ? squad : [])
      .map((player) => ({
        player,
        weeklyWage: parsePlayerWeeklyWage(player.wage),
      }))
      .sort((a, b) => b.weeklyWage - a.weeklyWage || b.player.ca - a.player.ca);
  }, [squad]);

  const existingSquadWeeklyWages = useMemo(
    () => extractSquadWeeklyWages(squad),
    [squad]
  );

  const effectiveCurrentBill = useMemo(() => {
    if (
      typeof clubCurrentWeeklyWageBill === "number" &&
      Number.isFinite(clubCurrentWeeklyWageBill) &&
      clubCurrentWeeklyWageBill >= 0
    ) {
      return clubCurrentWeeklyWageBill;
    }
    return existingSquadWeeklyWages.reduce((sum, w) => sum + w, 0);
  }, [clubCurrentWeeklyWageBill, existingSquadWeeklyWages]);

  const isRenewalMode = selectedPlayerKey !== "__new__";

  // Custom (non-native) mode/player picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const pickerListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown, true);
    // Focus the selected option when opening for keyboard navigation
    const raf = requestAnimationFrame(() => {
      const list = pickerListRef.current;
      const target =
        list?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ??
        list?.querySelector<HTMLButtonElement>('[role="option"]');
      target?.focus();
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [pickerOpen]);

  const handlePickerListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const items = Array.from(
      pickerListRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
    );
    if (items.length === 0) return;
    e.preventDefault();
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else if (e.key === "ArrowDown") next = idx < 0 ? 0 : Math.min(items.length - 1, idx + 1);
    else next = idx < 0 ? items.length - 1 : Math.max(0, idx - 1);
    items[next].focus();
    items[next].scrollIntoView({ block: "nearest" });
  };

  const selectedPickerLabel = (() => {
    if (selectedPlayerKey === "__new__") return "Tân binh / Chuyển nhượng mới";
    if (selectedPlayerKey === "__initial__" && initialPlayer) {
      return `Gia hạn: ${initialPlayer.name}`;
    }
    const match = squadWithWages.find((s) => s.player.refKey === selectedPlayerKey);
    return match ? `Gia hạn: ${match.player.name}` : "Tân binh / Chuyển nhượng mới";
  })();

  const pickPlayerKey = (value: string) => {
    setPickerOpen(false);
    if (value !== selectedPlayerKey) handleSelectModeOrPlayer(value);
  };

  const pickerOptionClass = (selected: boolean) =>
    `w-full min-h-8 py-1.5 flex items-center justify-between gap-3 px-2.5 rounded-lg text-[11.5px] text-left transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
      selected
        ? "bg-accent-soft text-accent font-semibold"
        : "ink-primary hover:bg-[var(--bg-row-hover)] focus:bg-[var(--bg-row-hover)] font-medium"
    }`;

  const handleSelectModeOrPlayer = (value: string) => {
    setSelectedPlayerKey(value);
    if (value === "__new__") {
      setActivePlayerName("");
      setCurrentWageRaw("0");
      if (toNum(transferFeeRaw) === 0) {
        setTransferFeeRaw("25000000");
      }
      return;
    }
    if (value === "__initial__" && initialPlayer) {
      const oldWage = Math.round(initialPlayer.currentWeeklyWage ?? 0);
      setActivePlayerName(initialPlayer.name);
      setTransferFeeRaw("0");
      setCurrentWageRaw(String(oldWage));
      if (oldWage > 0) {
        setProposedWageRaw(String(Math.round(oldWage * 1.15)));
      }
      return;
    }
    const found = squadWithWages.find((item) => item.player.refKey === value);
    if (found) {
      setActivePlayerName(found.player.name);
      setTransferFeeRaw("0");
      setCurrentWageRaw(String(found.weeklyWage));
      const suggested =
        found.weeklyWage > 0 ? Math.round(found.weeklyWage * 1.15) : 50000;
      setProposedWageRaw(String(suggested));
    }
  };

  const handleReset = () => {
    setSelectedPlayerKey("__new__");
    setActivePlayerName("");
    setTransferFeeRaw("25000000");
    setProposedWageRaw("120000");
    setCurrentWageRaw("0");
    setContractYears(4);
    setSigningBonusRaw("2500000");
    setAgentFeeRaw("1500000");
    setAppearanceFeeRaw("15000");
    setExpectedApps(35);
    setGoalBonusRaw("10000");
    setExpectedGoals(10);
  };

  const result = useMemo(
    () =>
      simulateContractImpact({
        transferFee: toNum(transferFeeRaw),
        proposedWeeklyWage: toNum(proposedWageRaw),
        contractYears,
        signingBonus: toNum(signingBonusRaw),
        agentFee: toNum(agentFeeRaw),
        appearanceFee: toNum(appearanceFeeRaw),
        expectedAppsPerSeason: expectedApps,
        goalBonus: toNum(goalBonusRaw),
        expectedGoalsPerSeason: expectedGoals,
        existingSquadWeeklyWages,
        clubWeeklyWageBudget,
        clubCurrentWeeklyWageBill: effectiveCurrentBill,
        clubBalance,
        currentPlayerWeeklyWage: isRenewalMode ? toNum(currentWageRaw) : 0,
      }),
    [
      transferFeeRaw,
      proposedWageRaw,
      contractYears,
      signingBonusRaw,
      agentFeeRaw,
      appearanceFeeRaw,
      expectedApps,
      goalBonusRaw,
      expectedGoals,
      existingSquadWeeklyWages,
      clubWeeklyWageBudget,
      effectiveCurrentBill,
      clubBalance,
      isRenewalMode,
      currentWageRaw,
    ]
  );

  // Stacked annual FFP breakdown segments
  const ffpSegments = useMemo(() => {
    const total = result.totalAnnualFfpCost;
    const raw = [
      {
        id: "amort",
        label: "Khấu hao chuyển nhượng",
        value: result.amortizationPerYear,
        barClass: "bg-sky-500",
        dotClass: "bg-sky-500",
      },
      {
        id: "wage",
        label: "Lương cơ bản / năm",
        value: result.annualBaseWage,
        barClass: "bg-emerald-500",
        dotClass: "bg-emerald-500",
      },
      {
        id: "upfront",
        label: "Thưởng ký + Đại diện / năm",
        value: result.annualUpfrontAmortized,
        barClass: "bg-amber-500",
        dotClass: "bg-amber-500",
      },
      {
        id: "bonuses",
        label: "Thưởng ra sân & bàn thắng",
        value: result.annualVariableBonuses,
        barClass: "bg-violet-500",
        dotClass: "bg-violet-500",
      },
    ];
    return raw.map((seg) => ({
      ...seg,
      pct: total > 0 ? (seg.value / total) * 100 : 0,
    }));
  }, [result]);

  // Mini wage pyramid preview (Top earners + proposed contract positioned in rank)
  const wagePyramidPreview = useMemo(() => {
    const proposed = toNum(proposedWageRaw);
    const peers = squadWithWages
      .filter(
        (item) =>
          item.weeklyWage > 0 &&
          (!isRenewalMode || item.player.refKey !== selectedPlayerKey)
      )
      .slice(0, 5)
      .map((item) => ({
        id: item.player.refKey,
        name: item.player.name,
        position: item.player.position,
        wage: item.weeklyWage,
        isProposed: false,
      }));

    const combined = [
      ...peers,
      {
        id: "__proposed__",
        name: activePlayerName
          ? `${activePlayerName} (Đề nghị)`
          : "Hợp đồng đang mô phỏng",
        position: isRenewalMode ? "Gia hạn" : "Tân binh",
        wage: proposed,
        isProposed: true,
      },
    ].sort((a, b) => b.wage - a.wage);

    const maxWage = Math.max(1, ...combined.map((c) => c.wage));
    return combined.slice(0, 6).map((item) => ({
      ...item,
      widthPct: Math.max(6, Math.round((item.wage / maxWage) * 100)),
    }));
  }, [
    squadWithWages,
    proposedWageRaw,
    isRenewalMode,
    selectedPlayerKey,
    activePlayerName,
  ]);

  const currentUtilizationPct =
    clubWeeklyWageBudget && clubWeeklyWageBudget > 0
      ? Math.round((effectiveCurrentBill / clubWeeklyWageBudget) * 1000) / 10
      : null;

  const riskStyles =
    result.riskLevel === "danger"
      ? {
          card: dark
            ? "bg-rose-500/14 text-rose-200"
            : "bg-rose-500/12 text-rose-800",
          badge: dark
            ? "bg-rose-500/25 text-rose-200"
            : "bg-rose-500/20 text-rose-800",
          icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
          tag: "RỦI RO CAO",
        }
      : result.riskLevel === "caution"
      ? {
          card: dark
            ? "bg-amber-500/14 text-amber-200"
            : "bg-amber-500/12 text-amber-800",
          badge: dark
            ? "bg-amber-500/25 text-amber-200"
            : "bg-amber-500/20 text-amber-800",
          icon: <AlertTriangle className="w-4 h-4 shrink-0" />,
          tag: "CẦN CÂN NHẮC",
        }
      : {
          card: dark
            ? "bg-emerald-500/14 text-emerald-200"
            : "bg-emerald-500/12 text-emerald-800",
          badge: dark
            ? "bg-emerald-500/25 text-emerald-200"
            : "bg-emerald-500/20 text-emerald-800",
          icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
          tag: "AN TOÀN FFP",
        };

  const proposedPeriodText = formatWageByPeriod(
    toNum(proposedWageRaw),
    currencySymbol,
    wagePeriod
  );

  return (
    <div className="space-y-3 animate-enter min-w-0">
      {/* =================================================================
          HEADER + QUICK RENEWAL PLAYER PICKER
         ================================================================= */}
      <div className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Calculator className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold ink-primary tracking-tight">
                Cố vấn Đàm phán Hợp đồng &amp; Khấu hao FFP
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold">
                Chuẩn UEFA FFP (Trần khấu hao {UEFA_FFP_MAX_AMORTIZATION_YEARS} năm)
              </span>
            </div>
            <p className="text-[11.5px] ink-muted mt-0.5">
              Tính chi phí FFP thật mỗi năm, tổng cam kết hợp đồng và cảnh báo phá cấu trúc lương CLB theo thời gian thực.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Quick Mode / Squad Renewal Selector */}
          <div className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-xl">
            {isRenewalMode ? (
              <UserCheck className="w-3.5 h-3.5 text-accent shrink-0" />
            ) : (
              <UserPlus className="w-3.5 h-3.5 text-accent shrink-0" />
            )}
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                aria-label="Chọn chế độ hoặc cầu thủ để mô phỏng gia hạn"
                aria-haspopup="listbox"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((o) => !o)}
                onKeyDown={(e) => {
                  if (!pickerOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                    e.preventDefault();
                    setPickerOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1 bg-transparent text-[12px] font-semibold ink-primary focus:outline-none cursor-pointer max-w-[220px]"
              >
                <span className="truncate">{selectedPickerLabel}</span>
                <ChevronDown
                  className={`w-3 h-3 shrink-0 opacity-75 transition-transform ${
                    pickerOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {pickerOpen && (
                <div
                  ref={pickerListRef}
                  role="listbox"
                  aria-label="Chọn chế độ hoặc cầu thủ để mô phỏng gia hạn"
                  onKeyDown={handlePickerListKeyDown}
                  className="surface-modal absolute right-0 top-[calc(100%+9px)] z-30 w-[300px] max-h-[340px] overflow-y-auto rounded-xl p-1 space-y-0.5 animate-enter"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedPlayerKey === "__new__"}
                    onClick={() => pickPlayerKey("__new__")}
                    className={pickerOptionClass(selectedPlayerKey === "__new__")}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <UserPlus className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span className="truncate">Tân binh / Chuyển nhượng mới</span>
                    </span>
                    {selectedPlayerKey === "__new__" && (
                      <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                    )}
                  </button>
                  {initialPlayer && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selectedPlayerKey === "__initial__"}
                      onClick={() => pickPlayerKey("__initial__")}
                      className={pickerOptionClass(selectedPlayerKey === "__initial__")}
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <UserCheck className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span className="truncate">Gia hạn: {initialPlayer.name}</span>
                      </span>
                      {selectedPlayerKey === "__initial__" && (
                        <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                      )}
                    </button>
                  )}
                  {squadWithWages.length > 0 && (
                    <div role="group" aria-label="Gia hạn cầu thủ trong đội">
                      <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                        Gia hạn cầu thủ trong đội
                      </div>
                      <div className="space-y-0.5">
                        {squadWithWages.map(({ player, weeklyWage }) => {
                          const selected = selectedPlayerKey === player.refKey;
                          return (
                            <button
                              key={player.refKey}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => pickPlayerKey(player.refKey)}
                              className={pickerOptionClass(selected)}
                            >
                              <span className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                                <span className="truncate">{player.name}</span>
                                <span className={`shrink-0 text-[10.5px] tabular-nums ${selected ? "opacity-80" : "ink-muted"}`}>
                                  {player.position || "—"} ·{" "}
                                  {weeklyWage > 0
                                    ? `${formatMoney(weeklyWage, currencySymbol)}/w`
                                    : "—"}
                                </span>
                              </span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            title="Đặt lại thông số mặc định"
            className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Đặt lại
          </button>
        </div>
      </div>

      {/* =================================================================
          MAIN 2-COLUMN TONAL CALCULATOR
         ================================================================= */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* LEFT: INPUT CONTROLS (5 cols) */}
        <div className="xl:col-span-5 space-y-3">
          {/* Card 1: Core Transfer & Base Wage */}
          <div className="surface-card rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-accent" />
                <h4 className="text-[13px] font-bold ink-primary">
                  Thông số chuyển nhượng &amp; lương cơ bản
                </h4>
              </div>
              {isRenewalMode && activePlayerName && (
                <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold truncate max-w-[160px]">
                  Gia hạn: {activePlayerName}
                </span>
              )}
            </div>

            {/* Transfer Fee */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <label
                  htmlFor="ffp-transfer-fee"
                  className="font-semibold ink-secondary"
                >
                  Phí chuyển nhượng ({currencySymbol})
                </label>
                <span className="ink-muted tabular-nums">
                  {formatMoney(toNum(transferFeeRaw), currencySymbol)}
                </span>
              </div>
              <div className="surface-well flex items-center rounded-xl h-9 px-3">
                <span className="text-[12.5px] font-bold ink-muted mr-2">
                  {currencySymbol}
                </span>
                <MoneyInput
                  id="ffp-transfer-fee"
                  value={transferFeeRaw}
                  onValueChange={setTransferFeeRaw}
                  placeholder="0"
                  className="w-full bg-transparent text-[13px] font-bold ink-primary focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {[0, 10_000_000, 30_000_000, 60_000_000, 100_000_000].map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTransferFeeRaw(String(preset))}
                      className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold transition cursor-pointer tabular-nums ${
                        toNum(transferFeeRaw) === preset
                          ? "bg-accent-soft text-accent"
                          : "surface-elevated ink-muted hover:ink-primary"
                      }`}
                    >
                      {preset === 0
                        ? "Miễn phí / Gia hạn"
                        : formatMoney(preset, currencySymbol)}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Proposed Weekly Wage */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <label
                  htmlFor="ffp-weekly-wage"
                  className="font-semibold ink-secondary"
                >
                  Lương đề nghị (theo tuần)
                </label>
                <span className="ink-muted tabular-nums">
                  {formatMoney(toNum(proposedWageRaw) * 52, currencySymbol)}/năm
                  {wagePeriod !== "weekly" && proposedPeriodText
                    ? ` · ${proposedPeriodText}`
                    : ""}
                </span>
              </div>
              <div className="surface-well flex items-center rounded-xl h-9 px-3">
                <span className="text-[12.5px] font-bold ink-muted mr-2">
                  {currencySymbol}
                </span>
                <MoneyInput
                  id="ffp-weekly-wage"
                  value={proposedWageRaw}
                  onValueChange={setProposedWageRaw}
                  placeholder="0"
                  className="w-full bg-transparent text-[13px] font-bold ink-primary focus:outline-none"
                />
                <span className="text-[11px] font-semibold ink-muted ml-2 shrink-0">
                  /tuần
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {[30_000, 75_000, 120_000, 200_000, 300_000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setProposedWageRaw(String(preset))}
                    className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold transition cursor-pointer tabular-nums ${
                      toNum(proposedWageRaw) === preset
                        ? "bg-accent-soft text-accent"
                        : "surface-elevated ink-muted hover:ink-primary"
                    }`}
                  >
                    {formatMoney(preset, currencySymbol)}/w
                  </button>
                ))}
              </div>
            </div>

            {/* Current Wage (Renewal Mode) */}
            {isRenewalMode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <label
                    htmlFor="ffp-current-wage"
                    className="font-semibold ink-secondary"
                  >
                    Lương hiện tại (trừ vào biến động ròng)
                  </label>
                  <span className="ink-muted tabular-nums">
                    Chênh lệch:{" "}
                    <strong className="ink-primary">
                      {result.netWeeklyWageDelta >= 0 ? "+" : "-"}
                      {formatMoney(
                        Math.abs(result.netWeeklyWageDelta),
                        currencySymbol
                      )}
                      /w
                    </strong>
                  </span>
                </div>
                <div className="surface-well flex items-center rounded-xl h-9 px-3">
                  <span className="text-[12.5px] font-bold ink-muted mr-2">
                    {currencySymbol}
                  </span>
                  <MoneyInput
                    id="ffp-current-wage"
                    value={currentWageRaw}
                    onValueChange={setCurrentWageRaw}
                    placeholder="0"
                    className="w-full bg-transparent text-[13px] font-bold ink-primary focus:outline-none"
                  />
                  <span className="text-[11px] font-semibold ink-muted ml-2 shrink-0">
                    /tuần
                  </span>
                </div>
              </div>
            )}

            {/* Contract Length (1-5 years) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-semibold ink-secondary">
                  Thời hạn hợp đồng
                </span>
                <span className="ink-muted tabular-nums">
                  Khấu hao CN chia{" "}
                  <strong className="ink-primary">
                    {Math.min(UEFA_FFP_MAX_AMORTIZATION_YEARS, contractYears)} năm
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((yr) => {
                  const active = contractYears === yr;
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setContractYears(yr)}
                      className={`h-8 rounded-xl text-[12px] font-bold transition cursor-pointer tabular-nums ${
                        active
                          ? "bg-accent text-white shadow-sm"
                          : "surface-elevated ink-secondary hover:ink-primary"
                      }`}
                    >
                      {yr} năm
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card 2: Signing Fees & Variable Bonuses */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-accent" />
              <h4 className="text-[13px] font-bold ink-primary">
                Phí lót tay, Đại diện &amp; Điều khoản thưởng
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="ffp-signing-bonus"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Thưởng ký HĐ (Signing Bonus)
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <span className="text-[11.5px] font-bold ink-muted mr-1.5">
                    {currencySymbol}
                  </span>
                  <MoneyInput
                    id="ffp-signing-bonus"
                    value={signingBonusRaw}
                    onValueChange={setSigningBonusRaw}
                    placeholder="0"
                    className="w-full bg-transparent text-[12.5px] font-bold ink-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="ffp-agent-fee"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Phí người đại diện (Agent Fee)
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <span className="text-[11.5px] font-bold ink-muted mr-1.5">
                    {currencySymbol}
                  </span>
                  <MoneyInput
                    id="ffp-agent-fee"
                    value={agentFeeRaw}
                    onValueChange={setAgentFeeRaw}
                    placeholder="0"
                    className="w-full bg-transparent text-[12.5px] font-bold ink-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Appearance Fee & Expected Apps */}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-7 space-y-1">
                <label
                  htmlFor="ffp-app-fee"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Thưởng ra sân / trận
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <span className="text-[11.5px] font-bold ink-muted mr-1.5">
                    {currencySymbol}
                  </span>
                  <MoneyInput
                    id="ffp-app-fee"
                    value={appearanceFeeRaw}
                    onValueChange={setAppearanceFeeRaw}
                    placeholder="0"
                    className="w-full bg-transparent text-[12.5px] font-bold ink-primary focus:outline-none"
                  />
                </div>
              </div>
              <div className="col-span-5 space-y-1">
                <label
                  htmlFor="ffp-expected-apps"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Số trận / mùa
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <input
                    id="ffp-expected-apps"
                    type="number"
                    min={0}
                    max={70}
                    value={expectedApps}
                    onChange={(e) =>
                      setExpectedApps(
                        Math.max(0, Math.min(70, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full bg-transparent text-right text-[12.5px] font-bold ink-primary tabular-nums focus:outline-none"
                  />
                  <span className="text-[10.5px] ink-muted ml-1.5">trận</span>
                </div>
              </div>
            </div>

            {/* Goal Bonus & Expected Goals */}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-7 space-y-1">
                <label
                  htmlFor="ffp-goal-bonus"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Thưởng bàn thắng / bàn
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <span className="text-[11.5px] font-bold ink-muted mr-1.5">
                    {currencySymbol}
                  </span>
                  <MoneyInput
                    id="ffp-goal-bonus"
                    value={goalBonusRaw}
                    onValueChange={setGoalBonusRaw}
                    placeholder="0"
                    className="w-full bg-transparent text-[12.5px] font-bold ink-primary focus:outline-none"
                  />
                </div>
              </div>
              <div className="col-span-5 space-y-1">
                <label
                  htmlFor="ffp-expected-goals"
                  className="text-[11px] font-semibold ink-secondary block"
                >
                  Số bàn / mùa
                </label>
                <div className="surface-well flex items-center rounded-xl h-8.5 px-2.5">
                  <input
                    id="ffp-expected-goals"
                    type="number"
                    min={0}
                    max={80}
                    value={expectedGoals}
                    onChange={(e) =>
                      setExpectedGoals(
                        Math.max(0, Math.min(80, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full bg-transparent text-right text-[12.5px] font-bold ink-primary tabular-nums focus:outline-none"
                  />
                  <span className="text-[10.5px] ink-muted ml-1.5">bàn</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: LIVE FFP & WAGE STRUCTURE ANALYSIS (7 cols) */}
        <div className="xl:col-span-7 space-y-3">
          {/* Risk Verdict Banner */}
          <div className={`rounded-2xl px-4 py-3 space-y-2 ${riskStyles.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {riskStyles.icon}
                <span className="text-[13.5px] font-extrabold tracking-tight">
                  {result.verdictLabel}
                </span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold tracking-wide ${riskStyles.badge}`}
              >
                {riskStyles.tag}
              </span>
            </div>

            {result.warnings.length > 0 ? (
              <ul className="space-y-1 text-[12px] opacity-95">
                {result.warnings.map((w, idx) => (
                  <li key={`warn-${idx}`} className="flex items-start gap-1.5">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-current shrink-0 opacity-80" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-1.5 text-[12px] opacity-90">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Thương vụ nằm trong giới hạn quỹ lương và không phá vỡ bậc lương hiện tại của CLB.
                </span>
              </div>
            )}
          </div>

          {/* True Annual FFP Cost + Stacked Bar Breakdown */}
          <div className="surface-card rounded-2xl p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* True Annual FFP Cost */}
              <div className="surface-well rounded-xl p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                    Chi phí FFP thật / năm
                  </span>
                  <TrendingUp className="w-3.5 h-3.5 text-accent" />
                </div>
                <div className="mt-1.5 text-[24px] font-extrabold ink-primary tabular-nums leading-tight">
                  {formatMoney(result.totalAnnualFfpCost, currencySymbol)}
                  <span className="text-[12px] font-semibold ink-muted ml-1">
                    /năm
                  </span>
                </div>
                <div className="mt-1 text-[11px] ink-muted tabular-nums">
                  ≈ {formatMoney(result.totalAnnualFfpCost / 52, currencySymbol)}/tuần quy đổi FFP
                </div>
              </div>

              {/* Total Contract Commitment */}
              <div className="surface-well rounded-xl p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                    Tổng cam kết cả HĐ ({contractYears} năm)
                  </span>
                  <Wallet className="w-3.5 h-3.5 text-accent" />
                </div>
                <div className="mt-1.5 text-[24px] font-extrabold ink-primary tabular-nums leading-tight">
                  {formatMoney(result.totalContractCommitment, currencySymbol)}
                </div>
                <div className="mt-1 text-[11px] ink-muted tabular-nums">
                  Biến động lương ròng:{" "}
                  <strong
                    className={
                      result.netWeeklyWageDelta > 0
                        ? dark
                          ? "text-amber-300"
                          : "text-amber-700"
                        : dark
                        ? "text-emerald-300"
                        : "text-emerald-700"
                    }
                  >
                    {result.netWeeklyWageDelta >= 0 ? "+" : "-"}
                    {formatMoney(
                      Math.abs(result.netWeeklyWageDelta),
                      currencySymbol
                    )}
                    /w
                  </strong>
                  {wagePeriod !== "weekly" && (
                    <span className="ml-1">
                      ({getWagePeriodLabel(wagePeriod)}:{" "}
                      {formatWageByPeriod(
                        Math.abs(result.netWeeklyWageDelta),
                        currencySymbol,
                        wagePeriod
                      ) ?? "0"}
                      )
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Stacked Color Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-bold ink-secondary">
                  Cơ cấu chi phí FFP hàng năm
                </span>
                <span className="ink-muted tabular-nums">
                  100% = {formatMoney(result.totalAnnualFfpCost, currencySymbol)}
                </span>
              </div>
              <div className="surface-well h-3 rounded-full overflow-hidden flex">
                {ffpSegments.map(
                  (seg) =>
                    seg.pct > 0 && (
                      <div
                        key={seg.id}
                        title={`${seg.label}: ${formatMoney(seg.value, currencySymbol)} (${seg.pct.toFixed(1)}%)`}
                        className={`h-full transition-all duration-300 ${seg.barClass}`}
                        style={{ width: `${seg.pct}%` }}
                      />
                    )
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                {ffpSegments.map((seg) => (
                  <div
                    key={seg.id}
                    className="surface-elevated rounded-xl px-2.5 py-2 space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5 text-[10.5px] font-semibold ink-muted">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${seg.dotClass}`}
                      />
                      <span className="truncate">{seg.label}</span>
                    </div>
                    <div className="text-[13px] font-extrabold ink-primary tabular-nums">
                      {formatMoney(seg.value, currencySymbol)}
                    </div>
                    <div className="text-[10.5px] ink-muted tabular-nums">
                      {seg.pct.toFixed(1)}% FFP
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Wage Pyramid Position + Wage Budget Utilization */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Wage Pyramid Card */}
            <div className="surface-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                    Kim tự tháp lương CLB
                  </span>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[17px] font-extrabold ink-primary tabular-nums">
                      Hạng #{result.newClubWageRank} / {result.totalSquadCompared}
                    </span>
                  </div>
                </div>
                <span
                  className={`w-7 h-7 rounded-xl inline-flex items-center justify-center shrink-0 ${
                    result.breaksWageStructure
                      ? dark
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-rose-500/15 text-rose-700"
                      : "bg-accent-soft text-accent"
                  }`}
                >
                  <Crown className="w-4 h-4" />
                </span>
              </div>

              {result.breaksWageStructure && (
                <div
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold flex items-center gap-1.5 ${
                    dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>CẢNH BÁO PHÁ CẤU TRÚC LƯƠNG!</span>
                </div>
              )}

              {/* Mini Ladder */}
              <div className="space-y-1.5">
                {wagePyramidPreview.map((item) => (
                  <div key={item.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span
                        className={`truncate ${
                          item.isProposed
                            ? "font-extrabold text-accent"
                            : "font-medium ink-secondary"
                        }`}
                      >
                        {item.name}
                      </span>
                      <span
                        className={`shrink-0 ${
                          item.isProposed
                            ? "font-extrabold text-accent"
                            : "font-semibold ink-muted"
                        }`}
                      >
                        {formatMoney(item.wage, currencySymbol)}/w
                      </span>
                    </div>
                    <div className="surface-well h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          item.isProposed
                            ? result.breaksWageStructure
                              ? "bg-rose-500"
                              : "bg-accent"
                            : dark
                            ? "bg-white/25"
                            : "bg-slate-400/60"
                        }`}
                        style={{ width: `${item.widthPct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Wage Budget Utilization Card */}
            <div className="surface-card rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                      % Quỹ lương sau khi ký
                    </span>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span
                        className={`text-[22px] font-extrabold tabular-nums leading-none ${
                          result.wageBudgetUtilizationAfterPct === null
                            ? "ink-muted"
                            : result.wageBudgetUtilizationAfterPct > 100
                            ? dark
                              ? "text-rose-300"
                              : "text-rose-600"
                            : result.wageBudgetUtilizationAfterPct >= 90
                            ? dark
                              ? "text-amber-300"
                              : "text-amber-700"
                            : dark
                            ? "text-emerald-300"
                            : "text-emerald-700"
                        }`}
                      >
                        {result.wageBudgetUtilizationAfterPct !== null
                          ? `${result.wageBudgetUtilizationAfterPct.toFixed(1)}%`
                          : "—"}
                      </span>
                      {currentUtilizationPct !== null && (
                        <span className="text-[11px] font-semibold ink-muted tabular-nums">
                          (Hiện tại: {currentUtilizationPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent inline-flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4" />
                  </span>
                </div>

                {result.wageBudgetUtilizationAfterPct !== null &&
                clubWeeklyWageBudget ? (
                  <>
                    <div className="surface-well h-2.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          result.wageBudgetUtilizationAfterPct > 100
                            ? "bg-rose-500"
                            : result.wageBudgetUtilizationAfterPct >= 90
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, result.wageBudgetUtilizationAfterPct)
                          )}%`,
                        }}
                      />
                    </div>

                    <div className="space-y-1.5 pt-1 text-[11.5px] tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="ink-muted">Quỹ lương tuần CLB</span>
                        <span className="font-bold ink-primary">
                          {formatMoney(clubWeeklyWageBudget, currencySymbol)}/w
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="ink-muted">Tổng lương dự kiến sau ký</span>
                        <span className="font-bold ink-primary">
                          {formatMoney(
                            Math.max(
                              0,
                              effectiveCurrentBill + result.netWeeklyWageDelta
                            ),
                            currencySymbol
                          )}
                          /w
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="ink-muted">Dư địa quỹ lương còn lại</span>
                        <span
                          className={`font-extrabold ${
                            clubWeeklyWageBudget -
                              (effectiveCurrentBill + result.netWeeklyWageDelta) <
                            0
                              ? dark
                                ? "text-rose-300"
                                : "text-rose-600"
                              : dark
                              ? "text-emerald-300"
                              : "text-emerald-700"
                          }`}
                        >
                          {formatMoney(
                            clubWeeklyWageBudget -
                              (effectiveCurrentBill + result.netWeeklyWageDelta),
                            currencySymbol
                          )}
                          /w
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-[11.5px] ink-muted">
                    Chưa có dữ liệu quỹ lương CLB từ Bridge — các chỉ số khấu hao FFP và kim tự tháp lương vẫn hoạt động đầy đủ.
                  </p>
                )}
              </div>

              {typeof clubBalance === "number" && Number.isFinite(clubBalance) && (
                <div className="surface-well rounded-xl px-3 py-2 flex items-center justify-between text-[11.5px] tabular-nums">
                  <span className="ink-muted">Số dư ngân hàng CLB</span>
                  <span
                    className={`font-extrabold ${
                      clubBalance < 0
                        ? dark
                          ? "text-rose-300"
                          : "text-rose-600"
                        : "ink-primary"
                    }`}
                  >
                    {formatMoney(clubBalance, currencySymbol)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContractAdvisorPanel;
