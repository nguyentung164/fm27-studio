import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Check,
  Cpu,
  Flag,
  Landmark,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  User,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  DbSearchResult,
  ExtendedRamBatchItem,
  ExtendedRamEntityKind,
  RamTablesStatusResponse,
  ToastMsg,
} from "../types";
import { formatMoney } from "../utils/text";
import { MoneyInput } from "./MoneyInput";
import {
  NationDualFootballPanel,
  type NationDualData,
} from "./NationDualFootballPanel";
import {
  StadiumStandsVisualizer,
  type StadiumMetrics,
  type StadiumStandData,
  type StadiumStandId,
} from "./StadiumStandsVisualizer";
import {
  buildNationDualDataFromRam,
  buildRamItemsFromNationDualChanges,
  NATION_DEVELOPMENT_OPTIONS,
  NATION_GAIN_TYPE_OPTIONS,
  NATION_IMPORTANCE_OPTIONS,
  NATION_RAM_READ_FIELDS,
} from "../utils/ramEntityMappers";

export interface RamTurboStudioPanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  activeClubUid?: number;
  activeClubName?: string;
  currencySymbol?: string;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
}

interface FieldMeta {
  key: string;
  label: string;
  min: number;
  max: number;
  kind?: "number" | "money" | "bool" | "select";
  allowNegative?: boolean;
  isWage?: boolean;
  options?: Array<{ value: number; label: string }>;
  hint?: string;
}

const ENTITY_TABLE_TYPE: Record<ExtendedRamEntityKind, number> = {
  club: 3,
  nation: 10,
  stadium: 21,
  competition: 25,
  person_ext: 1,
};

const ENTITY_FIELDS: Record<ExtendedRamEntityKind, FieldMeta[]> = {
  club: [
    {
      key: "balance",
      label: "Số dư ngân hàng",
      min: -2000000000,
      max: 2000000000,
      kind: "money",
      allowNegative: true,
    },
    {
      key: "transfer_budget",
      label: "Quỹ chuyển nhượng",
      min: 0,
      max: 2000000000,
      kind: "money",
    },
    {
      key: "wage_budget",
      label: "Quỹ lương (tuần)",
      min: 0,
      max: 500000000,
      kind: "money",
      isWage: true,
    },
    {
      key: "sugar_daddy",
      label: "Ông bầu (Sugar Daddy)",
      min: 0,
      max: 3,
      kind: "select",
      options: [
        { value: 0, label: "0 — Không có" },
        { value: 1, label: "1 — Background (Âm thầm)" },
        { value: 2, label: "2 — Underwriter (Bù lỗ)" },
        { value: 3, label: "3 — Foreground (Vung tiền)" },
      ],
    },
    { key: "training_facilities", label: "Cơ sở tập luyện (1–20)", min: 1, max: 20 },
    { key: "youth_facilities", label: "Cơ sở đào tạo trẻ (1–20)", min: 1, max: 20 },
    { key: "junior_coaching", label: "Huấn luyện trẻ (1–20)", min: 1, max: 20 },
    { key: "youth_recruitment", label: "Tuyển mộ trẻ (1–20)", min: 1, max: 20 },
    { key: "youth_importance", label: "Tầm quan trọng đào tạo trẻ (1–20)", min: 1, max: 20 },
    { key: "corporate_facilities", label: "Cơ sở thương mại (1–20)", min: 1, max: 20 },
    { key: "club_morale", label: "Tinh thần CLB (1–20)", min: 1, max: 20 },
    { key: "reputation", label: "Danh tiếng CLB (0–10000)", min: 0, max: 10000 },
    { key: "world_reputation", label: "Danh tiếng Thế giới (0–10000)", min: 0, max: 10000 },
    { key: "season_ticket_holders", label: "Số vé mùa (STH)", min: 0, max: 250000 },
    { key: "social_media_followers", label: "Người theo dõi MXH", min: 0, max: 2000000000 },
    { key: "avg_attendance", label: "Khán giả TB", min: 0, max: 250000 },
    { key: "min_attendance", label: "Khán giả tối thiểu", min: 0, max: 250000 },
    { key: "max_attendance", label: "Khán giả tối đa", min: 0, max: 250000 },
    { key: "avg_ticket_price", label: "Giá vé trung bình", min: 0, max: 5000, kind: "money" },
    { key: "avg_season_ticket_price", label: "Giá vé mùa TB", min: 0, max: 50000, kind: "money" },
    {
      key: "transfer_embargo_type",
      label: "Cấm chuyển nhượng (Embargo)",
      min: 0,
      max: 10,
      kind: "select",
      options: [
        { value: 0, label: "0 — Không bị cấm (Gỡ cấm)" },
        { value: 1, label: "1 — Cấm chuyển nhượng (Active)" },
        { value: 2, label: "2 — Đang tiếp quản CLB" },
      ],
    },
    { key: "in_administration", label: "Đang phá sản / Kiểm soát tài chính", min: 0, max: 1, kind: "bool" },
  ],
  nation: [
    { key: "youth_rating", label: "Youth Rating — Lò trẻ (1–200)", min: 1, max: 200 },
    { key: "reputation", label: "Danh tiếng ĐTQG (0–10000)", min: 0, max: 10000 },
    {
      key: "game_importance",
      label: "Tầm quan trọng bóng đá",
      min: 1,
      max: 4,
      kind: "select",
      options: [
        { value: 1, label: "1 — Rất quan trọng (Very Important)" },
        { value: 2, label: "2 — Quan trọng (Important)" },
        { value: 3, label: "3 — Ít quan trọng (Unimportant)" },
        { value: 4, label: "4 — Không đáng kể (Completely Unimportant)" },
      ],
    },
    {
      key: "state_of_development",
      label: "Mức độ phát triển",
      min: 1,
      max: 3,
      kind: "select",
      options: [
        { value: 1, label: "1 — Phát triển (Developed)" },
        { value: 2, label: "2 — Đang phát triển (Developing)" },
        { value: 3, label: "3 — Kém phát triển (Underdeveloped)" },
      ],
    },
    { key: "fa_financial_power", label: "Tiềm lực LĐBĐ (1–20)", min: 1, max: 20 },
    { key: "fifa_full_member", label: "Thành viên FIFA chính thức", min: 0, max: 1, kind: "bool" },
  ],
  stadium: [
    { key: "capacity", label: "Tổng sức chứa", min: 0, max: 250000 },
    { key: "seating_capacity", label: "Sức chứa ghế ngồi", min: 0, max: 250000 },
    { key: "used_capacity", label: "Sức chứa đang dùng", min: 0, max: 250000 },
    { key: "expansion_capacity", label: "Sức chứa mở rộng tối đa", min: 0, max: 250000 },
    { key: "covered", label: "Có mái che (Covered)", min: 0, max: 1, kind: "bool" },
    { key: "undersoil_heating", label: "Sưởi mặt sân (Undersoil Heating)", min: 0, max: 1, kind: "bool" },
    { key: "pitch_condition", label: "Tình trạng mặt sân (0–200)", min: 0, max: 200 },
    { key: "decay", label: "Độ xuống cấp (0–20)", min: 0, max: 20 },
  ],
  competition: [
    { key: "reputation", label: "Danh tiếng giải đấu (0–200)", min: 0, max: 200 },
    { key: "crowd_tendencies", label: "Xu hướng khán giả (0–1000)", min: 0, max: 1000 },
    { key: "overridden_sub_rules", label: "Luật thay người (-1..12)", min: -1, max: 12 },
    { key: "uses_extra_officials", label: "Dùng trọng tài phụ", min: 0, max: 1, kind: "bool" },
    { key: "uses_seated_only_stadiums", label: "Bắt buộc sân toàn ghế", min: 0, max: 1, kind: "bool" },
  ],
  person_ext: [
    { key: "dob_year", label: "Năm sinh (1920–2100)", min: 1920, max: 2100, hint: "Tăng năm sinh = trẻ hơn" },
    { key: "dob_day_of_year", label: "Ngày trong năm (0–365)", min: 0, max: 365 },
    { key: "intl_caps", label: "Số trận ĐTQG (Caps)", min: 0, max: 500 },
    { key: "intl_goals", label: "Bàn thắng ĐTQG (Goals)", min: 0, max: 500 },
    { key: "u21_caps", label: "Số trận U21", min: 0, max: 255 },
    { key: "u21_goals", label: "Bàn thắng U21", min: 0, max: 255 },
  ],
};

export const RamTurboStudioPanel: React.FC<RamTurboStudioPanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  activeClubUid,
  activeClubName,
  currencySymbol = "£",
  onToast,
}) => {
  const [tablesStatus, setTablesStatus] = useState<RamTablesStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [activeTab, setActiveTab] = useState<ExtendedRamEntityKind>("club");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DbSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [nationsCache, setNationsCache] = useState<DbSearchResult[] | null>(null);

  const [uidInput, setUidInput] = useState<string>(
    activeClubUid && activeClubUid > 0 ? String(activeClubUid) : ""
  );
  const [selectedDbIndex, setSelectedDbIndex] = useState<number | undefined>(undefined);
  const [entityLabel, setEntityLabel] = useState<string>(activeClubName || "");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [origValues, setOrigValues] = useState<Record<string, string>>({});
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [stadiumStands, setStadiumStands] = useState<StadiumStandData[]>([]);
  const [stadiumHasStandsData, setStadiumHasStandsData] = useState(false);
  const [stadiumMetrics, setStadiumMetrics] = useState<StadiumMetrics | null>(null);
  const [origStadiumMetrics, setOrigStadiumMetrics] = useState<StadiumMetrics | null>(null);
  const [dirtyStandIds, setDirtyStandIds] = useState<Set<StadiumStandId>>(new Set());
  const tabSeqRef = useRef(0);

  const fetchTablesStatus = useCallback(async () => {
    if (!connected) return;
    setLoadingStatus(true);
    try {
      const res = await bridgeApi.getRamTablesStatus();
      setTablesStatus(res);
    } catch {
      // ignore offline
    } finally {
      setLoadingStatus(false);
    }
  }, [connected]);

  useEffect(() => {
    if (connected) {
      void fetchTablesStatus();
    }
  }, [connected, fetchTablesStatus]);

  useEffect(() => {
    if (activeTab === "club" && activeClubUid && activeClubUid > 0 && !uidInput) {
      setUidInput(String(activeClubUid));
      if (activeClubName) setEntityLabel(activeClubName);
    }
  }, [activeTab, activeClubUid, activeClubName, uidInput]);

  const handleReadEntity = useCallback(
    async (kind: ExtendedRamEntityKind, uidNum: number, label?: string, dbIdx?: number) => {
      if (!connected || !Number.isFinite(uidNum) || uidNum <= 0) return;
      const reqSeq = tabSeqRef.current;
      setBusy(true);
      try {
        if (kind === "stadium") {
          try {
            const detail = await bridgeApi.ramStadiumDetail(uidNum, dbIdx);
            if (tabSeqRef.current !== reqSeq) return;
            if (detail.ok && detail.metrics) {
              const m = detail.metrics;
              const dmToM = (v: number) => (v > 0 ? Math.round((v / 10) * 10) / 10 : undefined);
              const nextMetrics: StadiumMetrics = {
                capacity: m.capacity,
                seatingCapacity: m.seatingCapacity,
                usedCapacity: m.usedCapacity,
                expansionCapacity: m.expansionCapacity,
                covered: m.covered,
                undersoilHeating: m.undersoilHeating,
                pitchLength: dmToM(m.pitchLengthDm),
                pitchWidth: dmToM(m.pitchWidthDm),
                intlLength: dmToM(m.intlLengthDm),
                intlWidth: dmToM(m.intlWidthDm),
                minLength: dmToM(m.minLengthDm),
                decay: m.decay,
              };
              setStadiumMetrics(nextMetrics);
              setOrigStadiumMetrics(nextMetrics);
              setStadiumHasStandsData(detail.hasStandsData);
              setStadiumStands(
                detail.stands.map((s) => ({
                  id: s.id,
                  label: s.label,
                  capacity: s.capacity,
                  hasRoof: s.hasRoof,
                  isSeated: s.isSeated,
                  hasTunnel: s.hasTunnel,
                  editable: s.editable,
                }))
              );
              setDirtyStandIds(new Set());
              const nextVals: Record<string, string> = {
                capacity: String(m.capacity),
                seating_capacity: String(m.seatingCapacity),
                used_capacity: String(m.usedCapacity),
                expansion_capacity: String(m.expansionCapacity),
                covered: m.covered ? "1" : "0",
                undersoil_heating: m.undersoilHeating ? "1" : "0",
                pitch_condition: String(m.pitchCondition),
                decay: String(m.decay),
              };
              setFieldValues(nextVals);
              setOrigValues(nextVals);
              if (label || detail.name) setEntityLabel(label || detail.name);
              onToast(
                `⚡ Đọc RAM Sân vận động thành công`,
                `${label || detail.name || `UID #${uidNum}`} · ${
                  detail.hasStandsData ? "8 khán đài R/S/T sẵn sàng" : "Chỉ số sân + kích thước"
                }`,
                "success"
              );
              return;
            }
          } catch {
            // Gracefully fall back to generic ramEntityBatch (e.g. older Bridge DLL without /api/ram/stadium/detail)
            if (tabSeqRef.current !== reqSeq) return;
          }
          setStadiumMetrics(null);
          setOrigStadiumMetrics(null);
          setStadiumStands([]);
          setStadiumHasStandsData(false);
        }

        const fieldKeys =
          kind === "nation"
            ? NATION_RAM_READ_FIELDS
            : ENTITY_FIELDS[kind].map((f) => f.key);
        const items: ExtendedRamBatchItem[] = fieldKeys.map((fieldKey) => ({
          uid: uidNum,
          ...(dbIdx !== undefined && dbIdx >= 0 ? { dbIndex: dbIdx } : {}),
          field: fieldKey,
          mode: "read",
        }));
        const res =
          kind === "person_ext"
            ? await bridgeApi.ramPersonExtended({ items })
            : await bridgeApi.ramEntityBatch({
                entityKind: kind,
                items,
              });
        if (tabSeqRef.current !== reqSeq) return;
        setLastElapsedMs(res.elapsedMs);
        if (res.ok && res.results.length > 0) {
          const nextVals: Record<string, string> = {};
          for (const r of res.results) {
            if (r.ok) nextVals[r.field] = r.value;
          }
          setFieldValues(nextVals);
          setOrigValues(nextVals);
          if (label) setEntityLabel(label);
          onToast(
            `⚡ Đọc RAM thành công (${res.elapsedMs}ms)`,
            `${label || `UID #${uidNum}`} · ${res.readCount ?? Object.keys(nextVals).length} trường C++`,
            "success"
          );
        } else {
          onToast(
            "Không thể đọc RAM thực thể này",
            res.error || res.results[0]?.error || "Kiểm tra lại UID hoặc kết nối save.",
            "error"
          );
        }
      } catch (e) {
        if (tabSeqRef.current !== reqSeq) return;
        onToast("Lỗi đọc RAM Turbo", e instanceof Error ? e.message : String(e), "error");
      } finally {
        if (tabSeqRef.current === reqSeq) setBusy(false);
      }
    },
    [connected, onToast]
  );

  const foldVi = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase();

  const handleSearchEntities = async () => {
    if (!connected || searching) return;
    const q = searchQuery.trim();
    if (!q && activeTab !== "stadium" && activeTab !== "competition" && activeTab !== "nation") {
      return;
    }
    const reqSeq = tabSeqRef.current;
    setSearching(true);
    try {
      // 1. Nation tab: instant local filter over /api/nations (works in Vietnamese & English!)
      if (activeTab === "nation") {
        let pool = nationsCache;
        if (!pool) {
          const nRes = await bridgeApi.getNations();
          if (tabSeqRef.current !== reqSeq) return;
          if (nRes.ok && Array.isArray(nRes.nations) && nRes.nations.length > 0) {
            pool = nRes.nations.map((n) => ({
              refKey: n.refKey,
              uid: n.uid,
              dbIndex: n.dbIndex,
              name: n.name,
              tableType: 10,
            }));
            setNationsCache(pool);
          }
        }
        if (pool && pool.length > 0) {
          const qFold = foldVi(q);
          const filtered = qFold
            ? pool.filter(
                (n) =>
                  foldVi(n.name).includes(qFold) ||
                  (n.uid !== undefined && String(n.uid).includes(q))
              )
            : pool;
          const top = filtered.slice(0, 20);
          setSearchResults(top);
          if (top.length === 0) {
            onToast("Không tìm thấy quốc gia", `Từ khóa "${q}" không khớp bản ghi nào.`, "info");
          }
          return;
        }
      }

      // 2. Stadium & Competition tabs: instant ~2-5ms C++ RAM full-table search across all 28k+ stadiums / 8k+ comps!
      if (activeTab === "stadium" || activeTab === "competition") {
        try {
          const ramRes = await bridgeApi.ramSearchEntities(activeTab, q, 20);
          if (tabSeqRef.current !== reqSeq) return;
          if (ramRes.ok && Array.isArray(ramRes.results)) {
            setSearchResults(ramRes.results);
            if (ramRes.results.length === 0) {
              onToast("Không tìm thấy kết quả", `Từ khóa "${q}" không khớp bản ghi nào.`, "info");
            }
            return;
          }
        } catch {
          // fall through to standard db-search
        }
      }

      const tableType = ENTITY_TABLE_TYPE[activeTab];
      const res = await bridgeApi.searchDbRecords(tableType, q, 12);
      if (tabSeqRef.current !== reqSeq) return;
      setSearchResults(res.results ?? []);
      if (!res.results || res.results.length === 0) {
        onToast("Không tìm thấy kết quả", `Từ khóa "${q}" không khớp bản ghi nào.`, "info");
      }
    } catch (e) {
      if (tabSeqRef.current !== reqSeq) return;
      onToast("Lỗi tìm kiếm CSDL", e instanceof Error ? e.message : String(e), "error");
    } finally {
      if (tabSeqRef.current === reqSeq) setSearching(false);
    }
  };

  const handleWriteChangedFields = async () => {
    if (!connected || readOnlyMode || busy) return;
    const uidNum = Number(uidInput.trim());
    if (!Number.isFinite(uidNum) || uidNum <= 0) {
      onToast("Thiếu UID", "Vui lòng chọn thực thể hoặc nhập UID hợp lệ.", "error");
      return;
    }

    const specs = ENTITY_FIELDS[activeTab];
    const items: ExtendedRamBatchItem[] = [];
    for (const sp of specs) {
      const cur = fieldValues[sp.key];
      if (cur === undefined || cur === "" || cur === "-") continue;
      if (!Number.isFinite(Number(cur))) continue;
      if (origValues[sp.key] !== undefined && origValues[sp.key] === cur) continue;
      items.push({
        uid: uidNum,
        ...(selectedDbIndex !== undefined && selectedDbIndex >= 0 ? { dbIndex: selectedDbIndex } : {}),
        field: sp.key,
        mode: "set",
        value: cur,
      });
    }

    if (items.length === 0) {
      onToast("Không có thay đổi", "Hãy sửa ít nhất một trường trước khi ghi RAM.", "info");
      return;
    }

    await executeRamItems(activeTab, uidNum, items, "Ghi RAM tùy chỉnh");
  };

  const executeRamItems = async (
    kind: ExtendedRamEntityKind,
    uidNum: number,
    items: ExtendedRamBatchItem[],
    presetTitle: string
  ) => {
    if (!connected || readOnlyMode || busy) return;
    if (!Number.isFinite(uidNum) || uidNum <= 0) {
      onToast("Thiếu UID", "Vui lòng chọn thực thể hoặc nhập UID hợp lệ.", "error");
      return;
    }
    setBusy(true);
    try {
      const res =
        kind === "person_ext"
          ? await bridgeApi.ramPersonExtended({ items })
          : await bridgeApi.ramEntityBatch({ entityKind: kind, items });
      setLastElapsedMs(res.elapsedMs);
      if (res.ok) {
        const updated = { ...fieldValues };
        const updatedOrig = { ...origValues };
        for (const r of res.results) {
          if (r.ok && r.value !== "") {
            updated[r.field] = r.value;
            updatedOrig[r.field] = r.value;
          }
        }
        setFieldValues(updated);
        setOrigValues(updatedOrig);
        const fbCount = res.fallbackNeeded ?? 0;
        onToast(
          `⚡ ${presetTitle} (${res.elapsedMs ?? 0}ms RAM)`,
          `Đã ghi ${res.applied ?? 0} trường · Bỏ qua ${res.skipped ?? 0} · Fallback ${fbCount}`,
          fbCount > 0 && (res.applied ?? 0) === 0 ? "info" : "success"
        );
      } else {
        onToast(
          `Không thể ghi RAM: ${presetTitle}`,
          res.error || res.results[0]?.error || "Bridge từ chối ghi.",
          "error"
        );
      }
    } catch (e) {
      onToast("Lỗi ghi RAM Turbo", e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const switchTab = (next: ExtendedRamEntityKind) => {
    tabSeqRef.current += 1;
    setActiveTab(next);
    setSearchQuery("");
    setSearchResults([]);
    setSearching(false);
    setBusy(false);
    setFieldValues({});
    setOrigValues({});
    setStadiumStands([]);
    setStadiumMetrics(null);
    setOrigStadiumMetrics(null);
    setStadiumHasStandsData(false);
    setDirtyStandIds(new Set());
    setLastElapsedMs(null);
    setSelectedDbIndex(undefined);
    if (next === "club" && activeClubUid && activeClubUid > 0) {
      setUidInput(String(activeClubUid));
      setEntityLabel(activeClubName || "");
    } else {
      setUidInput("");
      setEntityLabel("");
    }
  };

  const uidNum = Number(uidInput.trim());
  const hasValidUid = Number.isFinite(uidNum) && uidNum > 0;
  const writeDisabled = !connected || readOnlyMode || busy || !hasValidUid;

  const memoNationDual = useMemo(
    () =>
      activeTab === "nation" && hasValidUid && Object.keys(fieldValues).length > 0
        ? buildNationDualDataFromRam(uidNum, entityLabel, fieldValues)
        : null,
    [activeTab, hasValidUid, uidNum, entityLabel, fieldValues]
  );

  const tabs: Array<{
    id: ExtendedRamEntityKind;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: "club", label: "CLB & Tài chính", icon: Building2, count: tablesStatus?.tables.club?.count },
    { id: "nation", label: "Quốc gia", icon: Flag, count: tablesStatus?.tables.nation?.count },
    { id: "stadium", label: "Sân vận động", icon: Landmark, count: tablesStatus?.tables.stadium?.count },
    { id: "competition", label: "Giải đấu", icon: Trophy, count: tablesStatus?.tables.competition?.count },
    { id: "person_ext", label: "Cầu thủ (DOB/ĐTQG)", icon: User, count: tablesStatus?.tables.person?.count },
  ];

  return (
    <section className="space-y-2.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-accent shrink-0" />
          <h3 className="text-[11px] font-bold uppercase tracking-wider ink-muted">
            C++ RAM Turbo Studio — Đa bảng (~1ms)
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tablesStatus?.ready && (
            <span className="text-[10.5px] font-semibold text-emerald-400 tabular-nums">
              PE+RTTI sẵn sàng ({tablesStatus.resolutionMs ?? 0}ms) ·{" "}
              {(tablesStatus.writes ?? 0).toLocaleString()} lượt ghi RAM
            </span>
          )}
          <button
            type="button"
            disabled={!connected || loadingStatus}
            onClick={() => void fetchTablesStatus()}
            className="btn-tonal h-6.5 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
          >
            <RefreshCw className={`w-3 h-3 ${loadingStatus ? "animate-spin" : ""}`} />
            <span>Đồng bộ bảng RAM</span>
          </button>
        </div>
      </div>

      <div className="surface-card rounded-2xl p-3.5 space-y-3">
        {/* 5-Table Switcher Tabs */}
        <div className="surface-well p-1 rounded-xl flex flex-wrap items-center gap-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                  active ? "bg-accent-soft text-accent" : "ink-muted hover:ink-primary"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {typeof t.count === "number" && t.count > 0 && (
                  <span className="text-[10px] opacity-75 tabular-nums">
                    ({t.count.toLocaleString()})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Entity Picker: Live DB Search + Direct UID + Read RAM */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
          <div className="lg:col-span-6 surface-well rounded-xl p-2 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 ink-muted ml-1 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              disabled={!connected || searching}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSearchEntities();
              }}
              placeholder={
                activeTab === "club"
                  ? "Tìm CLB theo tên (vd: Man Utd, Arsenal, Real)..."
                  : activeTab === "nation"
                  ? "Tìm Quốc gia (vd: Vietnam, Brazil, England)..."
                  : activeTab === "stadium"
                  ? "Tìm Sân vận động (vd: Old Trafford, Wembley)..."
                  : activeTab === "competition"
                  ? "Tìm Giải đấu (vd: Premier League, Champions League)..."
                  : "Tìm Cầu thủ / HLV (vd: Bruno, Mbappe)..."
              }
              className="flex-1 min-w-0 bg-transparent text-[11.5px] ink-primary placeholder:opacity-55 outline-none"
            />
            <button
              type="button"
              disabled={
                !connected ||
                searching ||
                (!searchQuery.trim() &&
                  activeTab !== "stadium" &&
                  activeTab !== "competition" &&
                  activeTab !== "nation")
              }
              onClick={() => void handleSearchEntities()}
              className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 shrink-0"
            >
              {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              <span>
                {!searchQuery.trim() &&
                (activeTab === "stadium" || activeTab === "competition" || activeTab === "nation")
                  ? "Top 20"
                  : "Tìm"}
              </span>
            </button>
          </div>

          <div className="lg:col-span-6 surface-well rounded-xl p-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-bold ink-muted pl-1">UID:</span>
            <input
              type="number"
              value={uidInput}
              disabled={!connected}
              onChange={(e) => {
                setUidInput(e.target.value);
                setSelectedDbIndex(undefined);
              }}
              placeholder="Nhập Unique ID..."
              className="w-32 h-7 surface-card rounded-lg px-2 text-[11.5px] font-bold ink-primary tabular-nums outline-none"
            />
            {activeTab === "club" && activeClubUid && activeClubUid > 0 && (
              <button
                type="button"
                disabled={!connected || busy}
                onClick={() => {
                  setUidInput(String(activeClubUid));
                  setSelectedDbIndex(undefined);
                  setEntityLabel(activeClubName || `CLB #${activeClubUid}`);
                  void handleReadEntity("club", activeClubUid, activeClubName);
                }}
                className="btn-tonal h-7 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
              >
                CLB của tôi
              </button>
            )}
            <button
              type="button"
              disabled={!connected || busy || !hasValidUid}
              onClick={() =>
                void handleReadEntity(
                  activeTab,
                  uidNum,
                  entityLabel || undefined,
                  selectedDbIndex
                )
              }
              className="bg-accent-soft text-accent h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ml-auto cursor-pointer disabled:opacity-45"
            >
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
              <span>Đọc RAM ~1ms</span>
            </button>
          </div>
        </div>

        {/* Search Dropdown Results */}
        {searchResults.length > 0 && (
          <div className="surface-well rounded-xl p-2 flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto">
            {searchResults.map((r) => (
              <button
                key={`${r.tableType}_${r.dbIndex}_${r.uid}`}
                type="button"
                onClick={() => {
                  const u = r.uid ?? 0;
                  if (u > 0) {
                    setUidInput(String(u));
                    setSelectedDbIndex(r.dbIndex);
                    setEntityLabel(r.name);
                    setSearchResults([]);
                    void handleReadEntity(activeTab, u, r.name, r.dbIndex);
                  }
                }}
                className="surface-card row-interactive h-7 px-2.5 rounded-lg text-[11px] font-semibold ink-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span className="truncate max-w-[180px]">{r.name}</span>
                {r.uid ? (
                  <span className="text-[10px] ink-muted tabular-nums">#{r.uid}</span>
                ) : null}
              </button>
            ))}
          </div>
        )}

        {/* Active Target Banner + 1-Click Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {entityLabel && hasValidUid && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  dark ? "bg-emerald-500/16 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {entityLabel} (#{uidNum})
                {lastElapsedMs !== null ? ` · ${lastElapsedMs}ms` : ""}
              </span>
            )}

            {/* Context-specific 1-Click RAM Presets */}
            {activeTab === "club" && (
              <>
                <button
                  type="button"
                  disabled={writeDisabled}
                  onClick={() =>
                    void executeRamItems(
                      "club",
                      uidNum,
                      [
                        { uid: uidNum, field: "training_facilities", mode: "set", value: 20 },
                        { uid: uidNum, field: "youth_facilities", mode: "set", value: 20 },
                        { uid: uidNum, field: "junior_coaching", mode: "set", value: 20 },
                        { uid: uidNum, field: "youth_recruitment", mode: "set", value: 20 },
                        { uid: uidNum, field: "corporate_facilities", mode: "set", value: 20 },
                        { uid: uidNum, field: "club_morale", mode: "set", value: 20 },
                      ],
                      "Max Cơ sở vật chất 20/20"
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Max Cơ sở 20/20</span>
                </button>
                <button
                  type="button"
                  disabled={writeDisabled}
                  onClick={() =>
                    void executeRamItems(
                      "club",
                      uidNum,
                      [
                        { uid: uidNum, field: "balance", mode: "add", value: 500_000_000 },
                        { uid: uidNum, field: "transfer_budget", mode: "add", value: 500_000_000 },
                        { uid: uidNum, field: "sugar_daddy", mode: "set", value: 3 },
                      ],
                      "Bơm +500M & Sugar Daddy Tối đa"
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <Zap className="w-3 h-3 text-emerald-400" />
                  <span>+500M &amp; Sugar Daddy</span>
                </button>
              </>
            )}

            {activeTab === "nation" && (
              <button
                type="button"
                disabled={writeDisabled}
                onClick={() =>
                  void executeRamItems(
                    "nation",
                    uidNum,
                    [
                      { uid: uidNum, field: "youth_rating", mode: "set", value: 200 },
                      { uid: uidNum, field: "game_importance", mode: "set", value: 1 },
                      { uid: uidNum, field: "state_of_development", mode: "set", value: 1 },
                      { uid: uidNum, field: "fa_financial_power", mode: "set", value: 20 },
                      { uid: uidNum, field: "economic_factor", mode: "set", value: 20 },
                    ],
                    "Lò Wonderkid Quốc gia (Youth 200 · Quan trọng 1 · Phát triển 1)"
                  )
                }
                className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>Lò Wonderkid (Youth Rating 200)</span>
              </button>
            )}

            {activeTab === "stadium" && (
              <button
                type="button"
                disabled={writeDisabled}
                onClick={() =>
                  void executeRamItems(
                    "stadium",
                    uidNum,
                    [
                      { uid: uidNum, field: "capacity", mode: "set", value: 120000 },
                      { uid: uidNum, field: "seating_capacity", mode: "set", value: 120000 },
                      { uid: uidNum, field: "used_capacity", mode: "set", value: 120000 },
                      { uid: uidNum, field: "expansion_capacity", mode: "set", value: 140000 },
                      { uid: uidNum, field: "covered", mode: "set", value: 1 },
                      { uid: uidNum, field: "undersoil_heating", mode: "set", value: 1 },
                    ],
                    "Siêu SVĐ 120.000 chỗ + Mái che + Sưởi sân"
                  )
                }
                className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Sparkles className="w-3 h-3 text-sky-400" />
                <span>Siêu SVĐ 120k + Mái che + Sưởi</span>
              </button>
            )}

            {activeTab === "competition" && (
              <button
                type="button"
                disabled={writeDisabled}
                onClick={() =>
                  void executeRamItems(
                    "competition",
                    uidNum,
                    [{ uid: uidNum, field: "reputation", mode: "set", value: 200 }],
                    "Danh tiếng giải đấu Max 200"
                  )
                }
                className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              >
                <Trophy className="w-3 h-3 text-amber-400" />
                <span>Danh tiếng Max 200</span>
              </button>
            )}

            {activeTab === "person_ext" && (
              <>
                <button
                  type="button"
                  disabled={writeDisabled}
                  onClick={() =>
                    void executeRamItems(
                      "person_ext",
                      uidNum,
                      [{ uid: uidNum, field: "dob_year", mode: "add", value: 3 }],
                      "Trẻ hóa -3 tuổi"
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <Zap className="w-3 h-3 text-emerald-400" />
                  <span>Trẻ hóa -3 tuổi</span>
                </button>
                <button
                  type="button"
                  disabled={writeDisabled}
                  onClick={() =>
                    void executeRamItems(
                      "person_ext",
                      uidNum,
                      [{ uid: uidNum, field: "dob_year", mode: "add", value: 5 }],
                      "Trẻ hóa -5 tuổi"
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  <span>Trẻ hóa -5 tuổi</span>
                </button>
                <button
                  type="button"
                  disabled={writeDisabled}
                  onClick={() =>
                    void executeRamItems(
                      "person_ext",
                      uidNum,
                      [
                        { uid: uidNum, field: "intl_caps", mode: "enforce_min", value: 100 },
                        { uid: uidNum, field: "intl_goals", mode: "enforce_min", value: 50 },
                      ],
                      "Huyền thoại ĐTQG (100 trận / 50 bàn)"
                    )
                  }
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45"
                >
                  Huyền thoại ĐTQG (100/50)
                </button>
              </>
            )}
          </div>

          {!(activeTab === "nation" && memoNationDual) &&
            !(activeTab === "stadium" && hasValidUid && stadiumMetrics) && (
              <button
                type="button"
                disabled={writeDisabled}
                onClick={() => void handleWriteChangedFields()}
                className="btn-primary h-7.5 px-3.5 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Ghi thay đổi RAM ~1ms</span>
              </button>
            )}
        </div>

        {/* Visual Specialized Editors for Nation (Dual Men/Women) & Stadium (8-Stand Builder) */}
        {activeTab === "nation" && memoNationDual ? (
          <NationDualFootballPanel
            dark={dark}
            nation={memoNationDual}
            readOnly={readOnlyMode || !connected}
            readOnlyMeta
            busy={busy}
            developmentOptions={NATION_DEVELOPMENT_OPTIONS}
            importanceOptions={NATION_IMPORTANCE_OPTIONS}
            nationalityGainTypeOptions={NATION_GAIN_TYPE_OPTIONS}
            onSave={async (updated: NationDualData, changedPaths: string[]) => {
              const items = buildRamItemsFromNationDualChanges(
                uidNum,
                updated,
                changedPaths,
                selectedDbIndex
              );
              if (items.length === 0) return;
              await executeRamItems("nation", uidNum, items, "Cập nhật Quốc gia (Nam/Nữ)");
            }}
          />
        ) : activeTab === "stadium" && hasValidUid && stadiumMetrics ? (
          <StadiumStandsVisualizer
            dark={dark}
            stadiumName={entityLabel || `Sân vận động #${uidNum}`}
            stadiumUid={uidNum}
            stands={stadiumStands}
            metrics={stadiumMetrics}
            readOnly={readOnlyMode || !connected}
            busy={busy}
            onUpdateMetric={(key, value) => {
              setStadiumMetrics((prev) => (prev ? { ...prev, [key]: value } : prev));
            }}
            onUpdateStand={
              stadiumHasStandsData
                ? (standId, patch) => {
                    setStadiumStands((prev) =>
                      prev.map((s) => (s.id === standId ? { ...s, ...patch } : s))
                    );
                    setDirtyStandIds((prev) => {
                      const next = new Set(prev);
                      next.add(standId);
                      return next;
                    });
                  }
                : undefined
            }
            onApply={async () => {
              if (!stadiumMetrics || !origStadiumMetrics || writeDisabled) return;
              const scalarItems: ExtendedRamBatchItem[] = [];
              const pushNum = (field: string, cur: number | undefined, orig: number | undefined, mult = 1) => {
                if (cur === undefined || cur === orig) return;
                scalarItems.push({
                  uid: uidNum,
                  ...(selectedDbIndex !== undefined && selectedDbIndex >= 0 ? { dbIndex: selectedDbIndex } : {}),
                  field,
                  mode: "set",
                  value: Math.round(cur * mult),
                });
              };
              pushNum("capacity", stadiumMetrics.capacity, origStadiumMetrics.capacity);
              pushNum("seating_capacity", stadiumMetrics.seatingCapacity, origStadiumMetrics.seatingCapacity);
              pushNum("used_capacity", stadiumMetrics.usedCapacity, origStadiumMetrics.usedCapacity);
              pushNum("expansion_capacity", stadiumMetrics.expansionCapacity, origStadiumMetrics.expansionCapacity);
              if (stadiumMetrics.covered !== origStadiumMetrics.covered) {
                scalarItems.push({
                  uid: uidNum,
                  ...(selectedDbIndex !== undefined && selectedDbIndex >= 0 ? { dbIndex: selectedDbIndex } : {}),
                  field: "covered",
                  mode: "set",
                  value: stadiumMetrics.covered ? 1 : 0,
                });
              }
              if (stadiumMetrics.undersoilHeating !== origStadiumMetrics.undersoilHeating) {
                scalarItems.push({
                  uid: uidNum,
                  ...(selectedDbIndex !== undefined && selectedDbIndex >= 0 ? { dbIndex: selectedDbIndex } : {}),
                  field: "undersoil_heating",
                  mode: "set",
                  value: stadiumMetrics.undersoilHeating ? 1 : 0,
                });
              }
              pushNum("pitch_length", stadiumMetrics.pitchLength, origStadiumMetrics.pitchLength, 10);
              pushNum("pitch_width", stadiumMetrics.pitchWidth, origStadiumMetrics.pitchWidth, 10);
              pushNum("intl_length", stadiumMetrics.intlLength, origStadiumMetrics.intlLength, 10);
              pushNum("intl_width", stadiumMetrics.intlWidth, origStadiumMetrics.intlWidth, 10);
              pushNum("min_length", stadiumMetrics.minLength, origStadiumMetrics.minLength, 10);
              pushNum("decay", stadiumMetrics.decay, origStadiumMetrics.decay);

              const standUpdates =
                stadiumHasStandsData && dirtyStandIds.size > 0
                  ? stadiumStands
                      .filter((s) => dirtyStandIds.has(s.id))
                      .map((s) => ({
                        id: s.id,
                        capacity: s.capacity,
                        hasRoof: s.hasRoof,
                        isSeated: s.isSeated,
                        hasTunnel: s.hasTunnel,
                      }))
                  : [];

              if (scalarItems.length === 0 && standUpdates.length === 0) {
                onToast("Không có thay đổi SVĐ", "Hãy chỉnh sửa khán đài hoặc kích thước sân trước.", "info");
                return;
              }

              setBusy(true);
              try {
                let totalApplied = 0;
                if (scalarItems.length > 0) {
                  const sRes = await bridgeApi.ramEntityBatch({
                    entityKind: "stadium",
                    items: scalarItems,
                  });
                  if (sRes.ok) totalApplied += sRes.applied;
                }
                if (standUpdates.length > 0) {
                  const stRes = await bridgeApi.ramStadiumWriteStands({
                    uid: uidNum,
                    dbIndex: selectedDbIndex,
                    syncTotalCapacity: scalarItems.every((it) => it.field !== "capacity"),
                    stands: standUpdates,
                  });
                  if (stRes.ok) {
                    totalApplied += stRes.applied ?? 0;
                  } else {
                    onToast("Không thể ghi khán đài", stRes.error || "Lỗi ghi RAM khán đài", "error");
                  }
                }
                onToast(
                  "⚡ Đã cập nhật Sân vận động",
                  `Đã ghi ${totalApplied} thông số RAM thành công`,
                  "success"
                );
                await handleReadEntity("stadium", uidNum, entityLabel, selectedDbIndex);
              } catch (err) {
                onToast("Lỗi ghi RAM SVĐ", err instanceof Error ? err.message : String(err), "error");
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : (
        /* Editable Field Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {ENTITY_FIELDS[activeTab].map((sp) => {
            const val = fieldValues[sp.key] ?? "";
            const isDirty = origValues[sp.key] !== undefined && val !== origValues[sp.key];
            return (
              <div
                key={sp.key}
                className={`surface-well rounded-xl px-2.5 py-2 space-y-1 transition ${
                  isDirty ? "bg-accent-soft" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-semibold ink-secondary truncate">
                    {sp.label}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {sp.kind === "money" &&
                      val !== "" &&
                      val !== "-" &&
                      Number.isFinite(Number(val)) && (
                        <span className="text-[10px] font-bold text-accent tabular-nums">
                          {formatMoney(Number(val), currencySymbol)}
                          {sp.isWage ? "/w" : ""}
                        </span>
                      )}
                    {isDirty && (
                      <span className="text-[9.5px] font-bold text-accent uppercase shrink-0">
                        Đã sửa
                      </span>
                    )}
                  </div>
                </div>

                {sp.kind === "bool" ? (
                  <button
                    type="button"
                    disabled={writeDisabled}
                    onClick={() =>
                      setFieldValues((prev) => ({
                        ...prev,
                        [sp.key]: prev[sp.key] === "1" ? "0" : "1",
                      }))
                    }
                    className={`w-full h-7.5 rounded-lg text-[11.5px] font-bold transition cursor-pointer disabled:opacity-45 ${
                      val === "1"
                        ? dark
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-emerald-500/16 text-emerald-700"
                        : "surface-card ink-muted"
                    }`}
                  >
                    {val === "1" ? "Bật (Có)" : val === "0" ? "Tắt (Không)" : "Chưa đọc"}
                  </button>
                ) : sp.kind === "select" && sp.options ? (
                  <select
                    value={val}
                    disabled={writeDisabled}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [sp.key]: e.target.value }))
                    }
                    className="w-full h-7.5 surface-card rounded-lg px-2 text-[11.5px] font-semibold ink-primary outline-none cursor-pointer"
                  >
                    <option value="">— Chưa đọc —</option>
                    {sp.options.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : sp.kind === "money" ? (
                  <MoneyInput
                    value={val}
                    allowNegative={Boolean(sp.allowNegative) || val.startsWith("-")}
                    disabled={writeDisabled}
                    onValueChange={(raw) =>
                      setFieldValues((prev) => ({ ...prev, [sp.key]: raw }))
                    }
                    placeholder={`${sp.min.toLocaleString("en-US")} .. ${sp.max.toLocaleString("en-US")}`}
                    className="w-full h-7.5 surface-card rounded-lg px-2.5 text-[12px] font-mono-code font-bold ink-primary outline-none disabled:opacity-45"
                  />
                ) : (
                  <input
                    type="number"
                    min={sp.min}
                    max={sp.max}
                    value={val}
                    disabled={writeDisabled}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [sp.key]: e.target.value }))
                    }
                    placeholder={`${sp.min} .. ${sp.max}`}
                    className="w-full h-7.5 surface-card rounded-lg px-2.5 text-[12px] font-bold ink-primary tabular-nums outline-none"
                  />
                )}
              </div>
            );
          })}
        </div>
        )}
      </div>
    </section>
  );
};
