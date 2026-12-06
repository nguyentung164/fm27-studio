# FM27 Studio

Real-time In-Game Editor, Advanced Genie Scout & Universal Mass Editor desktop suite for **Football Manager 27**, built with **Tauri v2 (Rust)**, **React 19 + TypeScript + Tailwind CSS v4**, and a **BepInEx 6 IL2CPP C# Bridge** (`127.0.0.1:27027`).

![FM27 Studio — Player Editor & Season Report Card (Obsidian Dark)](docs/screenshots/player-season-stats-dark.png)

## UI Showcase

| Multi-Squad, U21/U18 & Club Staff Directory | Club Editor & Editable Dynamic Tables (Affiliates, Sponsors, Relations) |
| :---: | :---: |
| ![Multi-Squad & Staff Directory](docs/screenshots/squad-multi-team.png) | ![Club Editable Dynamic Tables](docs/screenshots/club-dynamic-tables.png) |

| Direct Swap Players (`A ⇄ B`) & Future Transfers | Advanced Genie Scout & Wonderkids (Porcelain Light Mode) |
| :---: | :---: |
| ![Swap Players Modal](docs/screenshots/swap-players-modal.png) | ![Genie Scout Porcelain Light Mode](docs/screenshots/genie-scout-light.png) |

| Season Analytics & Report Card (Porcelain Light Mode) |
| :---: |
| ![Season Analytics Porcelain Light Mode](docs/screenshots/season-stats-light.png) |

## Architecture

```text
fm27-studio/
├── bridge/                  # BepInEx 6 IL2CPP plugin (FM27StudioBridge v4.0.1)
│   ├── Plugin.cs            # Live IL2CPP bindings, HTTP API on 127.0.0.1:27027
│   └── build.ps1            # Compile (/warn:4 /warnaserror+) & atomic -Deploy
├── app/                     # Tauri v2 + React 19 + Tailwind CSS v4 desktop app
│   ├── src/                 # Frontend views, Dynamic Tables, Season Stats, Genie Scout, Vault, Freeze
│   └── src-tauri/           # Rust HTTP/1.1 client, async atomic storage & window shell
├── docs/screenshots/        # UI showcase screenshots (Obsidian Dark & Porcelain Light)
└── Launch-FM27Studio.ps1    # Quick desktop launcher
```

## Key Features (v4.0.1 — FMRTE Parity Edition)

- **Real-Time Entity Editor**: Edit Players, Goalkeepers, Staff, Clubs, Competitions, Nations, and National Teams (`NationalTeamContainer`) with Batch Mode (`Ctrl+S` / `Ctrl+Z` multi-step undo) and debounced Instant Mode.
- **Editable Dynamic IGE Tables (`Rows/Columns`, non-Kit)**: View, add (plain or DB-keyed), edit cells inline, duplicate, reorder, sort, delete, and clear dynamic FM27 tables across Players, Staff, Clubs, Competitions, Nations, and National Teams (Relations, Affiliates, Rivals, Sponsors, Debts/Loans, Spoken Languages, Second Nationalities, Contract Clauses, Injuries, Bans, Playing History).
- **Database Record Picker (`dbrecord`)**: Change linked FM27 database records directly (Club Stadium / City / Nation, Player Second Nationality / Birth City, table row entities) with full Vault restore support.
- **Native Engine Field Types & Analytics**:
  - `GameDate` Date Picker (Date of Birth, Contract Expiry, Join Date) with quick year-shift chips and exact FM27 `gameDate` month/day age calculation.
  - `Color32` + `RgbRed/Green/Blue` dual-write Color Picker for Club, Stadium Seat, and Competition colors.
  - Lazy-loaded searchable Enum Dropdowns (`/api/field/meta`) & Optional field toggles.
  - Interactive 2D Pitch Position & Preferred Foot visualizer + live CA/Role balance advisor (`Khớp CA & PA`).
  - **Player Season Stats & Report Card (`A+..F`)**: 6-axis SVG percentile radar, Last 5 Matches form strip, Highlights/Concerns, and full Season/Career/International breakdown.
  - **Club Youth Intake Preview**: Days remaining, intake date, grade, setup category, candidates count, and scout forecast.
- **Transfers, Future Transfers, Advanced Loans, Swap Players & Human Manager Move**:
  - Permanent & Future Transfers (`transferDate`, buy-back price, sell-on %), full Loan clauses (`loanEndDate`, monthly fee, wage %, buy clause, recall/cup/parent-club toggles), **Swap Players (`A ⇄ B`)**, and **Human Manager Move** to any Club or National Team.
- **Advanced Genie Scout Pro & In-Game Shortlists**:
  - Instant C++ global search (`game.Search`) in Database & `Ctrl+K` Spotlight.
  - Natural-language Quick Scout parser (`"wonderkid ST pace>15 fin>=14 pa>165 age<=21 exp<=12m"`), 27+ individual attribute filters (`Attribute*`), contract expiry, max wage, nationality, gender, hidden attributes, and live ~230-nation DB mapping (`/api/nations`).
  - Live **In-Game Shortlists (`HumanShortlists`)** browser for Players and Staff.
- **Universal Mass Edit**: Multi-select bulk editing across **First Team / U21 / U18 Squads**, **Club Staff & Board**, **Database Scout Results (Players, Staff & Clubs)**, and **In-Game Shortlists** (`+5 CA/PA`, `PA 190+`, `Max Thể lực`, `Gia hạn HĐ +2 năm`, `Chữa chấn thương`, `Gỡ thẻ`, `+100M Ngân sách`, custom `Presets`).
- **Original Values Vault & Smart Auto-Freeze**:
  - Save-isolated (`saveGuid`) automatic original value capture with 1-click single/entity/all restore & JSON backup export.
  - Attribute Freeze with **`↑ Chỉ chặn giảm` (`allowIncreaseOnly`)** growth-floor mode (plus native FM27 C++ `PersonFreezeAttributes`).
- **22 Native 1-Click & Canonical Career Actions**: Heal injuries, clear bans/unhappiness, team morale/cohesion/tactics, resolve group unhappiness & player concerns, cancel future transfers, recall from loan, retirement persuasion, work permits, coaching/leadership/language courses, Quick Save, Instant Result, and Holiday controls.
- **Pure No-Border Tonal UI**: Obsidian Dark & Porcelain Light themes with 4 accent palettes and native OS window controls.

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
