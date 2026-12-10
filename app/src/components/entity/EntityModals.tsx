import React from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Loader2,
  RefreshCw,
  Repeat,
  Search,
  Tag,
  X,
} from "lucide-react";
import type {
  DbSearchResult,
  EntityResponse,
  FieldItem,
  GlobalSearchResult,
} from "../../types";
import { getDbTableTypeLabel } from "../../utils/fieldMeta";
import {
  dbTableTypeToKind,
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../../utils/gender";
import { MoneyInput } from "../MoneyInput";

export interface EntityModalsProps {
  entity: EntityResponse;
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  isPlayer: boolean;
  isManager: boolean;
  liveCa: number;

  // Transfer / Future Transfer / Advanced Loan / Manager Modal
  showTransferModal: boolean;
  setShowTransferModal: (open: boolean) => void;
  transferMode: "permanent" | "loan";
  setTransferMode: (mode: "permanent" | "loan") => void;
  transferTargetKind: "club" | "national_team";
  setTransferTargetKind: (kind: "club" | "national_team") => void;
  transferClubQuery: string;
  setTransferClubQuery: (q: string) => void;
  transferClubResults: GlobalSearchResult[];
  setTransferClubResults: (results: GlobalSearchResult[]) => void;
  transferSearching: boolean;
  transferSearchError: string | null;
  setTransferSearchError: (err: string | null) => void;
  transferFormError: string | null;
  setTransferFormError: (err: string | null) => void;
  selectedTransferClub: GlobalSearchResult | null;
  setSelectedTransferClub: (club: GlobalSearchResult | null) => void;
  transferFee: string;
  setTransferFee: (v: string) => void;
  transferSquadNumber: string;
  setTransferSquadNumber: (v: string) => void;
  transferDate: string;
  setTransferDate: (v: string) => void;
  showAdvancedClauses: boolean;
  setShowAdvancedClauses: React.Dispatch<React.SetStateAction<boolean>>;
  transferBuyBackPrice: string;
  setTransferBuyBackPrice: (v: string) => void;
  transferSellOnPercent: string;
  setTransferSellOnPercent: (v: string) => void;
  loanEndDate: string;
  setLoanEndDate: (v: string) => void;
  loanMonthlyFee: string;
  setLoanMonthlyFee: (v: string) => void;
  loanWagePercent: string;
  setLoanWagePercent: (v: string) => void;
  loanFeeToBuy: string;
  setLoanFeeToBuy: (v: string) => void;
  loanCanBeRecalled: boolean;
  setLoanCanBeRecalled: React.Dispatch<React.SetStateAction<boolean>>;
  loanCanPlayCupMatches: boolean;
  setLoanCanPlayCupMatches: React.Dispatch<React.SetStateAction<boolean>>;
  loanCanPlayAgainstParentClub: boolean;
  setLoanCanPlayAgainstParentClub: React.Dispatch<React.SetStateAction<boolean>>;
  submittingTransfer: boolean;
  handleTransferSubmit: () => Promise<void>;

  // Swap Players Modal
  showSwapModal: boolean;
  setShowSwapModal: (open: boolean) => void;
  swapQuery: string;
  setSwapQuery: (q: string) => void;
  swapResults: GlobalSearchResult[];
  setSwapResults: (results: GlobalSearchResult[]) => void;
  swapSearching: boolean;
  swapSearchError: string | null;
  selectedSwapPlayer: GlobalSearchResult | null;
  setSelectedSwapPlayer: (p: GlobalSearchResult | null) => void;
  swapFormError: string | null;
  setSwapFormError: (err: string | null) => void;
  submittingSwap: boolean;
  handleSwapSubmit: () => Promise<void>;

  // DB Record Picker Modal
  dbPickerField: FieldItem | null;
  setDbPickerField: (f: FieldItem | null) => void;
  dbPickerQuery: string;
  setDbPickerQuery: (q: string) => void;
  dbPickerResults: DbSearchResult[];
  dbPickerSearching: boolean;
  dbPickerError: string | null;
  dbPickerSubmitError: string | null;
  dbPickerSubmitting: boolean;
  runDbFieldSearch: (tableType: number, query: string) => Promise<void>;
  handleSelectDbRecord: (item: DbSearchResult) => Promise<void>;

  // Nickname Modal
  showNicknameModal: boolean;
  setShowNicknameModal: (open: boolean) => void;
  nicknameInput: string;
  setNicknameInput: (v: string) => void;
  nicknameError: string | null;
  setNicknameError: (err: string | null) => void;
  submittingNickname: boolean;
  handleNicknameSubmit: () => Promise<void>;
}

export const EntityModals: React.FC<EntityModalsProps> = ({
  entity,
  dark,
  connected,
  currencySymbol,
  isPlayer,
  isManager,
  liveCa,
  showTransferModal,
  setShowTransferModal,
  transferMode,
  setTransferMode,
  transferTargetKind,
  setTransferTargetKind,
  transferClubQuery,
  setTransferClubQuery,
  transferClubResults,
  setTransferClubResults,
  transferSearching,
  transferSearchError,
  setTransferSearchError,
  transferFormError,
  setTransferFormError,
  selectedTransferClub,
  setSelectedTransferClub,
  transferFee,
  setTransferFee,
  transferSquadNumber,
  setTransferSquadNumber,
  transferDate,
  setTransferDate,
  showAdvancedClauses,
  setShowAdvancedClauses,
  transferBuyBackPrice,
  setTransferBuyBackPrice,
  transferSellOnPercent,
  setTransferSellOnPercent,
  loanEndDate,
  setLoanEndDate,
  loanMonthlyFee,
  setLoanMonthlyFee,
  loanWagePercent,
  setLoanWagePercent,
  loanFeeToBuy,
  setLoanFeeToBuy,
  loanCanBeRecalled,
  setLoanCanBeRecalled,
  loanCanPlayCupMatches,
  setLoanCanPlayCupMatches,
  loanCanPlayAgainstParentClub,
  setLoanCanPlayAgainstParentClub,
  submittingTransfer,
  handleTransferSubmit,
  showSwapModal,
  setShowSwapModal,
  swapQuery,
  setSwapQuery,
  swapResults,
  setSwapResults,
  swapSearching,
  swapSearchError,
  selectedSwapPlayer,
  setSelectedSwapPlayer,
  swapFormError,
  setSwapFormError,
  submittingSwap,
  handleSwapSubmit,
  dbPickerField,
  setDbPickerField,
  dbPickerQuery,
  setDbPickerQuery,
  dbPickerResults,
  dbPickerSearching,
  dbPickerError,
  dbPickerSubmitError,
  dbPickerSubmitting,
  runDbFieldSearch,
  handleSelectDbRecord,
  showNicknameModal,
  setShowNicknameModal,
  nicknameInput,
  setNicknameInput,
  nicknameError,
  setNicknameError,
  submittingNickname,
  handleNicknameSubmit,
}) => {
  return (
    <>
      {/* =================================================================
          TRANSFER / FUTURE TRANSFER / ADVANCED LOAN / MANAGER MODAL
         ================================================================= */}
      {showTransferModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingTransfer) {
              setShowTransferModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[520px] max-h-[90vh] overflow-y-auto p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Chuyển nhượng trực tiếp FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  {isPlayer
                    ? "Chuyển CLB / Cho mượn"
                    : isManager
                    ? "Chuyển CLB / ĐTQG"
                    : "Chuyển CLB"}
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  {entity.name} · UID #{entity.uid}
                </div>
              </div>
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setShowTransferModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Human Manager Target Kind Toggle: Club vs National Team */}
            {isManager && (
              <div className="surface-well p-1 rounded-[12px] grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (transferTargetKind !== "club") {
                      setTransferTargetKind("club");
                      setSelectedTransferClub(null);
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                      setTransferSearchError(null);
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferTargetKind === "club"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Câu lạc bộ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (transferTargetKind !== "national_team") {
                      setTransferTargetKind("national_team");
                      setSelectedTransferClub(null);
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                      setTransferSearchError(null);
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferTargetKind === "national_team"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Đội tuyển QG
                </button>
              </div>
            )}

            {/* Mode Segmented Toggle (Players only — Staff/Manager transfers are permanent only) */}
            {isPlayer && (
              <div className="surface-well p-1 rounded-[12px] grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (transferMode !== "permanent") {
                      setTransferMode("permanent");
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferMode === "permanent"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Chuyển nhượng ngay / Tương lai
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (transferMode !== "loan") {
                      setTransferMode("loan");
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferMode === "loan"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Cho mượn (Loan)
                </button>
              </div>
            )}

            {/* Target Club / National Team Live Search */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                {isManager && transferTargetKind === "national_team"
                  ? "Tìm đội tuyển quốc gia đích"
                  : "Tìm câu lạc bộ đích"}
              </label>
              <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
                {transferSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                )}
                <input
                  type="text"
                  autoFocus
                  value={transferClubQuery}
                  onChange={(e) => setTransferClubQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                  placeholder={
                    isManager && transferTargetKind === "national_team"
                      ? "Nhập tối thiểu 2 ký tự tên ĐTQG (VD: England, Vietnam, Brazil)..."
                      : "Nhập tối thiểu 2 ký tự tên CLB (VD: Arsenal, Real Madrid)..."
                  }
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                />
                {transferClubQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                    }}
                    className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {selectedTransferClub && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] bg-accent-soft text-accent text-[12px] font-semibold">
                  <span className="truncate">
                    {isManager && transferTargetKind === "national_team"
                      ? "ĐTQG đã chọn:"
                      : "CLB đã chọn:"}{" "}
                    {selectedTransferClub.name}
                    {inferIsWomenEntity(selectedTransferClub)
                      ? ` (${getWomenBadgeLabel(selectedTransferClub.kind)})`
                      : ""}{" "}
                    (#{selectedTransferClub.uid})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTransferClub(null)}
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {transferSearchError && (
                <div
                  className={`text-[11.5px] px-1 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {transferSearchError}
                </div>
              )}

              {transferClubQuery.trim().length >= 2 &&
                !transferSearching &&
                !transferSearchError && (
                  <div className="surface-well rounded-[12px] p-1.5 max-h-[168px] overflow-y-auto space-y-0.5">
                    {transferClubResults.length === 0 ? (
                      <div className="py-4 text-center text-[11.5px] ink-muted">
                        {isManager && transferTargetKind === "national_team"
                          ? `Không tìm thấy đội tuyển QG khớp "${transferClubQuery}"`
                          : `Không tìm thấy câu lạc bộ khớp "${transferClubQuery}"`}
                      </div>
                    ) : (
                      transferClubResults.map((club) => {
                        const isSelected = selectedTransferClub?.refKey === club.refKey;
                        return (
                          <button
                            key={club.refKey}
                            type="button"
                            onClick={() => setSelectedTransferClub(club)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] text-left text-[12px] transition cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft text-accent font-semibold"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{club.name}</span>
                              {inferIsWomenEntity(club) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${getWomenBadgeClass(
                                    dark
                                  )}`}
                                >
                                  {getWomenBadgeLabel(club.kind)}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                              <span>#{club.uid}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-accent" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
            </div>

            {/* PERMANENT OPTIONS (Player & Non-Manager Staff) */}
            {!isManager && (!isPlayer || transferMode === "permanent") && (
              <div className="space-y-3">
                <div className={`grid gap-3 ${isPlayer ? "grid-cols-2" : "grid-cols-1"}`}>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Phí chuyển nhượng ({currencySymbol}) · tùy chọn
                    </label>
                    <MoneyInput
                      value={transferFee}
                      onValueChange={(raw) => setTransferFee(raw)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter" && selectedTransferClub) {
                          e.preventDefault();
                          void handleTransferSubmit();
                        }
                      }}
                      placeholder="0 = Tự do"
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  {isPlayer && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                        Số áo (1–99) · tùy chọn
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={transferSquadNumber}
                        onChange={(e) => {
                          if (/^\d{0,2}$/.test(e.target.value)) {
                            setTransferSquadNumber(e.target.value);
                            setTransferFormError(null);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === "Enter" && selectedTransferClub) {
                            e.preventDefault();
                            void handleTransferSubmit();
                          }
                        }}
                        placeholder="Mặc định"
                        className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                      />
                    </div>
                  )}
                </div>

                {/* Future Transfer Date + Collapsible Advanced Clauses (Players only) */}
                {isPlayer && (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                          Ngày chuyển nhượng tương lai · để trống = chuyển ngay
                        </label>
                        {transferDate && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferDate("");
                              setTransferFormError(null);
                            }}
                            className="text-[11px] font-semibold text-accent cursor-pointer hover:underline"
                          >
                            Xóa ngày
                          </button>
                        )}
                      </div>
                      <input
                        type="date"
                        min="1900-01-01"
                        max="2150-12-31"
                        value={transferDate}
                        onChange={(e) => {
                          setTransferDate(e.target.value);
                          setTransferFormError(null);
                        }}
                        style={{ colorScheme: dark ? "dark" : "light" }}
                        className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none"
                      />
                    </div>

                    <div className="surface-well rounded-[12px] p-3 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedClauses((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-[12px] font-semibold ink-primary cursor-pointer"
                      >
                        <span>Điều khoản nâng cao (Mua lại · % Bán tiếp)</span>
                        <ChevronDown
                          className={`w-4 h-4 ink-muted transition-transform ${
                            showAdvancedClauses ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {showAdvancedClauses && (
                        <div className="grid grid-cols-2 gap-3 pt-1 animate-enter">
                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                              Giá mua lại ({currencySymbol})
                            </label>
                            <MoneyInput
                              value={transferBuyBackPrice}
                              onValueChange={(raw) => {
                                setTransferBuyBackPrice(raw);
                                setTransferFormError(null);
                              }}
                              placeholder="Không đặt"
                              className="surface-card w-full h-8 px-2.5 rounded-[8px] text-[12px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                              % Bán tiếp (0–100)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={transferSellOnPercent}
                              onChange={(e) => {
                                if (/^\d{0,3}$/.test(e.target.value)) {
                                  setTransferSellOnPercent(e.target.value);
                                  setTransferFormError(null);
                                }
                              }}
                              placeholder="0–100%"
                              className="surface-card w-full h-8 px-2.5 rounded-[8px] text-[12px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ADVANCED LOAN OPTIONS (Players only) */}
            {isPlayer && transferMode === "loan" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Hạn cho mượn · tùy chọn
                    </label>
                    <input
                      type="date"
                      min="1900-01-01"
                      max="2150-12-31"
                      value={loanEndDate}
                      onChange={(e) => {
                        setLoanEndDate(e.target.value);
                        setTransferFormError(null);
                      }}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Phí mượn tháng ({currencySymbol})
                    </label>
                    <MoneyInput
                      value={loanMonthlyFee}
                      onValueChange={(raw) => {
                        setLoanMonthlyFee(raw);
                        setTransferFormError(null);
                      }}
                      placeholder="0"
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      % Lương (0–100)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={loanWagePercent}
                      onChange={(e) => {
                        if (/^\d{0,3}$/.test(e.target.value)) {
                          setLoanWagePercent(e.target.value);
                          setTransferFormError(null);
                        }
                      }}
                      placeholder="100"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      Mua đứt ({currencySymbol})
                    </label>
                    <MoneyInput
                      value={loanFeeToBuy}
                      onValueChange={(raw) => {
                        setLoanFeeToBuy(raw);
                        setTransferFormError(null);
                      }}
                      placeholder="Không đặt"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      Số áo (1–99)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={transferSquadNumber}
                      onChange={(e) => {
                        if (/^\d{0,2}$/.test(e.target.value)) {
                          setTransferSquadNumber(e.target.value);
                          setTransferFormError(null);
                        }
                      }}
                      placeholder="Mặc định"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>
                </div>

                {/* 3 Loan Condition Toggles */}
                <div className="surface-well rounded-[12px] p-3 space-y-2">
                  {(
                    [
                      {
                        label: "Có thể gọi về (Can be recalled)",
                        checked: loanCanBeRecalled,
                        toggle: () => setLoanCanBeRecalled((v) => !v),
                      },
                      {
                        label: "Được đá Cúp (Can play cup matches)",
                        checked: loanCanPlayCupMatches,
                        toggle: () => setLoanCanPlayCupMatches((v) => !v),
                      },
                      {
                        label: "Được đá gặp CLB chủ quản",
                        checked: loanCanPlayAgainstParentClub,
                        toggle: () => setLoanCanPlayAgainstParentClub((v) => !v),
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-[12px] font-medium ink-primary">
                        {item.label}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        onClick={item.toggle}
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer shrink-0 ${
                          item.checked
                            ? "bg-accent"
                            : dark
                            ? "bg-white/[0.14]"
                            : "bg-slate-900/[0.16]"
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            item.checked ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {transferFormError && (
              <div
                className={`text-[11.5px] font-medium px-1 ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              >
                {transferFormError}
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setShowTransferModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || !selectedTransferClub || submittingTransfer}
                onClick={() => void handleTransferSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {submittingTransfer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                )}
                {isPlayer && transferMode === "loan"
                  ? "Xác nhận cho mượn"
                  : isPlayer && transferDate.trim()
                  ? "Xác nhận chuyển nhượng tương lai"
                  : isManager && transferTargetKind === "national_team"
                  ? "Xác nhận dẫn dắt ĐTQG"
                  : "Xác nhận chuyển nhượng"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          SWAP PLAYERS MODAL ("Đổi cầu thủ ⇄" — Pure Tonal Elevation)
         ================================================================= */}
      {showSwapModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingSwap) {
              setShowSwapModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[500px] p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Hoán đổi trực tiếp FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  Đổi cầu thủ ⇄
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  Hoán đổi CLB & hợp đồng giữa hai cầu thủ trong save
                </div>
              </div>
              <button
                type="button"
                disabled={submittingSwap}
                onClick={() => setShowSwapModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Player A ⇄ Player B Pairing Preview */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
              <div className="surface-well rounded-[12px] p-3 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-accent">
                  Cầu thủ A
                </div>
                <div className="text-[13px] font-bold ink-primary truncate mt-0.5">
                  {entity.name}
                </div>
                <div className="text-[11px] font-mono-code ink-muted tabular-nums mt-0.5">
                  #{entity.uid} · CA {liveCa}
                </div>
              </div>

              <div className="w-8 h-8 rounded-full bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Repeat className="w-4 h-4" />
              </div>

              <div className="surface-well rounded-[12px] p-3 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Cầu thủ B
                  </span>
                  {selectedSwapPlayer && (
                    <button
                      type="button"
                      onClick={() => setSelectedSwapPlayer(null)}
                      className="w-4 h-4 rounded-full flex items-center justify-center ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {selectedSwapPlayer ? (
                  <>
                    <div className="text-[13px] font-bold text-accent truncate mt-0.5">
                      {selectedSwapPlayer.name}
                    </div>
                    <div className="text-[11px] font-mono-code ink-muted tabular-nums mt-0.5">
                      UID #{selectedSwapPlayer.uid}
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] ink-muted italic mt-1">
                    Chưa chọn cầu thủ
                  </div>
                )}
              </div>
            </div>

            {/* Search Player B */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Tìm cầu thủ cần đổi
              </label>
              <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
                {swapSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                )}
                <input
                  type="text"
                  autoFocus
                  value={swapQuery}
                  onChange={(e) => setSwapQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                  placeholder="Nhập tối thiểu 2 ký tự tên cầu thủ (VD: Haaland, Mbappe)..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                />
                {swapQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSwapQuery("");
                      setSwapResults([]);
                    }}
                    className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {swapSearchError && (
                <div
                  className={`text-[11.5px] px-1 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {swapSearchError}
                </div>
              )}

              {swapQuery.trim().length >= 2 &&
                !swapSearching &&
                !swapSearchError && (
                  <div className="surface-well rounded-[12px] p-1.5 max-h-[190px] overflow-y-auto space-y-0.5">
                    {swapResults.length === 0 ? (
                      <div className="py-4 text-center text-[11.5px] ink-muted">
                        Không tìm thấy cầu thủ khớp &ldquo;{swapQuery}&rdquo;
                      </div>
                    ) : (
                      swapResults.map((p) => {
                        const isSelected = selectedSwapPlayer?.refKey === p.refKey;
                        return (
                          <button
                            key={p.refKey}
                            type="button"
                            onClick={() => {
                              setSelectedSwapPlayer(p);
                              setSwapFormError(null);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] text-left text-[12px] transition cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft text-accent font-semibold"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{p.name}</span>
                              {inferIsWomenEntity(p) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${getWomenBadgeClass(
                                    dark
                                  )}`}
                                >
                                  {getWomenBadgeLabel(p.kind)}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                              <span>#{p.uid}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-accent" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
            </div>

            {swapFormError && (
              <div
                className={`text-[11.5px] font-medium px-1 ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              >
                {swapFormError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingSwap}
                onClick={() => setShowSwapModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || !selectedSwapPlayer || submittingSwap}
                onClick={() => void handleSwapSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {submittingSwap ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
                Xác nhận đổi cầu thủ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          DATABASE RECORD PICKER MODAL (dbrecord Fields — Pure Tonal Elevation)
         ================================================================= */}
      {dbPickerField && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !dbPickerSubmitting) {
              setDbPickerField(null);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[490px] max-h-[85vh] flex flex-col p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                    Database Record Picker
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold">
                    {getDbTableTypeLabel(dbPickerField.dbTableType ?? 3)}
                  </span>
                </div>
                <h2 className="text-[16px] font-bold ink-primary truncate mt-1">
                  Đổi &ldquo;{dbPickerField.name}&rdquo;
                </h2>
                <div className="text-[11.5px] ink-muted truncate mt-0.5">
                  Hiện tại: {dbPickerField.displayValue || "Chưa chọn"}
                </div>
              </div>
              <button
                type="button"
                disabled={dbPickerSubmitting}
                onClick={() => setDbPickerField(null)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
              {dbPickerSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
              ) : (
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              )}
              <input
                type="text"
                autoFocus
                value={dbPickerQuery}
                onChange={(e) => setDbPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void runDbFieldSearch(
                      dbPickerField.dbTableType ?? 3,
                      dbPickerQuery
                    );
                  }
                }}
                placeholder={`Tìm ${getDbTableTypeLabel(
                  dbPickerField.dbTableType ?? 3
                ).toLowerCase()} trong FM27...`}
                className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
              />
              {dbPickerQuery && (
                <button
                  type="button"
                  onClick={() => setDbPickerQuery("")}
                  className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {dbPickerSubmitError && (
              <div
                className={`rounded-[10px] px-3 py-2 text-[12px] font-medium ${
                  dark
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-rose-500/12 text-rose-700"
                }`}
              >
                {dbPickerSubmitError}
              </div>
            )}

            <div className="surface-well rounded-[12px] p-1.5 flex-1 min-h-[200px] max-h-[320px] overflow-y-auto space-y-0.5">
              {dbPickerSearching ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[12px] ink-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-accent" />
                  <span>Đang tìm trong cơ sở dữ liệu FM27...</span>
                </div>
              ) : dbPickerError ? (
                <div className="py-8 px-4 text-center space-y-2.5">
                  <div
                    className={`text-[12px] font-medium ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {dbPickerError}
                  </div>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() =>
                      void runDbFieldSearch(
                        dbPickerField.dbTableType ?? 3,
                        dbPickerQuery
                      )
                    }
                    className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-[8px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Thử lại</span>
                  </button>
                </div>
              ) : dbPickerResults.length === 0 ? (
                <div className="py-10 px-4 text-center text-[12px] ink-muted">
                  {dbPickerQuery.trim()
                    ? `Không có bản ghi nào khớp "${dbPickerQuery}"`
                    : "Nhập từ khóa để tìm kiếm bản ghi trong cơ sở dữ liệu FM27."}
                </div>
              ) : (
                dbPickerResults.map((item) => {
                  const itemKind = dbTableTypeToKind(
                    item.tableType ?? dbPickerField?.dbTableType
                  );
                  return (
                    <button
                      key={`${item.refKey}_${item.dbIndex ?? item.uid}`}
                      type="button"
                      disabled={dbPickerSubmitting}
                      onClick={() => void handleSelectDbRecord(item)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] text-left text-[12.5px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium">{item.name}</span>
                        {inferIsWomenEntity({
                          name: item.name,
                          kind: itemKind,
                          isFemale: item.isFemale,
                        }) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            {getWomenBadgeLabel(itemKind)}
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                        {item.uid > 0 ? (
                          <span>#{item.uid}</span>
                        ) : item.dbIndex !== undefined ? (
                          <span>idx {item.dbIndex}</span>
                        ) : null}
                        {dbPickerSubmitting ? (
                          <Loader2 className="w-3 h-3 animate-spin text-accent" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-accent opacity-75" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={dbPickerSubmitting}
                onClick={() => setDbPickerField(null)}
                className="btn-tonal h-8 px-4 rounded-[9px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          NICKNAME MODAL (EventFmxChangeNickname — Pure Tonal Elevation)
         ================================================================= */}
      {showNicknameModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingNickname) {
              setShowNicknameModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[410px] p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Native Event FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  Đổi biệt danh
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  {entity.name} · UID #{entity.uid}
                </div>
              </div>
              <button
                type="button"
                disabled={submittingNickname}
                onClick={() => setShowNicknameModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Biệt danh mới
              </label>
              <input
                type="text"
                autoFocus
                value={nicknameInput}
                onChange={(e) => {
                  setNicknameInput(e.target.value);
                  if (nicknameError) setNicknameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleNicknameSubmit();
                  }
                }}
                placeholder="Nhập biệt danh mới (để trống để gỡ biệt danh)..."
                className="surface-well w-full h-9 px-3.5 rounded-[10px] text-[12.5px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
              />
              {nicknameError && (
                <div
                  className={`text-[11.5px] font-medium px-1 pt-0.5 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {nicknameError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingNickname}
                onClick={() => setShowNicknameModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || submittingNickname}
                onClick={() => void handleNicknameSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submittingNickname ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Tag className="w-3.5 h-3.5" />
                )}
                Áp dụng biệt danh
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
