# FM27 Studio

Real-time In-Game Editor & Genie Scout desktop suite for **Football Manager 27**, built with **Tauri v2 (Rust)**, **React 19 + TypeScript + Tailwind CSS v4**, and a **BepInEx 6 IL2CPP C# Bridge** (`127.0.0.1:27027`).

## Architecture

```text
fm27-studio/
├── bridge/                  # BepInEx 6 IL2CPP plugin (FM27StudioBridge v3.0.1)
│   ├── Plugin.cs            # Live IL2CPP bindings, HTTP API on 127.0.0.1:27027
│   └── build.ps1            # Compile (/warn:4 /warnaserror+) & atomic -Deploy
├── app/                     # Tauri v2 + React 19 + Tailwind CSS v4 desktop app
│   ├── src/                 # Frontend views, FieldMeta, Presets, Vault, Freeze
│   └── src-tauri/           # Rust HTTP/1.1 client, async atomic storage & window shell
└── Launch-FM27Studio.ps1    # Quick desktop launcher
```

## Key Features (v3.0.1)

- **Real-Time Entity Editor**: Edit Players, Goalkeepers, Staff, Clubs, Competitions, Nations, and National Teams (`NationalTeamContainer`) with Batch Mode (`Ctrl+S` / `Ctrl+Z` multi-step undo) and debounced Instant Mode.
- **Native Engine Field Types**:
  - `GameDate` Date Picker (Date of Birth, Contract Expiry, Join Date) with quick year-shift chips and in-game `gameDate` age calculation.
  - `Color32` + `RgbRed/Green/Blue` dual-write Color Picker for Club, Kit, Stadium Seat, and Competition colors.
  - Lazy-loaded searchable Enum Dropdowns (`/api/field/meta`) & Optional field toggles.
  - Interactive 2D Pitch Position & Preferred Foot visualizer + live CA/Role balance advisor.
- **Multi-Squad & Club Staff Directory**: Switch between First Team, U21/Reserves, U18/Youth, Loaned Out, Youth Candidates, and Club Staff & Board — plus Mass Squad Editor.
- **Global C++ Engine Search & Genie Scout**: Instant global search (`game.Search`) via Database and `Ctrl+K` Spotlight, plus Wonderkid / Free Agent / Hidden Attribute scout filtering and live ~230-nation DB mapping (`/api/nations`).
- **Original Values Vault & Auto-Freeze**: Automatic save-isolated (`saveGuid`) original value capture with 1-click single/entity/all restore, native JSON export, and auto-enforced attribute Freeze rules.
- **1-Click Native Actions & Transfers**: Direct Move/Loan to any club (`IGEMovePerson`), single-player & team injury heal, native FM27 attribute freeze (`PersonFreezeAttributes`), captaincy, nickname change, quick save, Instant Result, and holiday controls.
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
