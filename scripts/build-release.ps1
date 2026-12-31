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
      6. Optional: -Updater signs the installer and prepares the GitHub updater manifest.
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
    [switch]$Updater,
    [switch]$DeployBridge,
    [string]$FmRoot = "B:\_AntiDenuvo\Football Manager 27",
    [string]$ReleaseNotesFile,
    [Nullable[DateTimeOffset]]$ReleaseDate
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$appDir = Join-Path $repoRoot "app"
$tauriDir = Join-Path $appDir "src-tauri"
$bridgeDir = Join-Path $repoRoot "bridge"
$releaseDir = Join-Path (Join-Path $tauriDir "target") "release"
$bridgeDll = Join-Path (Join-Path $bridgeDir "bin") "FM27StudioBridge.dll"

if ($Updater) {
    if (-not $Bundle) {
        throw "Use -Bundle with -Updater to create a signed NSIS bundle."
    }

    $releaseNotes = if ($ReleaseNotesFile) {
        Get-Content -Raw -LiteralPath $ReleaseNotesFile -Encoding utf8
    }

    $tauriConfig = Get-Content -Raw -LiteralPath (Join-Path $tauriDir "tauri.conf.json") | ConvertFrom-Json
    if ([string]::IsNullOrWhiteSpace($tauriConfig.plugins.updater.pubkey)) {
        throw "Set the updater public key in app/src-tauri/tauri.conf.json before signing releases."
    }
    if ($SkipBridge -and -not (Test-Path -LiteralPath $bridgeDll -PathType Leaf)) {
        throw "Build FM27StudioBridge.dll before packaging a signed release with -SkipBridge."
    }

    $localSigningPassword = $null
    if ([string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) {
        $signingDir = Join-Path $env:LOCALAPPDATA "FM27 Studio\release-signing"
        $localSigningKey = Join-Path $signingDir "fm27studio.key"
        $localPasswordFile = Join-Path $signingDir "password.xml"
        if (-not (Test-Path -LiteralPath $localSigningKey -PathType Leaf) -or
            -not (Test-Path -LiteralPath $localPasswordFile -PathType Leaf)) {
            throw "Set TAURI_SIGNING_PRIVATE_KEY and its password, or provide fm27studio.key and password.xml in $signingDir."
        }
        $localSigningPassword = Import-Clixml -LiteralPath $localPasswordFile
        if ($localSigningPassword -isnot [System.Security.SecureString]) {
            throw "The local signing password must be a SecureString exported by Export-Clixml."
        }
    }
}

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
        $bundleConfig = @{ bundle = @{ active = $true } }
        if (Test-Path -LiteralPath $bridgeDll -PathType Leaf) {
            $bundleConfig.bundle.resources = @{
                "../../bridge/bin/FM27StudioBridge.dll" = "FM27StudioBridge.dll"
            }
            Write-Host "Bundling FM27StudioBridge.dll inside installer resources for automatic Bridge sync." -ForegroundColor Cyan
        }
        elseif ($Updater) {
            throw "FM27StudioBridge.dll is required at '$bridgeDll' when building a signed updater release."
        }
        if ($Updater) { $bundleConfig.bundle.createUpdaterArtifacts = $true }
        $tauriArgs = @("tauri", "build", "--bundles", "nsis", "--config", $tempCfg)
        if ($Updater) { $tauriArgs += "--ci" }
        $useLocalSigningKey = $Updater -and $null -ne $localSigningPassword
        if ($useLocalSigningKey) {
            $previousSigningKey = $env:TAURI_SIGNING_PRIVATE_KEY
            $previousSigningPassword = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
        }
        Push-Location $appDir
        try {
            if ($useLocalSigningKey) {
                $env:TAURI_SIGNING_PRIVATE_KEY = $localSigningKey
                $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [System.Net.NetworkCredential]::new("", $localSigningPassword).Password
            }
            [System.IO.File]::WriteAllText($tempCfg, ($bundleConfig | ConvertTo-Json -Depth 5 -Compress), [System.Text.UTF8Encoding]::new($false))
            Write-Host "> npx tauri build --bundles nsis --config $tempCfg" -ForegroundColor Gray
            & npx @tauriArgs
            if ($LASTEXITCODE -ne 0) {
                throw "Tauri bundle build failed with exit code $LASTEXITCODE."
            }
        }
        finally {
            if ($useLocalSigningKey) {
                $env:TAURI_SIGNING_PRIVATE_KEY = $previousSigningKey
                $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $previousSigningPassword
            }
            Pop-Location
            if (Test-Path $tempCfg) {
                Remove-Item -Path $tempCfg -Force -ErrorAction SilentlyContinue
            }
        }

        if ($Updater) { return }

        $builtExe = Join-Path $releaseDir "fm27-studio.exe"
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

if ($Updater) {
    Invoke-Step -Title "Prepare GitHub Updater Assets" -Action {
        $version = $tauriConfig.version
        $nsisDir = Join-Path (Join-Path $releaseDir "bundle") "nsis"
        $sourceInstaller = Join-Path $nsisDir ("{0}_{1}_x64-setup.exe" -f $tauriConfig.productName, $version)
        $signature = (Get-Content -Raw -LiteralPath "$sourceInstaller.sig").Trim()
        if ([string]::IsNullOrWhiteSpace($signature)) {
            throw "The updater signature is empty."
        }

        $installerName = "FM27.Studio_${version}_x64-setup.exe"
        $publishDir = Join-Path $releaseDir "github-v$version"
        $manifest = @{
            version = $version
            platforms = @{
                "windows-x86_64" = @{
                    url = "https://github.com/nguyentung164/fm27-studio/releases/download/v$version/$installerName"
                    signature = $signature
                }
            }
        }
        if (-not [string]::IsNullOrWhiteSpace($releaseNotes)) {
            $manifest.notes = $releaseNotes
        }
        if ($null -ne $ReleaseDate) {
            $manifest.pub_date = $ReleaseDate.UtcDateTime.ToString("O")
        }
        New-Item -ItemType Directory -Force -Path $publishDir | Out-Null
        Copy-Item -LiteralPath $sourceInstaller -Destination (Join-Path $publishDir $installerName) -Force
        Copy-Item -LiteralPath $bridgeDll -Destination $publishDir -Force
        $manifestPath = Join-Path $publishDir "latest.json"
        [System.IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 5), [System.Text.UTF8Encoding]::new($false))
        Write-Host "Upload these files together to GitHub Release v${version}:" -ForegroundColor Cyan
        foreach ($name in @($installerName, "FM27StudioBridge.dll", "latest.json")) {
            Write-Host "  $(Join-Path $publishDir $name)"
        }
    }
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

if ($Bundle -and -not $Updater) {
    Write-Host ""
    Write-Host "Release Artifacts:" -ForegroundColor Cyan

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

    if (Test-Path $bridgeDll) {
        $sizeKb = "{0:N1} KB" -f ((Get-Item $bridgeDll).Length / 1KB)
        Write-Host "  [Bridge DLL]   $bridgeDll ($sizeKb)" -ForegroundColor White
    }
}

Write-Host ""
exit 0
