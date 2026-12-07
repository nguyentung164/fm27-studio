# FM27 UI & Font Customizer (`FM27FontSwitcher v3.2.0`)

Plugin BepInEx 6 (Unity.IL2CPP) giúp **đổi font chữ tiếng Việt sắc nét**, tùy biến **màu nhấn (Accent)**, **nền giao diện / hình nền tùy chỉnh**, **kiểu thẻ kính mờ (Glass/Translucent)**, **độ bo góc**, **mật độ thẻ & bảng** và **tốc độ hiệu ứng UI (Fast UI)** trực tiếp ngay bên trong **Football Manager 27** — không cần khởi động lại game.

---

## Tính năng chính

- **Đổi Font In-Game (hỗ trợ 100% dấu tiếng Việt & ký hiệu tiền tệ `£€¥`)**:
  - Hỗ trợ tách riêng Font nội dung (`body_font`) và Font tiêu đề (`heading_font`), tùy chỉnh cỡ chữ toàn game (`font_scale` `0.85..1.20` đồng bộ trực tiếp vào native TextCore), độ đậm (`weight_boost` dịch chuyển trực tiếp giữa các file nét tĩnh `400→500→600→700`), khoảng cách chữ (`letter_spacing`) và chiều cao dòng (`line_height`).
  - **7 bộ font Semi-Condensed đi kèm sẵn** (đủ 4 file nét tĩnh `400 / 500 / 600 / 700`, tỷ lệ khoảng cách chữ đồng đều tương đương `Barlow Semi Condensed` để không bể cột hay tràn chữ bảng biểu):
    1. **Barlow Semi Condensed** — chuẩn thể thao gọn sắc nét, cân đối nhất.
    2. **Archivo Narrow** — grotesque thể thao hiện đại, tỷ lệ chữ gần như trùng khớp `Barlow Semi Condensed` (`-0.6%`).
    3. **Encode Sans Condensed** — neo-grotesque sạch thoáng (`+2.1%`), số liệu bảng biểu cực dễ đọc.
    4. **Cabin Condensed** — humanist sans mềm mắt (`-1.0%`), đọc tin tức dài không mỏi mắt.
    5. **Cuprum** — grotesk thanh gọn kiểu tạp chí bóng đá châu Âu (`-0.2%`).
    6. **Roboto Condensed** — kinh điển chuẩn giao diện bóng đá (`+5.2%`), sắc nét ở mọi độ phân giải.
    7. **Asap Condensed** — bo nhẹ hiện đại (`-4.5%`), đồng bộ đều giữa chữ hoa, chữ thường và số.
- **Tùy biến giao diện FM27 trực tiếp** *(hoạt động ổn định kể cả trên `Jonukas Skin Enhanced`)*:
  - **Màu nhấn (`accent_id`)**: `default`, `blue`, `red`, `emerald`, `gold`, `violet`, `silver` — ghi đè toàn bộ biến `:root` lẫn nút chính, tab chọn, thẻ lọc, chọn dòng bảng và thanh tiến độ.
  - **Chế độ nền (`bg_mode`)**: `default`, `oled`, `charcoal`, `midnight`, hoặc ảnh nền tùy chỉnh (`img:<tên_file>` kèm độ sáng `bg_dim` `35%..90%` — đi kèm sẵn 2 ảnh nền trong `backgrounds/`).
  - **Kiểu thẻ & Bo góc (`card_style` / `card_radius`)**: `default`, `solid`, `glass`, `translucent` & `sharp`, `medium`, `rounded`.
  - **Độ sáng chữ phụ (`text_contrast`)**, **Độ gọn thẻ & bảng (`table_density`)**, **Fast UI (`fast_ui`)** và **Màu 5 tuyến Chiến thuật (`tactics_palette`)**.
- **Menu cài đặt ngay trong game**:
  - Mở nhanh bằng phím tắt **`F8`** (tùy đổi sang `F6`, `F7`, `F8`, `F12` hoặc tắt `None`) hoặc bấm nút **`Aa`** trên **topbar** (tự đồng bộ giao diện menu F10 nếu có cài `JonukasSkinEnhanced`).

---

## Yêu cầu hệ thống

- **Football Manager 27 (64-bit)** đã cài **BepInEx 6 (`Unity.IL2CPP` x64)** (đã chạy game ít nhất 1 lần để có `BepInEx\interop\`).
- Nếu tự biên dịch từ mã nguồn: cần **Visual Studio 2022 Build Tools** (có Roslyn `csc.exe`).

---

## Cài đặt & Deploy nhanh

### Cách 1: Build & Deploy tự động bằng PowerShell (Khuyến nghị)
Đóng **Football Manager 27** (`fm.exe`) trước khi deploy, sau đó chạy từ thư mục gốc repo `fm27-studio`:

```powershell
powershell -ExecutionPolicy Bypass -File .\font-switcher\build.ps1 -Deploy
```

Nếu FM27 cài ở đường dẫn khác mặc định (`B:\_AntiDenuvo\Football Manager 27`), truyền thêm `-FmRoot`:

```powershell
powershell -ExecutionPolicy Bypass -File .\font-switcher\build.ps1 -Deploy -FmRoot "D:\Games\Football Manager 27"
```

Script sẽ tự động:
1. Biên dịch `FM27FontSwitcher.cs` → `font-switcher\bin\FM27FontSwitcher.dll`.
2. Sao lưu bản cũ (`.prev.bak`) và chép `FM27FontSwitcher.dll` vào `<FM27>\BepInEx\plugins\FM27FontSwitcher\`.
3. Đồng bộ thư mục `fonts\` và `backgrounds\` (không xóa các font/ảnh bạn tự thêm và không ghi đè `settings.cfg` hiện có).

### Cách 2: Chỉ biên dịch (không cần tắt game)
```powershell
powershell -ExecutionPolicy Bypass -File .\font-switcher\build.ps1
```
File biên dịch nằm tại `font-switcher\bin\FM27FontSwitcher.dll`.

---

## Thêm Font hoặc Hình nền tùy chỉnh

### Thêm Font tiếng Việt mới
1. Tạo thư mục con mới trong `<FM27>\BepInEx\plugins\FM27FontSwitcher\fonts\<id-font>\` (ví dụ `be-vietnam-pro`).
2. Đặt các file `.ttf` theo độ đậm nét vào trong: `400.ttf` (Regular), `500.ttf` (Medium), `600.ttf` (SemiBold), `700.ttf` (Bold) *(tối thiểu cần `400.ttf` và `700.ttf`)*.
3. Tạo file `preset.txt` mô tả hiển thị trong menu:
   ```ini
   order=5
   name=Be Vietnam Pro
   desc=Font hiện đại siêu rõ nét cho tiếng Việt
   ```
4. Mở lại game và bấm **`F8`** để chọn font mới.

### Thêm Hình nền mới
- Chép file `.jpg` hoặc `.png` vào `<FM27>\BepInEx\plugins\FM27FontSwitcher\backgrounds\`.
- Vào game bấm **`F8`** → mục **Hình nền** sẽ tự nhận diện file mới kèm thanh chỉnh độ tối (`bg_dim`).

---

## Tham khảo tệp cấu hình `settings.cfg`

Tệp mẫu nằm tại [settings.example.cfg](settings.example.cfg). Khi chạy game, cấu hình người dùng được lưu tại `<FM27>\BepInEx\plugins\FM27FontSwitcher\settings.cfg`:

```ini
# FM27 UI & Font Customizer v3.2.0 settings
body_font=barlow-semi-condensed
heading_font=barlow-semi-condensed
split_fonts=false
font_scale=1.00
weight_boost=1
letter_spacing=-0.5
line_height=1.00
accent_id=red
bg_mode=default
bg_dim=55
card_style=glass
card_radius=default
text_contrast=2
table_density=1
fast_ui=1
tactics_palette=default
show_topbar_button=true
topbar_icon_size=18
sync_jonukas_menu=true
hotkey=F8
panel_x=-1.0
panel_y=-1.0
```
