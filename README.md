# FM27 Studio `v7.3.5`

**Trợ lý toàn diện, trình chỉnh sửa thời gian thực (In-Game Editor), Genie Scout quét 127,000+ nhân sự & Trung tâm Auto-Sim** dành riêng cho **Football Manager 27** trên Windows.

> **Giao diện 100% tiếng Việt** · **Tốc độ RAM Turbo (< 1 giây)** · **An toàn tuyệt đối cho file save** (có chế độ Chỉ Đọc, Kho lưu giá trị gốc để hoàn tác 1 chạm, và tự khóa ghi khi đổi save).

![FM27 Studio v7.3.3 — Bảng điều khiển Tổng quan & Bác sĩ CLB (Obsidian Dark)](docs/screenshots/club-audit-dashboard.png)

---

## Hướng dẫn cài đặt nhanh (Chỉ 4 bước — Không cần biết kỹ thuật!)

> **Cần chuẩn bị:** Máy tính **Windows 10 / Windows 11 (64-bit)** đã cài sẵn game **Football Manager 27**.

### Bước 1: Tải 2 file của bản mới nhất
Vào trang **[GitHub Releases mới nhất](https://github.com/nguyentung164/fm27-studio/releases/latest)**, kéo xuống phần **Assets** và tải về **2 file**:
1. **`FM27.Studio_7.3.5_x64-setup.exe`** — Bộ cài ứng dụng FM27 Studio.
2. **`FM27StudioBridge.dll`** — File "cầu nối" giúp ứng dụng đọc & sửa dữ liệu trong game.

---

### Bước 2: Cài BepInEx 6 vào thư mục game FM27 *(Chỉ làm 1 lần duy nhất)*
*Nếu máy bạn đã cài sẵn **BepInEx 6 (`Unity.IL2CPP` x64)** rồi thì **bỏ qua Bước 2**, sang thẳng Bước 3!*

1. Mở thư mục cài game **Football Manager 27** (nơi có file **`fm.exe`**).
2. Tải bản **BepInEx 6 (`BepInEx-Unity.IL2CPP-win-x64`)** và giải nén toàn bộ vào thẳng thư mục chứa `fm.exe`.
3. **Mở game FM27 lên 1 lần** (chờ vào tới màn hình chính) rồi **tắt game đi**.
   - Việc này giúp BepInEx tự động tạo sẵn thư mục **`BepInEx\plugins`** bên trong thư mục game.

---

### Bước 3: Chép file cầu nối `FM27StudioBridge.dll` vào game
1. **Nhớ tắt hẳn game FM27 trước khi chép file** (nếu game đang mở Windows sẽ không cho chép đè).
2. Vào thư mục game FM27 → mở thư mục **`BepInEx`** → mở tiếp **`plugins`**.
3. Tạo một thư mục mới đặt tên đúng là: **`FM27StudioBridge`** *(nếu đã có rồi thì mở ra)*.
4. Chép file **`FM27StudioBridge.dll`** vừa tải ở Bước 1 thả vào trong đó.

Đường dẫn cuối cùng trông giống như sau:
```text
<Thư mục game Football Manager 27>\BepInEx\plugins\FM27StudioBridge\FM27StudioBridge.dll
```

---

### Bước 4: Cài và mở FM27 Studio
1. Nhấp đúp file **`FM27.Studio_7.3.5_x64-setup.exe`** → bấm **Next** cho tới khi cài xong.
   - *(Nếu Windows hiện bảng xanh "Windows protected your PC", bấm **More info / Thông tin thêm** → **Run anyway / Vẫn chạy** — ứng dụng hoàn toàn chạy cục bộ trên máy bạn, không gửi dữ liệu ra ngoài).*
2. **Mở game Football Manager 27** và **nạp file save** của bạn.
3. **Mở ứng dụng FM27 Studio** từ Desktop hoặc Start Menu.
4. Nhìn lên thanh thông tin CLB thấy chấm xanh **`Live C++ v7.3.5 · Đọc nhanh`** là đã kết nối thành công — dùng được ngay!

---

### Cách cập nhật khi có phiên bản mới (30 giây)

Nếu app đã hỗ trợ cập nhật trong app, mở **Menu tùy chọn → Hệ thống & Chẩn đoán → Kiểm tra cập nhật**, rồi bấm **Cập nhật ngay** khi có bản mới. Dùng **Mở GitHub Releases** để tải Bridge DLL cùng phiên bản.

Với các bản cũ, cập nhật thủ công theo các bước sau.

1. **Tắt game FM27** và **tắt FM27 Studio**.
2. Tải 2 file mới nhất ở trang [Releases](https://github.com/nguyentung164/fm27-studio/releases/latest).
3. Chép đè file **`FM27StudioBridge.dll`** vào lại thư mục `BepInEx\plugins\FM27StudioBridge\`.
4. Chạy file **`FM27.Studio_x.x.x_x64-setup.exe`** để cài đè bản mới.
   - *Toàn bộ Kho lưu gốc (Vault), danh sách Đóng băng (Freeze), Shortlist và cài đặt cá nhân của bạn đều được giữ nguyên.*

---

## Mẹo hay & Hỏi đáp nhanh (FAQ)

<details>
<summary><b>1. Làm sao tắt cái cửa sổ dòng lệnh đen (Console) của BepInEx mỗi khi mở game?</b></summary>

1. Vào thư mục `<Thư mục game FM27>\BepInEx\config\`.
2. Mở file **`BepInEx.cfg`** bằng Notepad.
3. Bấm `Ctrl + F`, tìm dòng `[Logging.Console]` rồi sửa `Enabled = true` thành:
   ```ini
   [Logging.Console]
   Enabled = false
   ```
4. Bấm `Ctrl + S` để lưu lại. Từ lần mở game sau sẽ không còn hiện cửa sổ đen nữa!

</details>

<details>
<summary><b>2. Muốn hiện mặt cầu thủ / Logo từ Facepack riêng thì làm thế nào?</b></summary>

- Mặc định FM27 Studio **tự động đọc sẵn 19,569+ ảnh bản quyền** từ bộ cài FM27 (không cần tải thêm gì).
- Nếu bạn cài game ở ổ lạ hoặc có bộ Facepack/Logopack riêng (`graphics/config.xml`):
  1. Bấm biểu tượng **Menu (`⋮⋮` góc trên cùng bên phải)** trong FM27 Studio.
  2. Chọn **Kho ảnh FM27 & Facepack**.
  3. Chọn thư mục cài game `Football Manager 27` hoặc thư mục `graphics` của bạn → bấm **Lưu & Quét lại** (ảnh hiện ngay lập tức, không cần khởi động lại app).

</details>

<details>
<summary><b>3. Mở app lên nhưng báo "Chưa kết nối" hoặc "Sai phiên bản Bridge"?</b></summary>

- **Báo "Chưa kết nối"**: Kiểm tra xem bạn đã **mở game FM27 và vào hẳn trong file save** chưa (ở ngoài menu chính của game app chưa đọc được save). Ngoài ra kiểm tra lại Bước 3 xem file `FM27StudioBridge.dll` đã nằm đúng trong `BepInEx\plugins\FM27StudioBridge\` chưa.
- **Báo "Sai phiên bản Bridge"**: Bạn mới cài đè file `.exe` nhưng **quên chép đè file `FM27StudioBridge.dll`** mới vào thư mục game (hoặc chép lúc game đang mở nên game chưa nạp bản mới). Hãy tắt game, chép lại `FM27StudioBridge.dll` rồi mở game lại.

</details>

<details>
<summary><b>4. Tại sao bấm sửa chỉ số / tiền mà app báo bị khóa không cho ghi?</b></summary>

- Kiểm tra góc trên cùng bên phải xem bạn có đang bật **Chế độ Chỉ Đọc (Read-Only Lock)** màu vàng không — chỉ cần bấm vào menu góc phải để tắt đi là sửa bình thường.
- Mọi thao tác chỉnh sửa đều chỉ chạy cục bộ trên máy bạn (`127.0.0.1:27027`), không cần mở mạng hay tường lửa.

</details>

<details>
<summary><b>5. Muốn đổi font tiếng Việt đẹp hơn trong game FM27?</b></summary>

- Repo đi kèm plugin tùy chọn **`FM27FontSwitcher.dll` (`v3.2.0`)** — bấm phím **`F8`** ngay trong game để đổi 7 bộ font tiếng Việt gọn đẹp, màu nhấn, nền kính mờ và hình nền sân vận động. Xem hướng dẫn riêng tại [font-switcher/README.md](font-switcher/README.md).

</details>

---

## Hình ảnh thực tế (v7.3.3)

| Khen thưởng & Nhắc nhở Tập luyện Hàng loạt 1 chạm (Native FM27) | Training & Mentoring Studio Pro (Lịch tuần & 4 Nhóm tập) |
| :---: | :---: |
| ![Khen thưởng & Nhắc nhở Tập luyện Hàng loạt](docs/screenshots/training-praise-warn.png) | ![Training & Mentoring Studio Pro](docs/screenshots/training-pro-suite.png) |

| Trung tâm Auto-Sim (Chạy ngày tự động & Xử lý hộp thư ưu tiên) | Chiến thuật & Best XI (Thuật toán Hungarian + Đẩy thẳng vào FM27) |
| :---: | :---: |
| ![Trung tâm Auto-Sim](docs/screenshots/autosim-console.png) | ![Chiến thuật & Best XI](docs/screenshots/tactics-best-xi.png) |

| Quản lý Đội hình đa tuyến (Đội 1 / U21 / U18 · Meta Score · Peak CA) | Phòng thay đồ & Quản trị CLB (Chỉ số ẩn Live · Canh gác Lời hứa) |
| :---: | :---: |
| ![Quản lý Đội hình đa tuyến](docs/screenshots/squad-multi-team.png) | ![Phòng thay đồ & Quản trị CLB](docs/screenshots/dynamics-governance.png) |

| Soi đối thủ (Dự đoán Best XI, Điểm yếu Pressing & Thẻ phạt) | Radar Tài chính, Quỹ lương & Sửa trực tiếp Ngân sách CLB |
| :---: | :---: |
| ![Soi đối thủ](docs/screenshots/opposition-scout-dark.png) | ![Radar Tài chính & Quỹ lương](docs/screenshots/finances-radar.png) |

| Genie Scout — Quét nhanh 127,080+ nhân sự (< 1s · Giao diện Sáng) |
| :---: |
| ![Genie Scout Wonderkids Porcelain Light Mode](docs/screenshots/genie-scout-light.png) |

---

## Điểm nổi bật trên dòng v7.3 (`v7.3.0` → `v7.3.5`)

- **Cập nhật trong app trên Windows (`v7.3.5`)**:
  - Kiểm tra bản mới từ menu tùy chọn, theo dõi tiến độ tải và xác minh chữ ký bộ cài trước khi cập nhật. Bridge DLL tải riêng từ trang bản phát hành.
- **Menu chuột phải cho cầu thủ và nhân sự (`v7.3.4`)**:
  - Mở hồ sơ và dùng các thao tác phù hợp như thêm vào Shortlist hoặc giao tuyển trạch ngay từ bảng. Các màn hình hỗ trợ chọn nhiều dòng có thể áp dụng thao tác cho cả nhóm.
- **Tập luyện & Khen/Nhắc hàng loạt 1 chạm (`TrainingPro`)**:
  - Tự động mở phiên hội thoại gốc trong nhân C++ của FM27 để **Khen thưởng (`≥ 8.0`)** hoặc **Nhắc nhở (`≤ 6.5`)** hàng loạt mà không cần Alt+Tab vào game.
  - Bảo vệ nhiều lượt thông minh: khi nhắc nhở cầu thủ tuyệt đối né lựa chọn *"Đề xuất mục tiêu"* để không phát sinh lời hứa ngoài ý muốn; giao diện 2 thẻ Khen/Nhắc 3 vùng cân đối, hiện tiến độ trực tiếp và bỏ qua cầu thủ đang cooldown.
- **Trung tâm Auto-Sim & Tự động hóa Mùa giải**:
  - 4 chế độ chạy nhanh (*Tới trận & Đấu nhanh*, *Mùa giải Thông minh*, *Xuyên suốt Không kẹt*, *Go on Holiday Native*).
  - Tự xử lý thông minh các hộp thư bắt buộc (gửi trợ lý họp báo, từ chối/hoãn đề nghị chuyển nhượng, gia hạn hợp đồng, áp dụng Backroom Advice, chọn đội trưởng) bằng chính nút phản hồi gốc trong FM27 — dừng đúng lúc khi gặp sự kiện quan trọng.
- **Bác sĩ CLB & Án treo giò chính xác 1-1 (`v7.3.3`)**:
  - Đọc chính xác án treo giò **đang hiệu lực** (`BansOverview` / `BanIsActive`) thay vì tổng thẻ phạt lịch sử cả mùa; hiển thị thông báo rõ nghĩa khi cầu thủ/đội không có chấn thương, án phạt hay bất mãn cần xóa.
- **Bộ công cụ Pro toàn diện**:
  - **Genie Scout & Săn Hàng Hời / Release Clause Scanner**: Quét toàn bộ **127,000+ nhân sự** trong RAM dưới 1 giây, lọc Wonderkid U21, điều khoản giải phóng ẩn, hết hợp đồng, tìm truyền nhân (*Similar Players*).
  - **Chiến thuật & Best XI**: Tự chấm 47 chỉ số thực tế, gán đội hình tối ưu bằng thuật toán Hungarian, phân tích ăn ý, phạt góc/đá phạt và đẩy thẳng vào FM27.
  - **Trình sửa thời gian thực + Mass Edit + Kho gốc (Vault) + Đóng băng thông minh (Auto-Freeze)**: Chỉnh Cầu thủ, HLV, CLB, Giải đấu, Quốc gia, Chuyển nhượng/Cho mượn/Đổi cầu thủ, sửa hàng loạt tức thì (< 50ms) kèm nút hoàn tác 1 chạm.
  - **An toàn tối đa (Fortress Safety)**: Khóa Chỉ Đọc toàn app, công tắc tắt ghi RAM trực tiếp, chặn tràn số tiền `Int32` (tránh lỗi vỡ nợ âm tiền), bảo vệ `expectedSaveGuid` chống ghi nhầm khi đổi save, và tự ngưng Auto-Freeze khi đang vào trận đấu.
  - **Giao diện Obsidian Dark & Porcelain Light**: Hỗ trợ 2 chế độ Sáng/Tối, đổi màu nhấn, Mini Floating Matchday HUD (`Ctrl+Shift+H`), Scout Overlay (`Ctrl+Shift+O`) và phím tắt tìm kiếm nhanh (`Ctrl+K`).

---

## Dành cho lập trình viên (Tự build từ mã nguồn)

<details>
<summary><b>Mở xem Kiến trúc dự án, Yêu cầu công cụ & Lệnh Build / Test</b></summary>

### Kiến trúc mã nguồn
```text
fm27-studio/
├── bridge/                      # BepInEx 6 IL2CPP C# Bridge (FM27StudioBridge v7.3.5)
│   ├── Plugin.cs                # Core IL2CPP bindings, NativeReadConcurrencyGate, ActiveBan & HTTP API (:27027)
│   ├── Modules/                 # HybridRamEngine, RamTurboScanner, AutoSim, TrainingPro, Tactics,
│   │                            # Dynamics, Finances, Fixtures, AuditAndOpposition, Bargains, DataHub,
│   │                            # LiveMatch, RosterAndStatus, HttpServer, Image...
│   ├── tests/BridgeTests.cs     # 2,375 C# unit & regression tests (/warn:4 /warnaserror+)
│   ├── build.ps1                # Compile & optional atomic -Deploy
│   └── test.ps1                 # Compile & run BridgeTests in isolation
├── app/                         # Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS v4
│   ├── src/                     # Code-split views, hooks, analytics & 797 Vitest tests (68 suites)
│   └── src-tauri/               # Rust HTTP/1.1 Keep-Alive pool, UnityFS BC7/Crunch image decoder (fmimg://),
│                                # Single Instance guard & 46 Rust unit tests
├── font-switcher/               # Optional BepInEx 6 In-Game Font & UI Customizer (v3.2.0)
├── scripts/
│   ├── check-versions.ps1       # Verifies SemVer sync across 6 declarations
│   └── build-release.ps1        # End-to-end test, build & NSIS installer pipeline
└── docs/screenshots/            # Live v7.3.3 UI showcase screenshots
```

### Yêu cầu môi trường build
- **Node.js `>= 20`** & `npm`
- **Rust Toolchain** (`rustup` + `cargo`, Edition 2021)
- **Visual Studio 2022 Build Tools** (Desktop development with C++ & Roslyn `csc.exe`)
- **.NET 6.0+ / 8.0 Runtime** (để chạy `BridgeTests`)
- Bộ cài **Football Manager 27** đã cài BepInEx 6 (có `dotnet\`, `BepInEx\core\`, `BepInEx\interop\`).

### Lệnh kiểm thử & đóng gói (Tổng cộng `3,213` bài test tự động)
```powershell
# 1. Chạy toàn bộ pipeline kiểm định (Version Sync + 2,375 Bridge C# + 797 Vitest + 46 Rust)
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-release.ps1

# 2. Kiểm định + đóng gói bộ cài Windows NSIS (.exe)
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-release.ps1 -Bundle

# 3. Biên dịch & chép Bridge trực tiếp vào game (tắt fm.exe trước)
pwsh -NoProfile -ExecutionPolicy Bypass -File .\bridge\build.ps1 -Deploy

# 4. Chỉ định thư mục FM27 tùy chỉnh nếu cài ở ổ khác:
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-release.ps1 -FmRoot "D:\Games\Football Manager 27"
```

> **Lưu ý khi build Desktop App:** Luôn build qua `scripts\build-release.ps1 -Bundle` hoặc `npx tauri build` (không dùng `cargo build --release` trực tiếp vì sẽ thiếu feature `custom-protocol` để nhúng `dist/`).

### Đóng gói bản phát hành có cập nhật trong app

Chạy pipeline trên Windows x64 với khóa ký Tauri khớp khóa công khai trong `app/src-tauri/tauri.conf.json`.

```powershell
pwsh -NoProfile -File .\scripts\build-release.ps1 -Bundle -Updater
```

Pipeline dùng `TAURI_SIGNING_PRIVATE_KEY` và `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` từ môi trường nếu đã cấu hình khóa. Trên máy phát hành, có thể lưu `fm27studio.key` và mật khẩu dạng `SecureString` xuất bằng `Export-Clixml` trong `%LOCALAPPDATA%\FM27 Studio\release-signing` với tên `password.xml`. Tệp mật khẩu chỉ giải mã được bằng tài khoản Windows đã tạo nó trên máy đó. Lưu khóa riêng bên ngoài repo.

Tải cả ba tệp từ `app/src-tauri/target/release/github-v<version>/` vào GitHub Release có tag `v<version>` trước khi công bố.

- `FM27.Studio_<version>_x64-setup.exe`
- `FM27StudioBridge.dll`
- `latest.json`

App kiểm tra bản mới từ `latest.json` của bản phát hành mới nhất và xác minh chữ ký của bộ cài trước khi chạy. Người dùng bản cũ cài thủ công một lần để nhận tính năng này. Bridge DLL vẫn được cập nhật riêng trong thư mục game.

</details>
