# FM27 Studio

Real-time In-Game Editor, Pro Tactical Intelligence Suite, Advanced Genie Scout & Universal Mass Editor for **Football Manager 27**, built with **Tauri v2 (Rust)**, **React 19 + TypeScript + Tailwind CSS v4**, and a **BepInEx 6 IL2CPP C# Bridge** (`127.0.0.1:27027`).

![FM27 Studio v5.2 — Compact Save Health & Club Audit Dashboard (Obsidian Dark)](docs/screenshots/club-audit-dashboard.png)

## UI Showcase (v5.2.0 — Compact Intelligence & Smart Discovery Suite)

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

## Architecture

```text
fm27-studio/
├── bridge/                  # BepInEx 6 IL2CPP plugin (FM27StudioBridge v5.2.0)
│   ├── Plugin.cs            # Live IL2CPP bindings, HTTP API on 127.0.0.1:27027
│   ├── tests/               # Standalone C# unit test suite (181 tests)
│   └── build.ps1            # Compile (/warn:4 /warnaserror+) & atomic -Deploy
├── app/                     # Tauri v2 + React 19 + Tailwind CSS v4 desktop app
│   ├── src/                 # Frontend views, v5 Analytics Engines, Vault, Freeze, HUD
│   └── src-tauri/           # Rust HTTP/1.1 client, async atomic storage & HUD window manager
├── docs/screenshots/        # UI showcase screenshots (Obsidian Dark & Porcelain Light)
└── Launch-FM27Studio.ps1    # Quick desktop launcher
```

## Key Features (v5.2.0 — Compact Intelligence & Smart Discovery Suite)

### New in v5.2.0
- **Smart 2-Stage `/api/similar` Discovery Engine**: Replaces linear `Person[0..419]` scanning (which previously hit retired staff/legends) with a 2-stage active-player engine — **Stage 0** harvests top-reputation clubs' live `MainTeam.Players` squads (`Reputation >= 6800`) and **Stage 1** runs an adaptive multi-band probe across populated active/wonderkid DB ranges (`5k..155k`), prioritizing positional & CA/PA equivalents, sanitizing sentinel contract dates (`1900-01-02`), capping inactive veteran noise, and surfacing live coverage telemetry (`eliteClubsScanned` + `bandsScanned`).
- **Global Compact & Airy Borderless UI Overhaul**: Redesigned all screens (App Shell, Dashboard, Bác sĩ CLB, Squad, Coaching 5★ 3-col grid, EntityEditor single-row sub-tabs + integrated search + dense 3-col attributes, Season Stats, Dev Tracker, Database, Compare, Opposition Scout, Vault, Freeze, Spotlight, and Matchday HUD) for high information density without clutter — **0px horizontal overflow** across `1060×720`, `1360×820`, and `388×470` HUD in both **Obsidian Dark** and **Porcelain Light**.
- **Calibrated Save Health ("Bác sĩ CLB")**: Tuned preseason morale thresholds (`morale <= 4` warning, `5..6` info, `>= 7` healthy) and diminishing capped penalty curves so preseason squads with injuries grade realistically instead of collapsing to `0/100`.

### Pro Intelligence & Matchday Suite (v5.0 – v5.1)
- **Coaching 5★ Optimizer**: Calculates exact FM27 0.5★–5.0★ training ratings across all 11 categories (GK Shot Stopping/Handling, Fitness Quickness/Strength, Defending/Possession/Attacking Tactical & Technical, Set Pieces) using official DDM + primary/secondary formulas, excludes Board/Scouts/Physios, balances workload on tied star tiers, and offers 1-click **"Nâng 5★"** / **"Tối ưu tất cả mục yếu (< 4.5★)"** with full Vault backup & Freeze sync.
- **Save Health & Squad Audit ("Bác sĩ CLB")**: Live club diagnostic panel on the Dashboard (`GET /api/club/audit`) computing a 0–100 Health Score (`A+..D`) across 6 risk domains — expiring contracts & Bosman risk, injuries & bans, fatigue/overload & hidden injury proneness, low release clauses vs market value, unhappiness & morale drops, and overpaid wage mismatches — with 1-click remediation actions.
- **Player Development Tracker (`Tăng trưởng`)**: Persistent per-`saveGuid` snapshots (`dev_snapshots.json`) auto-captured per in-game `gameDate` (up to 60 snapshots/player, 200 players/save), interactive SVG growth timeline (`CA / PA` & `Tech / Mental / Physical / Overall` averages), snapshot pair comparator (`+N` emerald / `-N` rose attribute diffs), manual capture, delete, and native JSON export.
- **Find Similar Players ("Tìm truyền nhân / Bản sao")**: Hybrid cosine + weighted L1 similarity search across 16 GK/Outfield archetype attributes (`GET /api/similar`) with age (`Mọi tuổi` / `≤21` / `≤23` / `≤25` / `≤28`), Min PA, Free Agent, and Expiring Contract (`≤12m`) filters, similarity `%` badges, top matching attributes, and 1-click jump to **Entity Editor** or side-by-side **Compare A vs B**.
- **Opposition Scout ("Soi đối thủ")**: Pre-match tactical dossier for any club (`GET /api/opposition`) generating a calibrated Danger Score (`0–100`), dynamic Vietnamese tactical tips, projected 4-line Best XI (`1-4-3-3`), **Pressing Targets** (low Composure/Concentration/Bravery weak links), **Top 5 Key Threats**, and **Medical / Bans / Fatigue / Card-Prone** alerts.
- **Mini Floating Matchday HUD (`Ctrl+Shift+H`)**: Ultra-compact `388×470` draggable Always-On-Top floating window backed by native Rust multi-monitor/HiDPI geometry save & restore, 4 instant controls (Heal All, Max Morale, 2-click armed Instant Result, Quick Save), and a live urgency-sorted player watchlist with 1-click per-player Heal & 100% Fitness.

### Core FMRTE Parity & Genie Scout Suite
- **Real-Time Entity Editor**: Edit Players, Goalkeepers, Staff, Clubs, Competitions, Nations, and National Teams (`NationalTeamContainer`) with Batch Mode (`Ctrl+S` / `Ctrl+Z` multi-step undo) and debounced Instant Mode.
- **Editable Dynamic IGE Tables (`Rows/Columns`, non-Kit)**: View, add (plain or DB-keyed), edit cells inline, duplicate, reorder, sort, delete, and clear dynamic FM27 tables (Relations, Affiliates, Rivals, Sponsors, Debts/Loans, Spoken Languages, Second Nationalities, Contract Clauses, Injuries, Bans, Playing History).
- **Database Record Picker (`dbrecord`)**: Change linked FM27 database records directly with full Vault restore support.
- **Native Engine Field Types & Analytics**: `GameDate` Date Picker, `Color32` + RGB dual-write Color Picker, lazy searchable Enum Dropdowns, 2D Pitch Position Visualizer, **Player Season Stats & Report Card (`A+..F`)**, and **Club Youth Intake Preview**.
- **Transfers, Future Transfers, Advanced Loans, Swap Players (`A ⇄ B`) & Human Manager Move**.
- **Advanced Genie Scout Pro & In-Game Shortlists**: Instant C++ global search (`Ctrl+K`), natural-language Quick Scout query parser, 27+ attribute & hidden-attribute filters, live ~230-nation DB mapping, and In-Game Shortlists browser.
- **Universal Mass Edit**: Multi-select bulk editing across First Team/U21/U18 Squads, Staff & Board, Database Scout Results, and Shortlists.
- **Original Values Vault & Smart Auto-Freeze**: Save-isolated original value capture with 1-click restore, plus Attribute Freeze with **`↑ Chỉ chặn giảm` (`allowIncreaseOnly`)** growth-floor mode.
- **22 Native 1-Click & Canonical Career Actions** & **Pure No-Border Tonal UI** (Obsidian Dark & Porcelain Light, 4 accents, native OS window controls).

## Development & Build

### 1. Build & Deploy BepInEx Bridge
```powershell
powershell -ExecutionPolicy Bypass -File .\bridge\build.ps1 -Deploy
```
*(Ensure Football Manager 27 is closed before `-Deploy`.)*

### 2. Run / Build Desktop App
```powershell
cd app
npm install
npm run build
npx tauri build --no-bundle
```

### 3. Run Rust Backend Tests & Clippy
```powershell
cd app\src-tauri
cargo clippy --all-targets -- -D warnings
cargo test --lib
```
