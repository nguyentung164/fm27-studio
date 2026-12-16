import React, { useState } from "react";
import { Globe2, Lock, Sparkles, WifiOff } from "lucide-react";
import type { EntityKind, SquadPlayer, ToastMsg } from "../types";
import { BuildANationPanel } from "./BuildANationPanel";
import { LegendForgePanel } from "./LegendForgePanel";

export type SandboxSubTab = "legend_forge" | "build_a_nation";

export interface LegendForgeSandboxViewProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  squad: SquadPlayer[];
  saveGuid: number;
  currentGameDate?: string;
  currencySymbol: string;
  initialTab?: SandboxSubTab;
  onOpenEntity: (refKey: string, name: string, kind?: EntityKind) => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;
  onAfterApply?: () => void;
}

export const LegendForgeSandboxView: React.FC<LegendForgeSandboxViewProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  squad,
  saveGuid,
  currentGameDate,
  currencySymbol,
  initialTab = "legend_forge",
  onOpenEntity,
  onToast,
  onAfterApply,
}) => {
  const [activeTab, setActiveTab] = useState<SandboxSubTab>(initialTab);

  return (
    <div className="space-y-4 pb-6 animate-enter">
      {/* Unified 2-Tab Sandbox Header */}
      <div className="surface-hero rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            {activeTab === "legend_forge" ? (
              <Sparkles className="w-4.5 h-4.5" />
            ) : (
              <Globe2 className="w-4.5 h-4.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[15.5px] font-extrabold ink-primary tracking-tight">
                {activeTab === "legend_forge"
                  ? "Xưởng Đúc Huyền thoại"
                  : "Hộp cát Build-a-Nation"}
              </h1>
              {readOnlyMode && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/18 text-amber-400">
                  <Lock className="w-3 h-3" />
                  Chỉ Đọc
                </span>
              )}
              {!connected && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-rose-500/16 text-rose-400">
                  <WifiOff className="w-3 h-3" />
                  Chưa kết nối
                </span>
              )}
            </div>
            <p className="text-[11.5px] ink-secondary truncate">
              {activeTab === "legend_forge"
                ? "Tái sinh huyền thoại bóng đá với bộ chỉ số chuẩn mẫu & ghi trực tiếp vào game"
                : "Nâng cấp đồng loạt hạ tầng CLB quốc nội & theo dõi mốc phát triển qua từng mùa giải"}
            </p>
          </div>
        </div>

        {/* 2-Tab Segmented Switcher */}
        <div
          role="tablist"
          aria-label="Chế độ Hộp cát & Huyền thoại"
          className="surface-well p-1 rounded-xl inline-flex items-center gap-1 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "legend_forge"}
            onClick={() => setActiveTab("legend_forge")}
            className={`h-8 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              activeTab === "legend_forge"
                ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Xưởng Đúc Huyền thoại
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "build_a_nation"}
            onClick={() => setActiveTab("build_a_nation")}
            className={`h-8 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              activeTab === "build_a_nation"
                ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            Hộp cát Build-a-Nation
          </button>
        </div>
      </div>

      {/* Active Tab Content */}
      {activeTab === "legend_forge" ? (
        <LegendForgePanel
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          squad={squad}
          onOpenEntity={(refKey, name) => onOpenEntity(refKey, name, "person")}
          onToast={onToast}
          onAfterApply={onAfterApply}
        />
      ) : (
        <BuildANationPanel
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          saveGuid={saveGuid}
          currentGameDate={currentGameDate}
          currencySymbol={currencySymbol}
          onOpenEntity={onOpenEntity}
          onToast={onToast}
        />
      )}
    </div>
  );
};

export default LegendForgeSandboxView;
