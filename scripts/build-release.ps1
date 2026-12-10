<#
.SYNOPSIS
    End-to-end release verification and build pipeline for FM27 Studio.
.DESCRIPTION
    Executes in order:
      1. scripts/check-versions.ps1
      2. bridge/test.ps1 (and bridge/build.ps1 -Deploy ONLY when -DeployBridge is passed)
      3. npm test + npm run build in app/
      4. cargo test in app/src-tauri/
      5. Optional: npx tauri build (NSIS bundle) in app/ when -Bundle is passed, reporting artifact paths.
.EXAMPLE
    pwsh -File scripts/build-release.ps1
.EXAMPLE
    pwsh -File scripts/build-release.ps1 -SkipBridge -Bundle
#>
param(
    [switch]$SkipBridge,
    [switch]$SkipFrontend,
    [switch]$SkipRust,
    [switch]$Bundle,
    [switch]$DeployBridge,
    [string]$FmRoot = "B:\_AntiDenuvo\Football Manager 27"
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$appDir = Join-Path $repoRoot "app"
$tauriDir = Join-Path $appDir "src-tauri"
$bridgeDir = Join-Path $repoRoot "bridge"

$stepResults = New-Object System.Collections.Generic.List[object]
$totalTimer = [System.Diagnostics.Stopwatch]::StartNew()

function Invoke-Step {
    param(
        [string]$Title,
        [scriptblock]$Action
    )
    Write-Host ""
    Write-Host "================================================================================" -ForegroundColor Cyan
    Write-Host "STEP: $Title" -ForegroundColor Cyan
    Write-Host "================================================================================" -ForegroundColor Cyan

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    & $Action
    $sw.Stop()

    $elapsed = "{0:N1}s" -f $sw.Elapsed.TotalSeconds
    $stepResults.Add([PSCustomObject]@{
        Step    = $Title
        Status  = "PASS"
        Elapsed = $elapsed
    })
    Write-Host "PASSED: $Title ($elapsed)" -ForegroundColor Green
}

function Add-SkippedStep {
    param([string]$Title, [string]$Reason)
    Write-Host "SKIPPED: $Title ($Reason)" -ForegroundColor DarkYellow
    $stepResults.Add([PSCustomObject]@{
        Step    = $Title
        Status  = "SKIP ($Reason)"
        Elapsed = "-"
    })
}

# 1. Version Sync Verification
Invoke-Step -Title "Version Sync Verification (scripts/check-versions.ps1)" -Action {
    $checkScript = Join-Path $PSScriptRoot "check-versions.ps1"
    if (-not (Test-Path $checkScript)) {
        throw "Version check script not found: $checkScript"
    }
    & $checkScript -RepoRoot $repoRoot
    if ($LASTEXITCODE -ne 0) {
        throw "Version synchronization check failed with exit code $LASTEXITCODE."
    }
}

# 2. C# Bridge Build & Tests (no deploy unless -DeployBridge is explicitly passed)
if ($SkipBridge) {
    Add-SkippedStep -Title "C# Bridge Build & Tests" -Reason "-SkipBridge"
    if ($DeployBridge) {
        Write-Warning "-DeployBridge was specified together with -SkipBridge; skipping bridge deploy."
    }
}
else {
    Invoke-Step -Title "C# Bridge Build & Unit Tests (bridge/test.ps1)" -Action {
        $bridgeTestScript = Join-Path $bridgeDir "test.ps1"
        if (-not (Test-Path $bridgeTestScript)) {
            throw "Bridge test script not found: $bridgeTestScript"
        }
        & $bridgeTestScript -FmRoot $FmRoot
        if ($LASTEXITCODE -ne 0) {
            throw "C# Bridge tests failed with exit code $LASTEXITCODE."
        }
    }

    if ($DeployBridge) {
        Invoke-Step -Title "C# Bridge Deploy (bridge/build.ps1 -Deploy)" -Action {
            $bridgeBuildScript = Join-Path $bridgeDir "build.ps1"
            if (-not (Test-Path $bridgeBuildScript)) {
                throw "Bridge build script not found: $bridgeBuildScript"
            }
            & $bridgeBuildScript -Deploy -FmRoot $FmRoot
            if ($LASTEXITCODE -ne 0) {
                throw "C# Bridge deploy failed with exit code $LASTEXITCODE."
            }
        }
    }
}

# 3. Frontend Tests & Production Build
if ($SkipFrontend) {
    Add-SkippedStep -Title "Frontend Tests & Vite Build" -Reason "-SkipFrontend"
}
else {
    Invoke-Step -Title "Frontend Tests & Production Build (app/)" -Action {
        Push-Location $appDir
        try {
            Write-Host "> npm test" -ForegroundColor Gray
            & npm test
            if ($LASTEXITCODE -ne 0) {
                throw "Frontend tests (npm test) failed with exit code $LASTEXITCODE."
            }

            Write-Host "> npm run build" -ForegroundColor Gray
            & npm run build
            if ($LASTEXITCODE -ne 0) {
                throw "Frontend build (npm run build) failed with exit code $LASTEXITCODE."
            }
        }
        finally {
            Pop-Location
        }
    }
}

# 4. Rust / Tauri Unit Tests
if ($SkipRust) {
    Add-SkippedStep -Title "Rust / Tauri Unit Tests (cargo test)" -Reason "-SkipRust"
}
else {
    Invoke-Step -Title "Rust / Tauri Unit Tests (app/src-tauri/)" -Action {
        $distDir = Join-Path $appDir "dist"
        if (-not (Test-Path $distDir)) {
            New-Item -ItemType Directory -Force -Path $distDir | Out-Null
            $placeholderHtml = Join-Path $distDir "index.html"
            if (-not (Test-Path $placeholderHtml)) {
                [System.IO.File]::WriteAllText($placeholderHtml, "<!doctype html><html><body></body></html>", [System.Text.UTF8Encoding]::new($false))
            }
        }

        Push-Location $tauriDir
        try {
            Write-Host "> cargo test" -ForegroundColor Gray
            & cargo test
            if ($LASTEXITCODE -ne 0) {
                throw "Rust tests (cargo test) failed with exit code $LASTEXITCODE."
            }
        }
        finally {
            Pop-Location
        }
    }
}

# 5. Optional Tauri Desktop Release Bundle (NSIS + Portable Binary)
if ($Bundle) {
    Invoke-Step -Title "Tauri Desktop Bundle (npx tauri build --bundles nsis)" -Action {
        $tempCfg = Join-Path ([System.IO.Path]::GetTempPath()) ("fm27_tauri_bundle_" + [System.Guid]::NewGuid().ToString("N").Substring(0, 8) + ".json")
        Push-Location $appDir
        try {
            [System.IO.File]::WriteAllText($tempCfg, '{"bundle":{"active":true}}', [System.Text.UTF8Encoding]::new($false))
            Write-Host "> npx tauri build --bundles nsis --config $tempCfg" -ForegroundColor Gray
            & npx tauri build --bundles nsis --config $tempCfg
            if ($LASTEXITCODE -ne 0) {
                throw "Tauri bundle build failed with exit code $LASTEXITCODE."
            }
        }
        finally {
            Pop-Location
            if (Test-Path $tempCfg) {
                Remove-Item -Path $tempCfg -Force -ErrorAction SilentlyContinue
            }
        }

        $builtExe = Join-Path (Join-Path (Join-Path $tauriDir "target") "release") "fm27-studio.exe"
        $rootExe = Join-Path $repoRoot "FM27 Studio.exe"
        $rootBak = Join-Path $repoRoot "FM27 Studio.exe.prev.bak"
        if (Test-Path $builtExe) {
            try {
                if (Test-Path $rootExe) {
                    Copy-Item -LiteralPath $rootExe -Destination $rootBak -Force -ErrorAction Stop
                }
                Copy-Item -LiteralPath $builtExe -Destination $rootExe -Force -ErrorAction Stop
                Write-Host "Updated root portable EXE: $rootExe" -ForegroundColor Green
            }
            catch {
                Write-Host "WARNING: Could not overwrite '$rootExe' (close FM27 Studio first): $($_.Exception.Message)" -ForegroundColor Yellow
            }
        }
    }
}
else {
    Add-SkippedStep -Title "Tauri Desktop Bundle" -Reason "pass -Bundle to build release installers"
}

$totalTimer.Stop()

Write-Host ""
Write-Host "================================================================================" -ForegroundColor Green
Write-Host ("RELEASE PIPELINE SUMMARY (Total: {0:N1}s)" -f $totalTimer.Elapsed.TotalSeconds) -ForegroundColor Green
Write-Host "================================================================================" -ForegroundColor Green
foreach ($r in $stepResults) {
    $line = "  {0,-58} {1,-18} {2}" -f $r.Step, $r.Status, $r.Elapsed
    if ($r.Status -eq "PASS") {
        Write-Host $line -ForegroundColor Green
    }
    else {
        Write-Host $line -ForegroundColor DarkGray
    }
}

if ($Bundle) {
    Write-Host ""
    Write-Host "Release Artifacts:" -ForegroundColor Cyan

    $releaseDir = Join-Path (Join-Path $tauriDir "target") "release"
    $portableExe = Join-Path $releaseDir "fm27-studio.exe"
    if (Test-Path $portableExe) {
        $sizeMb = "{0:N2} MB" -f ((Get-Item $portableExe).Length / 1MB)
        Write-Host "  [Portable EXE] $portableExe ($sizeMb)" -ForegroundColor White
    }

    $nsisDir = Join-Path (Join-Path $releaseDir "bundle") "nsis"
    if (Test-Path $nsisDir) {
        Get-ChildItem -Path $nsisDir -Filter "*.exe" | Sort-Object Name | ForEach-Object {
            $sizeMb = "{0:N2} MB" -f ($_.Length / 1MB)
            Write-Host "  [NSIS Setup]   $($_.FullName) ($sizeMb)" -ForegroundColor White
        }
    }

    $msiDir = Join-Path (Join-Path $releaseDir "bundle") "msi"
    if (Test-Path $msiDir) {
        Get-ChildItem -Path $msiDir -Filter "*.msi" | Sort-Object Name | ForEach-Object {
            $sizeMb = "{0:N2} MB" -f ($_.Length / 1MB)
            Write-Host "  [MSI Setup]    $($_.FullName) ($sizeMb)" -ForegroundColor White
        }
    }

    $bridgeDll = Join-Path (Join-Path $bridgeDir "bin") "FM27StudioBridge.dll"
    if (Test-Path $bridgeDll) {
        $sizeKb = "{0:N1} KB" -f ((Get-Item $bridgeDll).Length / 1KB)
        Write-Host "  [Bridge DLL]   $bridgeDll ($sizeKb)" -ForegroundColor White
    }
}

Write-Host ""
exit 0
