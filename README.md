# FM27 Studio `v7.4.0`

[![Giấy phép sử dụng cá nhân](https://img.shields.io/badge/license-Personal%20Use%20Only-blue)](LICENSE.vi.md)

**© 2026 Tung Nguyen.** Bạn được dùng miễn phí cho mục đích cá nhân, phi thương mại, đọc mã để học tập và chia sẻ [liên kết tải chính thức](https://github.com/nguyentung164/fm27-studio/releases/latest). Cần được tác giả đồng ý trước bằng văn bản để chỉnh sửa, phân phối lại, thương mại hóa hoặc dùng mã nguồn làm công cụ khác, kể cả công cụ miễn phí.

Xem [giấy phép tiếng Việt](LICENSE.vi.md) và [bản gốc tiếng Anh](LICENSE), bao gồm ngoại lệ theo luật, điều khoản GitHub và quyền của bên thứ ba.

**Trợ lý toàn diện, trình chỉnh sửa thời gian thực (In-Game Editor), Genie Scout quét 127,000+ nhân sự & Trung tâm Auto-Sim** dành riêng cho **Football Manager 27** (hỗ trợ chính thức **Windows**, thử nghiệm **macOS & Linux/Proton**).

> **Giao diện 100% tiếng Việt** · **Tốc độ RAM Turbo (< 1 giây)** · **An toàn tuyệt đối cho file save** (có chế độ Chỉ Đọc, Kho lưu giá trị gốc để hoàn tác 1 chạm, và tự khóa ghi khi đổi save).

![FM27 Studio v7.3.3 — Bảng điều khiển Tổng quan & Bác sĩ CLB (Obsidian Dark)](docs/screenshots/club-audit-dashboard.png)

---

## Chọn đúng bản cài cho máy của bạn (Windows · macOS · Linux)

Vào trang **[GitHub Releases mới nhất](https://github.com/nguyentung164/fm27-studio/releases/latest)** và chọn **đúng 1 file bộ cài** theo hệ điều hành của máy:

| Hệ điều hành / Máy đang dùng | File cần tải | Trạng thái & Ghi chú |
| :--- | :--- | :--- |
| **Windows 10 / 11 (64-bit)** *(Khuyên dùng)* | **`FM27.Studio_7.4.0_x64-setup.exe`** | **Ổn định, đầy đủ 100% tính năng** (gồm RAM Turbo, tự cài BepInEx 6, tự cập nhật trong app & tự đồng bộ Bridge DLL). |
| **Windows 10 / 11 (64-bit — gói MSI)** | `FM27.Studio_7.4.0_x64_en-US.msi` | Tùy chọn cài bằng Windows Installer thay cho file `.exe` ở trên. |
| **macOS — Chip Apple Silicon (M1 / M2 / M3 / M4)** | `FM27.Studio_7.4.0_aarch64.dmg` | **Thử nghiệm (Experimental).** Bridge chưa được kiểm thử trực tiếp với FM27 trên macOS; bản macOS native **không hỗ trợ RAM Turbo**. |
| **macOS — Chip Intel (đời cũ)** | `FM27.Studio_7.4.0_x64.dmg` | **Thử nghiệm (Experimental).** Dành cho máy Mac chạy CPU Intel; không hỗ trợ RAM Turbo. |
| **Linux — Ubuntu / Debian / Linux Mint / Pop!_OS** | `FM27.Studio_7.4.0_amd64.deb` | **Thử nghiệm (Experimental, chạy FM27 qua Proton).** Gói cài `.deb` chuẩn cho các bản phân phối nền Debian/Ubuntu. |
| **Linux khác & Steam Deck (SteamOS / Arch / Fedora...)** | `FM27.Studio_7.4.0_amd64.AppImage` | **Thử nghiệm (Experimental, chạy FM27 qua Proton).** Chạy trực tiếp không cần cài gói (nhớ cấp quyền `chmod +x`). |

> **Mẹo kiểm tra nhanh loại máy Mac:** Bấm biểu tượng ** (Apple)** ở góc trên cùng bên trái màn hình → **About This Mac / Giới thiệu về máy Mac này**:
> - Nếu mục **Chip** ghi `Apple M1 / M2 / M3 / M4...` → tải bản **`aarch64.dmg`**.
> - Nếu mục **Processor / Bộ xử lý** ghi `Intel...` → tải bản **`x64.dmg`**.

> **Các file KHÔNG cần tải thủ công khi cài mới:**
> - `FM27StudioBridge.dll` — đã **nhúng sẵn trong bộ cài** và tự động đồng bộ vào game (chỉ cần tải rời khi muốn chép thủ công).
> - `*.app.tar.gz`, `*.sig`, `latest.json` — dùng nội bộ cho tính năng **tự động cập nhật & xác minh chữ ký số** trong ứng dụng.

---

## Hướng dẫn cài đặt nhanh trên Windows (Chỉ 2 bước — Tự động 100%, không cần chép file!)

> **Cần chuẩn bị:** Máy tính **Windows 10 / Windows 11 (64-bit)** đã cài sẵn game **Football Manager 27**.

### Bước 1: Tải và cài đặt FM27 Studio
1. Vào trang **[GitHub Releases mới nhất](https://github.com/nguyentung164/fm27-studio/releases/latest)** và tải file **`FM27.Studio_7.4.0_x64-setup.exe`**.
2. Nhấp đúp file bộ cài → bấm **Next** cho tới khi cài xong.
   - *(Nếu Windows hiện bảng xanh "Windows protected your PC", bấm **More info / Thông tin thêm** → **Run anyway / Vẫn chạy** — ứng dụng hoàn toàn chạy cục bộ trên máy bạn).*

---

### Bước 2: Mở FM27 Studio — Tự cài BepInEx 6 & Bridge DLL chỉ với 1 chạm!
1. **Mở ứng dụng FM27 Studio** (đảm bảo game FM27 đang tắt).
2. App tự động tìm thư mục game FM27:
   - Nếu máy bạn **chưa cài BepInEx 6**: bấm nút **Cài BepInEx 6 & Bridge** ngay trên màn hình — app tự tải bản `BepInEx 6.0.0-be.791` chính thức, xác minh SHA-256, giải nén vào game và cài luôn **`FM27StudioBridge.dll`**.
   - Nếu máy bạn **đã cài sẵn BepInEx 6**: app tự động cài / đồng bộ **`FM27StudioBridge.dll`** luôn không cần bấm gì.
   - *(Nếu game cài ở ổ đĩa lạ, bấm **Chọn thư mục FM27** để trỏ tới thư mục chứa `fm.exe`).*
3. Bấm **Mở game FM27** và **nạp file save** của bạn.
   - *(Lần đầu mở game sau khi mới cài BepInEx 6 có thể mất khoảng 30–60 giây để BepInEx khởi tạo).*
4. Nhìn lên thanh thông tin CLB thấy chấm xanh **`Live C++ v7.4.0 · Đọc nhanh`** là đã kết nối thành công — dùng được ngay!

<details>
<summary><b>Cài đặt thủ công BepInEx &amp; FM27StudioBridge.dll (nếu không muốn dùng nút tự động)</b></summary>

1. Tải **BepInEx 6 (`BepInEx-Unity.IL2CPP-win-x64`)** và giải nén vào thư mục chứa `fm.exe`.
2. Tắt hẳn FM27, tải **`FM27StudioBridge.dll`** từ trang Releases và chép vào:
```text
<Thư mục game Football Manager 27>\BepInEx\plugins\FM27StudioBridge\FM27StudioBridge.dll
```
</details>

---

### Cách cập nhật khi có phiên bản mới (1 chạm — Tự động cả App & Bridge DLL!)

Từ bản **v7.3.6** trở đi, bộ cài Windows đã đính kèm sẵn **`FM27StudioBridge.dll`** cùng phiên bản và được ký chung với ứng dụng:

1. Mở **Menu tùy chọn → Hệ thống & Chẩn đoán → Kiểm tra cập nhật**, rồi bấm **Cập nhật ngay** khi có bản mới.
2. App tự tải, xác minh chữ ký, cài đặt và khởi động lại.
3. Ngay khi mở lại, app **tự động chép đè `FM27StudioBridge.dll`** vào đúng thư mục game FM27 của bạn:
   - Nếu **FM27 đang tắt**: cập nhật xong tự động 100%, không cần thao tác thêm.
   - Nếu **FM27 đang mở**: app sẽ nhắc bạn lưu & thoát game (có sẵn nút **Lưu & thoát FM27**), và **tự động cập nhật Bridge DLL ngay lập tức** khi game đóng xong.

Với các bản cũ hơn `v7.3.5`, cập nhật thủ công một lần theo các bước sau:

1. **Tắt game FM27** và **tắt FM27 Studio**.
2. Tải file bộ cài **`FM27.Studio_x.x.x_x64-setup.exe`** mới nhất ở trang [Releases](https://github.com/nguyentung164/fm27-studio/releases/latest) và chạy cài đặt (app mới sẽ tự động cập nhật luôn `FM27StudioBridge.dll` khi mở lên; file `FM27StudioBridge.dll` rời vẫn được đính kèm trên Releases cho trường hợp cần chép thủ công).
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

- **Báo "Chưa kết nối"**: Kiểm tra xem bạn đã **mở game FM27 và vào hẳn trong file save** chưa (ở ngoài menu chính của game app chưa đọc được save). Nếu chưa từng cài BepInEx/Bridge, hãy đóng FM27 rồi bấm **Cài BepInEx 6 & Bridge** ngay trên màn hình Tổng quan hoặc trong **Menu tùy chọn → Chẩn đoán kết nối & Bridge**.
- **Báo "Sai phiên bản Bridge"**: App đã có sẵn `FM27StudioBridge.dll` bản mới nhất đi kèm. Chỉ cần bấm nút **Lưu & thoát FM27 để cập nhật** (hoặc tự lưu & tắt FM27) — app sẽ tự chép đè Bridge DLL ngay khi game đóng xong, rồi bạn bấm **Mở lại FM27**.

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

## Điểm nổi bật (`v7.3.0` → `v7.4.0`)

- **Chỉnh Áo đấu CLB trực tiếp kèm Preview 2D gốc từ FM27 (`v7.4.0`)**:
  - Tab **CLB → Áo đấu** mới cho phép chỉnh đủ **6 bộ đồ thi đấu** (*Sân nhà, Sân khách, Áo thứ ba, Thủ môn nhà/khách/thứ ba*) cho bất kỳ CLB nào: **Phong cách / Kiểu áo (1–56)**, **Kiểu mặt sau áo**, **Màu nền / Tiền cảnh / Viền / Số áo** cho Áo, Quần, Tất, Chữ và Biểu tượng.
  - **Preview 2D chuẩn xác từ texture gốc của FM27**: Giải mã trực tiếp 56 mẫu áo, quần, tất + lớp đổ bóng từ bộ cài FM27, tô màu đúng 3 kênh RGB (`Red/Green/Blue`) và **ghim cố định bên trái (sticky)** để luôn nhìn thấy thay đổi theo thời gian thực ngay cả khi cuộn xuống chỉnh Quần, Tất, Chữ hay Biểu tượng.
  - **Mở khóa & Bật lại áo đấu bản quyền 1 chạm ngay tại chỗ**: Tự nhận biết trạng thái áo bản quyền của từng CLB trong FM27, cho phép tắt để dùng màu tùy chỉnh áp dụng vào trận 3D và bật lại mẫu chính thức bất kỳ lúc nào.
  - **Đồng bộ giao diện dropdown `AppSelect` toàn ứng dụng**: Loại bỏ toàn bộ `<select>` thô của trình duyệt và các hộp xổ cũ (Trình sửa, Áo đấu, Auto-Sim, Similar Players, Săn Hàng Hời, Release Clause).

- **Tự cài BepInEx 6 & Tự cập nhật đồng bộ App + Bridge DLL 1 chạm (`v7.3.6`)**:
  - Người dùng mới chỉ cần cài FM27 Studio rồi bấm **Cài BepInEx 6 & Bridge** — app tự tải gói `BepInEx 6.0.0-be.791` chính thức, xác minh SHA-256, chống zip-slip, giải nén vào game và cài luôn `FM27StudioBridge.dll`.
  - Bộ cài Windows có chữ ký nhúng sẵn `FM27StudioBridge.dll` cùng phiên bản: mỗi lần cập nhật trong app, app tự động đồng bộ luôn Bridge DLL khi FM27 đang tắt (hoặc hiện nút **Lưu & thoát FM27** và tự cập nhật ngay khoảnh khắc game đóng, rồi hiện nút **Mở lại FM27**).
- **Cập nhật có chữ ký ngay trong app (`v7.3.5`)**:
  - Kiểm tra bản mới từ **Menu tùy chọn → Hệ thống & Chẩn đoán → Kiểm tra cập nhật**, theo dõi tiến độ tải và xác minh chữ ký bộ cài trước khi tự cài và khởi động lại.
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
├── bridge/                      # BepInEx 6 IL2CPP C# Bridge (FM27StudioBridge v7.4.0)
│   ├── Plugin.cs                # Core IL2CPP bindings, NativeReadConcurrencyGate, ActiveBan & HTTP API (:27027)
│   ├── Modules/                 # HybridRamEngine, RamTurboScanner, AutoSim, TrainingPro, Tactics,
│   │                            # Dynamics, Finances, Fixtures, AuditAndOpposition, Bargains, DataHub,
│   │                            # LiveMatch, RosterAndStatus, HttpServer, Image...
│   ├── tests/BridgeTests.cs     # 2,389 C# unit & regression tests (/warn:4 /warnaserror+)
│   ├── build.ps1                # Compile & optional atomic -Deploy
│   └── test.ps1                 # Compile & run BridgeTests in isolation
├── app/                         # Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS v4
│   ├── src/                     # Code-split views, hooks, analytics & 837 Vitest tests (73 suites)
│   └── src-tauri/               # Rust HTTP/1.1 Keep-Alive pool, UnityFS BC7/Crunch image decoder (fmimg://),
│                                # BepInEx 6 & Bridge DLL auto-sync, Single Instance guard & 58 Rust unit tests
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

### Lệnh kiểm thử & đóng gói (Tổng cộng `3,284` bài test tự động)
```powershell
# 1. Chạy toàn bộ pipeline kiểm định (Version Sync + 2,389 Bridge C# + 837 Vitest + 58 Rust)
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

Thêm `-ReleaseNotesFile` (tệp Markdown UTF-8) và `-ReleaseDate` (ngày giờ ISO 8601) để hiển thị ghi chú và ngày phát hành trong dialog cập nhật.

Pipeline dùng `TAURI_SIGNING_PRIVATE_KEY` và `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` từ môi trường nếu đã cấu hình khóa. Trên máy phát hành, có thể lưu `fm27studio.key` và mật khẩu dạng `SecureString` xuất bằng `Export-Clixml` trong `%LOCALAPPDATA%\FM27 Studio\release-signing` với tên `password.xml`. Tệp mật khẩu chỉ giải mã được bằng tài khoản Windows đã tạo nó trên máy đó. Lưu khóa riêng bên ngoài repo.

Tải cả ba tệp từ `app/src-tauri/target/release/github-v<version>/` vào GitHub Release có tag `v<version>` trước khi công bố.

- `FM27.Studio_<version>_x64-setup.exe`
- `FM27StudioBridge.dll`
- `latest.json`

App kiểm tra bản mới từ `latest.json` của bản phát hành mới nhất và xác minh chữ ký của bộ cài trước khi chạy. Bộ cài NSIS cũng nhúng sẵn `FM27StudioBridge.dll` cùng phiên bản vào thư mục tài nguyên để app tự đồng bộ sang `BepInEx\plugins\FM27StudioBridge\` khi khởi động hoặc ngay sau khi FM27 đóng. File `FM27StudioBridge.dll` rời vẫn được tải lên GitHub Release để hỗ trợ chép thủ công khi cần.

</details>
