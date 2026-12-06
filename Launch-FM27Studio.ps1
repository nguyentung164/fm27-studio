$candidates = @(
    (Join-Path $PSScriptRoot "FM27 Studio.exe"),
    (Join-Path $PSScriptRoot "app\src-tauri\target\release\fm27-studio.exe")
)

$exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) {
    Write-Host "Chua tim thay FM27 Studio.exe. Hay build bang 'cd app; npx tauri build --no-bundle'." -ForegroundColor Red
    exit 1
}

Start-Process -FilePath $exe
