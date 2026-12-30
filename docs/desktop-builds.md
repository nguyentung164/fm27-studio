# Build desktop trên GitHub Actions

Sau khi workflow có trên nhánh mặc định, mở **Actions → Desktop builds → Run workflow** và chọn nhánh cần build.

| Hệ điều hành | Kiến trúc | Gói cài đặt |
|---|---|---|
| Windows | x64 | NSIS .exe, .msi |
| macOS **(Experimental)** | Apple Silicon và Intel | .dmg riêng cho mỗi kiến trúc |
| Linux **(Experimental)** | x64 | .AppImage, .deb |

Mặc định, tải các gói thử nghiệm ở **Artifacts** của lần chạy. Các gói này không kèm Bridge, không ký và không thay đổi GitHub Releases.

## Tạo bản cập nhật có chữ ký

1. Tạo GitHub Release nháp với tag khớp phiên bản ứng dụng, ví dụ v7.3.6. Build Bridge trên Windows có FM27 và BepInEx, rồi đính kèm FM27StudioBridge.dll cùng phiên bản vào bản nháp. Workflow tìm trong 100 release gần nhất.
2. Trong **Settings → Secrets and variables → Actions**, đặt TAURI_SIGNING_PRIVATE_KEY bằng nội dung khóa riêng khớp pubkey trong cấu hình Tauri và TAURI_SIGNING_PRIVATE_KEY_PASSWORD bằng mật khẩu khóa. Chỉ chạy trên mã nguồn tin cậy.
3. Chọn **Sign updates and upload to an existing draft release**. Các job chạy lần lượt để cập nhật chung latest.json. Cả ba hệ điều hành đều nhúng DLL vào bộ cài. macOS có thêm gói .app.tar.gz dùng cho cập nhật.
4. Chờ cả bốn job thành công. Kiểm tra các gói, chữ ký .sig và URL trong latest.json trước khi tự xuất bản. Nếu có job lỗi, bản nháp có thể mới chứa một phần tệp.

Chữ ký Tauri dùng để xác thực bản cập nhật. Workflow chưa ký Authenticode hay công chứng ứng dụng với Apple. Tự động cài BepInEx, mở game và cập nhật trong ứng dụng hiện chỉ hỗ trợ Windows.

## Thử Bridge trên macOS và Linux

Đóng game trước khi cài. Dùng Bridge build từ cùng mã nguồn với Studio để nhận kết nối từ WebKit. Xem [hướng dẫn BepInEx cho Unity IL2CPP](https://docs.bepinex.dev/master/articles/user_guide/installation/unity_il2cpp.html).

| Môi trường game | Chuẩn bị thủ công |
|---|---|
| Linux chạy FM27 Windows qua Steam Proton | Cài BepInEx 6 Unity.IL2CPP Windows x64 cạnh `fm.exe`. Đặt tùy chọn khởi chạy Steam thành `WINEDLLOVERRIDES="winhttp=n,b" %command%` nếu chưa cấu hình loader. |
| macOS chạy FM27 x64 | Cài BepInEx 6 Unity.IL2CPP macOS x64 cạnh `.app`. Cấu hình `executable_name` trong `run_bepinex.sh` theo đúng tên gói ứng dụng và khởi chạy qua script của BepInEx. Bản Studio ARM64 không đảm bảo tương thích với game ARM64. |

1. Khởi chạy game một lần qua BepInEx, kiểm tra log trong thư mục BepInEx và thoát game.
2. Mở Studio. Nếu không tìm thấy Steam, chọn thư mục chứa `fm.exe` hoặc `.app` rồi bấm **Kiểm tra lại BepInEx**. Có thể đặt biến môi trường `FM27_GAME_DIR` trỏ tới thư mục đó.
3. Với bộ cài có DLL, kiểm tra Studio đã đồng bộ vào `BepInEx/plugins/FM27StudioBridge/FM27StudioBridge.dll`. Với bản thử không kèm DLL, chép tệp cùng phiên bản vào đường dẫn này.
4. Mở lại game qua loader, kiểm tra `BepInEx/FM27StudioBridge.log` và trạng thái kết nối trong Studio. Thử đọc dữ liệu trên bản sao save trước khi chỉnh sửa.

Đây là hỗ trợ thử nghiệm. DLL được biên dịch bằng interop của game trên Windows. Cần kiểm tra khả năng nạp với interop của từng bản game macOS. Khi chạy native macOS, Bridge tắt RAM Turbo và các chức năng cần địa chỉ bộ nhớ Windows. Các tính năng dùng API của game còn phụ thuộc vào interop tương thích.
