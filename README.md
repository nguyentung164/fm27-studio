# FM27 Studio

Real-time In-Game Editor, Pro Tactical Intelligence Suite, Advanced Genie Scout & Universal Mass Editor for **Football Manager 27**, built with **Tauri v2 (Rust)**, **React 19 + TypeScript + Tailwind CSS v4**, and a **BepInEx 6 IL2CPP C# Bridge** (`v6.3.3` with **SI.Bindable Concurrency Shield, Fortress Safety Hardening, Hybrid Native-RAM Turbo Engine & 119k World Scanner**, `127.0.0.1:27027`).

![FM27 Studio — Compact Save Health & Club Audit Dashboard (Obsidian Dark)](docs/screenshots/club-audit-dashboard.png)

---

## Requirements / Yêu cầu hệ thống

### 1. Người dùng cuối (Chạy ứng dụng `FM27 Studio.exe`)

| Thành phần | Yêu cầu | Ghi chú |
| :--- | :--- | :--- |
| **Hệ điều hành** | Windows 10 / Windows 11 (**64-bit**) | Cần **Microsoft Edge WebView2 Runtime** (cài sẵn trên Windows 11; tự cài miễn phí trên Windows 10). |
| **Game** | **Football Manager 27** (`fm.exe` 64-bit) | Cần nạp sẵn một save trong game để app chuyển sang trạng thái `Ready`. |
| **Mod Loader** | **BepInEx 6 (`Unity.IL2CPP` x64)** | Đã kiểm thử ổn định trên `BepInEx 6.0.0-be.791` (Unity `6000.3.18f1`). Chạy game ít nhất 1 lần sau khi cài BepInEx để sinh thư mục `BepInEx\interop`. |
| **Bridge Plugin** | `FM27StudioBridge.dll` (**v6.3.3**) | Đặt vào `<Thư mục FM27>\BepInEx\plugins\FM27StudioBridge\FM27StudioBridge.dll`. Tích hợp **SI.Bindable Concurrency Shield** (`NativeReadConcurrencyGate`, `/api/status` coalescing & `BoundedAsyncWindow` 12-slot), **Fortress Safety** (`Read-Only Lock`, `RAM Write Kill-Switch`, `expectedSaveGuid` write guard, Int32 money guard, CSRF 403), **Hybrid Native-RAM Turbo** (`POST /api/ram/batch`, Per-Field Quarantine & Global Circuit Breaker), **119k World Scanner** (`RamReadRegionCache`), đọc RAM trực tiếp cho **Tactics, Dynamics, Staff 5★ & Opposition Scout**, và hủy request cộng tác `/api/cancel`. |
| **Plugin đổi Font & UI In-Game** *(Đi kèm tùy chọn)* | `FM27FontSwitcher.dll` (**v3.2.0**) | Đặt tại `<Thư mục FM27>\BepInEx\plugins\FM27FontSwitcher\` cùng `fonts\` & `backgrounds\`. Bấm **`F8`** trong game để đổi 7 bộ font tiếng Việt Semi-Condensed, màu nhấn, nền & thẻ kính mờ ([hướng dẫn chi tiết](font-switcher/README.md)). |
| **Cổng nội bộ** | `127.0.0.1:27027` & `127.0.0.1:27028` | Chỉ lắng nghe cục bộ (`localhost`), không cần mở firewall ra internet. `27027` là Bridge C#; `27028` là máy chủ ảnh phụ (Desktop App ưu tiên giao thức nội bộ `fmimg://`). |
| **Kho ảnh FM27 & Facepack** *(Tùy chọn)* | Bộ cài FM27 (`fm_Data\StreamingAssets\AddrData`) hoặc thư mục `graphics` | App **tự động đọc 19,569+ ảnh bản quyền** trực tiếp từ bộ cài FM27 ngoài tiến trình game (không cần cài thêm Facepack). Nếu có Facepack/Logopack/Kitpack (`config.xml`) tại `Documents\Sports Interactive\Football Manager 27\graphics`, app tự ưu tiên hiển thị theo `UID` và cho phép chọn đường dẫn tùy chỉnh + **Quét lại ảnh ngay** trên giao diện. |

### 2. Cài đặt nhanh & Mẹo sử dụng

1. **Cài Bridge vào FM27**:
   - Đóng FM27 trước khi chép DLL.
   - Chép [FM27StudioBridge.dll](bridge/bin/FM27StudioBridge.dll) vào `<Thư mục FM27>\BepInEx\plugins\FM27StudioBridge\FM27StudioBridge.dll` (hoặc chạy `.\bridge\build.ps1 -Deploy`).
2. **Ẩn cửa sổ dòng lệnh đen của BepInEx khi mở game** *(Khuyến nghị)*:
   - Mở `<Thư mục FM27>\BepInEx\config\BepInEx.cfg`, tìm mục `[Logging.Console]` và đổi:
     ```ini
     [Logging.Console]
     Enabled = false
     ```
   - Giữ `[Logging.Disk] Enabled = true` để mọi nhật ký vẫn ghi bình thường ra `BepInEx\LogOutput.log`.
3. **Mở ứng dụng**:
   - Chạy **Football Manager 27** và nạp save của bạn.
   - Mở `FM27 Studio.exe` (hoặc `Launch-FM27Studio.ps1`). App có sẵn cơ chế **Single Instance** (Win32 Mutex) — nếu lỡ mở lần 2 sẽ tự khôi phục cửa sổ đang chạy thay vì mở trùng.
4. **Cấu hình thư mục ảnh tùy chỉnh** *(nếu cài game ở ổ/thư mục lạ hoặc muốn dùng Facepack riêng)*:
   - Bấm biểu tượng **Kho ảnh FM27 & Facepack** trên thanh tiêu đề góc phải → chọn thư mục `Football Manager 27` (`AddrData`) hoặc thư mục `graphics` → bấm **Lưu & Quét lại** (cập nhật tức thì không cần khởi động lại app).

### 3. Yêu cầu dành cho lập trình viên (Tự build từ mã nguồn)

| Công cụ | Phiên bản / Thành phần | Mục đích |
| :--- | :--- | :--- |
| **Node.js & npm** | Node.js `>= 20` (đã test trên `v24.19`) | Build frontend React 19 / Vite 6 & chạy `Vitest`. |
| **Rust Toolchain** | `rustup` + `cargo` (Edition 2021) | Build backend Tauri v2 & engine giải mã ảnh `UnityFS` (`LZ4HC`/`BC7`/`DXT5Crunched`). |
| **Visual Studio 2022 Build Tools** | Workload **Desktop development with C++** + **Roslyn `csc.exe`** | Linker MSVC cho Tauri Rust và biên dịch `FM27StudioBridge.dll` (`/warn:4 /warnaserror+`). |
| **.NET Runtime / SDK** | `.NET 6.0+` | Chạy bộ kiểm thử C# `BridgeTests` (`981` tests). |
| **Bộ cài FM27 đã cài BepInEx 6** | Có sẵn `dotnet\`, `BepInEx\core\`, `BepInEx\interop\` | Reference DLL cho `bridge\build.ps1` (truyền `-FmRoot "<đường dẫn>"` nếu cài ở thư mục khác). |

---

## UI Showcase

| Coaching 5★ Optimizer (11 FM27 Training Categories) | Player Development Tracker (`gameDate` Timeline & Diff) |
| :---: | :---: |
| ![Coaching 5★ Optimizer](docs/screenshots/coaching-5star-optimizer.png) | ![Player Development Tracker](docs/screenshots/player-dev-tracker.png) |

| Find Similar Players ("Tìm truyền nhân / Bản sao") | Opposition Scout ("Soi đối thủ" — Best XI & Weak Links) |
| :---: | :---: |
| ![Find Similar Players](docs/screenshots/similar-players-radar.png) | ![Opposition Scout](docs/screenshots/opposition-scout-dark.png) |

| Mini Floating Matchday HUD (`388×470` Always-On-Top) | Club Editor & Editable Dynamic Tables (Affiliates, Sponsors, Relations) |
| :---: | :---: |
| ![Mini Floating Matchday HUD](docs/screenshots/matchday-hud-floating.png) | ![Club Editable Dynamic Tables](docs/screenshots/club-dynamic-tables.png) |

| Player Season Report Card (Obsidian Dark) | Advanced Genie Scout & Wonderkids (Porcelain Light Mode) |
| :---: | :---: |
| ![Player Season Report Card](docs/screenshots/player-season-stats-dark.png) | ![Genie Scout Porcelain Light Mode](docs/screenshots/genie-scout-light.png) |

---

## Architecture

```text
fm27-studio/
├── bridge/                      # BepInEx 6 IL2CPP plugin (FM27StudioBridge v6.3.0)
│   ├── Plugin.cs                # Core IL2CPP bindings, HTTP API on 127.0.0.1:27027
│   ├── Modules/                 # 10 v6.x intelligence, live telemetry & RAM Turbo modules
│   │   ├── HybridRamEngine.cs   # Self-resolving PE/RTTI RAM Engine, Direct Batch, Circuit Breaker & Tactics/Dynamics Readers
│   │   ├── RamTurboScanner.cs   # 119,650-person full-world RAM scanner with per-scan RamReadRegionCache
│   │   ├── BargainsModule.cs    # Release Clause & Bargain Hunter + 16 extended DB tables
│   │   ├── TacticsModule.cs     # RAM Turbo 47-attribute reader & Hungarian Best XI
│   │   ├── DataHubModule.cs     # xG table, shot/heat/pass map telemetry
│   │   ├── LiveMatchModule.cs   # Live match scoreboard, xG, momentum & events
│   │   ├── FinancesModule.cs    # Wage pyramid, ClubEditSession sponsors/clauses/debts (EN & VI)
│   │   ├── DynamicsModule.cs    # RAM Turbo 8 hidden personality bytes, promises & mentoring 5★
│   │   ├── FixturesModule.cs    # Upcoming fixtures, opponent resolver & squad readiness
│   │   └── ImageModule.cs       # Safe pure-.NET graphics pack reader
│   ├── tests/                   # Standalone C# regression test suite (981 tests)
│   └── build.ps1                # Compile (/warn:4 /warnaserror+) & atomic -Deploy
├── font-switcher/               # BepInEx 6 In-Game UI & Font Customizer (v3.2.0)
│   ├── FM27FontSwitcher.cs      # Runtime font/theme/card/background switcher (hotkey F8)
│   ├── fonts/                   # 7 bundled semi-condensed Vietnamese font families (.ttf)
│   ├── backgrounds/             # Bundled dark stadium & carbon wallpapers
│   ├── settings.example.cfg     # Example settings.cfg template
│   ├── build.ps1                # Compile & atomic -Deploy (syncs fonts & backgrounds)
│   └── README.md                # Full Font Switcher installation & customization guide
├── app/                         # Tauri v2 + React 19 + Tailwind CSS v4 desktop app
│   ├── src/
│   │   ├── components/          # Code-split (React.lazy) views, modals, 84px hero GameAvatar & charts/ (8 interactive SVG analytics charts)
│   │   ├── hooks/               # Analytics gameDate cache (<50ms tab switch) & toast queue
│   │   └── utils/               # TS analytics engines + Vitest suite (106 tests across 10 files)
│   └── src-tauri/               # Rust HTTP/1.1 Keep-Alive pool, Rolling 3-gen backups, Single Instance guard, native UnityFS
│                                # BC7/Crunch image decoder (fmimg://), folder picker & 34 tests
├── docs/screenshots/            # UI showcase screenshots (Obsidian Dark & Porcelain Light)
├── FM27 Studio.exe              # Ready-to-run Windows desktop executable
└── Launch-FM27Studio.ps1        # Quick desktop launcher
```

---

## Key Features (v6.3.3 — SI.Bindable Concurrency Shield, Fortress Safety & RAM Turbo Suite)

### New in v6.3.3 (SI.Bindable Concurrency Shield — Anti-Burst Crash Hardening)
- **`NativeReadConcurrencyGate` (Single-Flight FIFO Queue + 28s Watchdog)**: Serializes all 26 Native `SI.Bindable` read routes 1-at-a-time with a clean Unity frame breath between requests, instant `0 ms` drop for cancelled/timed-out queued items, and a 48-slot queue cap (`code: "bridge_busy"`), preventing FM27's C++ `game_plugin.dll` binding dispatcher from ever deadlocking or crashing under rapid multi-tab or burst traffic — while keeping `/api/ram/batch`, `/api/safety`, `/api/logs`, `/api/cancel`, and `/api/image` non-blocking.
- **Single-Flight `/api/status` Coalescing & `BoundedAsyncWindow` (12-slot Sliding Window)**: Coalesces concurrent `/api/status` polls into a single `SI.Bindable` sweep, and caps per-person `BindObjPropsWithContext` concurrency to **12 active roots** across `/api/staff` (100+ staff), `/api/opposition`, and `/api/squad` — cutting peak C++ binding pressure by **> 30×** under load.

### New in v6.3.2 (RAM Turbo Reads for Staff & Opposition Scout)
- **RAM Turbo Read for `/api/staff` (`TryReadStaffCoachingRam`)**: Reads `CA`, `PA`, `WorldReputation`, and all **13 Coaching 5★ attributes** (`Attacking`, `Defending`, `Fitness`, `Goalkeeping`, `Tactical`, `Technical`, `Possession`, `SetPieces`, `Determination`, `Discipline`, `Motivating`, `PeopleManagement`, `WorkingWithYoungsters`) directly from RAM — cutting per-staff IL2CPP binds from **24 → 8 props (-67%)** with automatic Native fallback for Player/Coaches (`PlayerAndNonPlayer`) and board members.
- **RAM Turbo Read for `/api/opposition` (`TryReadOppositionPlayerRam`)**: Reads `CA`, `PA`, `Condition`, `Sharpness`, `Fatigue`, `Morale`, and all **11 scouting & hidden attributes** (`Composure`, `Bravery`, `Concentration`, `Anticipation`, `Pace`, `Acceleration`, `Finishing`, `ImportantMatches`, `Consistency`, `Dirtiness`, `InjuryProneness`) straight from RAM — cutting per-player IL2CPP binds from **28 → 11 props (-61%)** with automatic Native fallback and full read-only compatibility even when `RAM Write Kill-Switch` is enabled.

### New in v6.3.1 (Fortress Safety Hardening)
- **End-to-End `expectedSaveGuid` Write Guard**: Every mutating API call automatically attaches the active `saveGuid` and is validated on the Bridge before any RAM or Native write (`code: "save_changed"` — zero bytes written if you switch/reload saves mid-flight).
- **Two 1-Click Safety Switches (`DiagnosticsDrawer` + `/api/safety`)**:
  - **Chế độ Chỉ Đọc toàn app (`Read-Only Lock`)**: Locks all writes across UI, Frontend Transport, and Bridge HTTP endpoints simultaneously (with a persistent amber `Chỉ đọc` titlebar indicator) while allowing read-only analytics & 119k scouting.
  - **Tắt ghi RAM trực tiếp (`RAM Write Kill-Switch`)**: Forces all edits through Native Bridge while keeping ~10ms read-only 119k World Scanner, Tactics, and Dynamics RAM reads active.
- **Signed Int32 Club Money Overflow Guard (`±1,900,000,000`)**: Triple-layer guard (Editor UI, `api.ts`, and Bridge `MoneyOverflowGuard`) preventing FM27's signed 32-bit `> £2.14B` negative bankruptcy wrap.
- **Smart Auto-Freeze Safety Pause**: Automatically pauses background `Auto-Freeze` during live matches (`inMatch`), `Read-Only Lock`, RAM Circuit Breaker open, or disconnected/unloaded saves, displaying an amber `Tạm hoãn an toàn` status pill in `FreezeView`.
- **1-Click Batch Restore Points & Destructive Action Warnings**: Stamps `batchId`/`batchLabel` across Mass Edit, Coach 5★, and multi-field Editor saves for 1-click batch undo in `VaultView`, plus rose `Không thể hoàn tác qua Vault` warnings on irreversible 1-Click Cheats.
- **Strict CSRF `403 Forbidden` Cross-Origin Guard & Mid-Scan Reallocation Retry**: Rejects unknown non-empty `Origin` headers on `127.0.0.1:27027` before touching `_mainQueue`, and re-verifies the `PERSON*` vector pointer/count post-sweep in `RamTurboScanner.cs`.

### New in v6.3.0
- **RAM Turbo Reads for Tactics & Dynamics + Single-Entity RAM Batch**: Cuts `/api/tactics` per-player IL2CPP binds from 119 → 18 props and `/api/dynamics` from 45 → 20 props by reading all 47 visible attributes, 8 `PERSON+0x70..0x77` personality bytes, and hidden attributes straight from RAM; upgrades `ChangeConfirmModal` multi-field saves to a single `POST /api/ram/batch` wave (< 10ms) with **Partial-Failure Retry & 1-Click Rollback**.
- **Rust HTTP/1.1 Keep-Alive Pool & Cooperative Request Cancel**: Reuses persistent loopback TCP connections with transparent stale-socket retry, deduplicates concurrent read-only GETs in `api.ts`, and cancels superseded analytics scans off-main-thread via `POST /api/cancel`.
- **Self-Healing Resilience & Diagnostics**:
  - **Per-Field Quarantine & Global Circuit Breaker** in `HybridRamEngine` (auto-isolates mismatched fields after 2 consecutive mismatches, trips global circuit breaker after 3 structural vtable failures, resettable via `POST /api/ram/reset`).
  - **Zero-Interrupt `session_evicted` Auto-Rehydrate** (recovers seamlessly via Direct RAM Batch or silent handle reload).
  - **`ViewErrorBoundary`** isolating crashes per lazy view + **1-Click Diagnostics Drawer** (RAM health, Keep-Alive reuse rate, latency table, `.bak.1..3` rolling storage health, live Bridge log tail `/api/logs`, and `.json` diagnostic bundle export).

### New in v6.1 – v6.2.0
- **Hybrid Native-RAM Turbo Engine (`HybridRamEngine.cs`, `v6.1.0` → `v6.2.0`)**: Dynamically self-resolves `game_plugin.dll` PE32+ `.xcode` + MSVC RTTI (`DATABASE`, `DATABASE_TABLE<PERSON>`, `PLAYING_DATA`, and all 4 Person C++ subclasses) in ~116ms with **zero hardcoded RVAs** and a strict safety gate (UID/dbIdx + RTTI + `PLAYING_DATA` vtable + `VirtualQuery` + post-write readback, plus automatic read-only lock on FM27's 4 human-manager-zeroed specialist fields). Accelerates Entity Editor edits by **250–400×** (~40ms for 35 attributes vs ~16.7s).
- **Direct Multi-Person RAM Batch (`POST /api/ram/batch`, `v6.2.0`)**: Eliminates per-person `loadEntity` (~1s/person) across **Mass Edit**, **Coach 5★ Optimizer**, **Freeze Engine** (`set`, `enforce_min`, `enforce_max`, `read`), and **Original Values Vault Restore** — applying cross-squad/staff batches in **< 50ms** with automatic Native Bridge fallback for Club/Contract/Trait/Name fields and live open-session UI refresh.
- **RAM Turbo 119k World Scanner (`RamTurboScanner.cs`, `v6.2.0`)**: Scans all **119,650+** persons directly in RAM (~20–40ms) with bounded Top-K heap ranking before hydrating only finalists via Native Bridge — delivering **100% world coverage** (replacing 1,100-row sampling) and ~10× faster queries in **Genie Scout (`/api/scout`)**, **Find Similar Players (`/api/similar`)**, and **Bargain Hunter (`/api/bargains`)**, with live `RAM Turbo` telemetry pills across Obsidian Dark & Porcelain Light.
- **Persistent Career Save ID (`v6.1.0`)**: Derives a language-independent 9-digit `careerSaveId` from Manager UID + numeric start date so Original Values Vault, Action Log, Freeze Rules, and Development Snapshots persist reliably across FM27 restarts and autosaves.

### Core v6.0 Intelligence & Engine Features
- **Turbo & Self-Healing Write Engine (`v6.0.6`)**: Replaces full sibling-section walks during post-write handle refresh with an **O(depth) direct tree-coordinate jump** (`TreeHops` + `LeafIndex`, binding 1 property per hop + 0ms `FieldPersistentId` verification), caches `EditorReference` with adaptive delay (`140ms` fast path → automatic `300ms` full-refresh escalation), serializes all writes through a dedicated `_writeQueue`, tolerates unfocused background FPS (`650ms` rebind ceiling), and auto-heals C++ silent drops via readback verification — paired with a real-time per-item progress bar, latency readout & retry UI in `ChangeConfirmModal`.
- **Native Rust Out-of-Process FM27 Image Engine (`fmimg://`)**: Extracts **19,569+ official licensed FM27 images** (`16,491` HD player portraits, `867` club crests, `78` competition logos, `2,133` 2D home/away/third kits) directly from `AddrData\*.bundle` (`LZ4HC` + `BC7` / `DXT5Crunched`) completely outside `fm.exe` (**0% game crash risk**), with custom `graphics/config.xml` Facepack/Logopack priority, live **Kho ảnh FM27 & Facepack** settings modal, native folder picker, and instant hot-rescan (`?v=<gen>`).
- **8 Full Intelligence & Analytics Modules**:
  1. **Săn Hàng Hời & Release Clause** (`/api/bargains`, `/api/db-tables`): Hunts undervalued wonderkids, hidden release clauses, expiring contracts, plus 16 extended FM27 DB tables.
  2. **Chiến thuật & Best XI Hungarian** (`/api/tactics`): Auto-scans all 47 real FM27 player attributes, scores 25 FM roles, and assigns optimal non-overlapping Best XI via the Hungarian algorithm.
  3. **Data Hub 2.0** (`/api/datahub`): xG over/underperformance league table, scatter plots, Shot Map, Action Zone Heat Map, and Pass Map.
  4. **Trực tiếp Trận đấu Live 2.0** (`/api/match/live`): Broadcast scoreboard with competition logo, live xG bar, Momentum Wave, key match events, and tactical alerts (integrated in both full view and floating HUD).
  5. **Radar Tài chính, Quỹ lương, Tài trợ, Điều khoản & Nợ vay** (`/api/finances`): Wage pyramid & anomaly radar, expiring wage relief horizons, FFP/PSR health grade, plus live **ClubEditSession IGE table reader** (English & Vietnamese FM27) parsing annualized Sponsorships (`Thu nhập khác`), Contingent & Sell-On Transfer Clauses (`Phí có điều kiện` / `Bán lại`, split accurately into Incoming vs Outgoing via active squad cross-check), and Bank Loans/Debts (`Nợ và các khoản vay` with effective APR & FFP flags).
  6. **Phòng thay đồ, Lời hứa & Mentoring 5★** (`/api/dynamics`): Live hidden personality attributes (`Professionalism`, `Ambition`, `Determination`, `Pressure`, `Controversy`…), toxic influence radar, and 5★ mentoring group optimizer.
  7. **Lịch thi đấu & Xoay tua A/B** (`/api/fixtures`): Upcoming fixture congestion windows with competition logos & club crests, fatigue/injury-proneness alerts, and automatic Team A / Hybrid / Team B rotation splits.
  8. **Full-UI Real Avatars, 8 Interactive SVG Analytics Charts & Visual Polish**: `84×84px` hero Club Crests & Player Portraits in Editor, real avatars across `Ctrl+K` Spotlight, Freeze, Vault, Squad, Compare, and Dashboard; plus **8 interactive borderless SVG charts** (`SquadAgeCurveChart`, 12-slice FBref `AttributePizzaChart`, `WageValueScatterChart`, `ContractCliffChart`, `XgRaceChart`, `BargainScatterChart`, `PersonalityScatterChart`, `FixtureCongestionChart`) with click-to-open player links across Obsidian Dark & Porcelain Light themes.
- **Desktop Performance & Reliability**:
  - `React.lazy` + `Suspense` code-splitting reduces startup JS entry bundle by **80%** (`1,775 KB` → `356 KB`).
  - `gameDate` / `saveGuid`-scoped analytics cache makes repeat tab switches near-instant (**~50ms**).
  - Windows **Single Instance** guard prevents duplicate app windows and port conflicts.
- **Bundled In-Game UI & Font Customizer (`font-switcher/`, v3.2.0)**:
  - Live in-game BepInEx plugin (hotkey **`F8`** + topbar `Aa` icon) with **3 semi-condensed Vietnamese font families** (`Barlow Semi Condensed`, `Roboto Condensed`, `Asap Condensed`), native TextCore font scaling/line-height/weight boost, full accent theming (including Jonukas skin overrides), solid/glass/translucent cards, custom wallpapers, border radius, tile/table density, and Fast UI — see [font-switcher/README.md](font-switcher/README.md).

### Pro Intelligence & Core FMRTE Parity (v5.0 – v5.2)
- **Coaching 5★ Optimizer**, **Save Health & Squad Audit ("Bác sĩ CLB")**, **Player Development Tracker (`Tăng trưởng`)**, **Find Similar Players ("Tìm truyền nhân / Bản sao")**, **Opposition Scout ("Soi đối thủ")**, and **Mini Floating Matchday HUD (`Ctrl+Shift+H`)**.
- **Real-Time Entity Editor** (Players, Staff, Clubs, Competitions, Nations, National Teams), **Editable Dynamic IGE Tables**, **Database Record Picker (`dbrecord`)**, **Transfers / Loans / Swaps / Manager Move**, **Advanced Genie Scout Pro & Shortlists**, **Universal Mass Edit**, **Original Values Vault**, **Smart Auto-Freeze (`↑ Chỉ chặn giảm`)**, and **22 Native 1-Click Actions** in borderless Obsidian Dark & Porcelain Light themes.

---

## Development, Testing & Build

### 1. Build & Deploy BepInEx Plugins (`FM27StudioBridge v6.3.3` & `FM27FontSwitcher v3.2.0`)
```powershell
# Compile FM27StudioBridge.dll only (outputs bridge/bin/FM27StudioBridge.dll with /warn:4 /warnaserror+)
powershell -ExecutionPolicy Bypass -File .\bridge\build.ps1

# Compile & atomically deploy Bridge to FM27 (ensure fm.exe is CLOSED first!)
powershell -ExecutionPolicy Bypass -File .\bridge\build.ps1 -Deploy

# Compile & deploy In-Game Font & UI Customizer (syncs DLL, fonts/ & backgrounds/)
powershell -ExecutionPolicy Bypass -File .\font-switcher\build.ps1 -Deploy

# Optional custom game folder for either plugin:
# powershell -ExecutionPolicy Bypass -File .\bridge\build.ps1 -Deploy -FmRoot "D:\Games\Football Manager 27"
# powershell -ExecutionPolicy Bypass -File .\font-switcher\build.ps1 -Deploy -FmRoot "D:\Games\Football Manager 27"
```

### 2. Run Automated Regression Tests (`1,121 tests total`)
```powershell
# Frontend TypeScript & Vitest suite (106 tests across 10 suites)
cd app
npx tsc --noEmit
npm test

# Rust / Tauri backend, Keep-Alive pool & UnityFS image engine tests (34 tests)
cargo test --manifest-path app\src-tauri\Cargo.toml
```
*(Bridge C# `bridge/tests/BridgeTests.cs` contains **981 tests** compiled with Roslyn `/warn:4 /warnaserror+` and executed via `dotnet`.)*

### 3. Build Desktop Executable (`FM27 Studio.exe`)
> **Important:** Always build with **`npx tauri build --no-bundle`** (never bare `cargo build --release`). Bare Cargo builds omit Tauri's `custom-protocol` feature, causing the executable to look for `http://localhost:1420` (`ERR_CONNECTION_REFUSED`) instead of serving the embedded `dist/` bundle.

```powershell
cd app
npm install
npx tauri build --no-bundle

# Sync standalone executable to repo root (ensure FM27 Studio.exe is closed first)
Copy-Item .\src-tauri\target\release\fm27-studio.exe ..\FM27 Studio.exe -Force
```
