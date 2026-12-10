<#
.SYNOPSIS
    Verifies that all FM27 Studio version declarations are valid SemVer and strictly synchronized.
.DESCRIPTION
    Checks versions across:
      1. app/package.json                     (version)
      2. app/src-tauri/Cargo.toml             ([package] version)
      3. app/src-tauri/tauri.conf.json        (version)
      4. bridge/Plugin.cs                     (BridgeVersion constant & BepInPlugin attribute)
      5. app/src/utils/bridgeVersionCheck.ts  (EXPECTED_BRIDGE_VERSION, when file exists)
    Exits with code 0 when all checked versions are valid SemVer and identical; exits with code 1 otherwise.
#>
param(
    [string]$RepoRoot = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($RepoRoot)) {
    $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}
else {
    $RepoRoot = (Resolve-Path $RepoRoot).Path
}

$semverPattern = '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$'

function Test-SemVer {
    param([string]$Version)
    if ([string]::IsNullOrWhiteSpace($Version)) { return $false }
    return [System.Text.RegularExpressions.Regex]::IsMatch($Version.Trim(), $semverPattern)
}

function Join-RepoPath {
    param([string[]]$Parts)
    $current = $RepoRoot
    foreach ($p in $Parts) {
        $current = Join-Path $current $p
    }
    return $current
}

function Read-Utf8Text {
    param([string]$Path)
    return [System.IO.File]::ReadAllText($Path, [System.Text.UTF8Encoding]::new($false))
}

function Get-CargoPackageVersion {
    param([string]$TomlText)
    $inPackage = $false
    foreach ($line in ($TomlText -split "\r?\n")) {
        $trimmed = $line.Trim()
        if ($trimmed -match '^\[([^\]]+)\]$') {
            $sectionName = $Matches[1].Trim()
            $inPackage = ($sectionName -eq "package")
            continue
        }
        if ($inPackage -and $trimmed -match '^version\s*=\s*"([^"]+)"') {
            return $Matches[1].Trim()
        }
    }
    return $null
}

$entries = New-Object System.Collections.Generic.List[object]

function Add-Entry {
    param(
        [string]$Source,
        [string]$RelPath,
        [string]$Version,
        [bool]$Optional = $false,
        [string]$ErrorMessage = ""
    )
    $entries.Add([PSCustomObject]@{
        Source       = $Source
        RelPath      = $RelPath
        Version      = $Version
        Optional     = $Optional
        ErrorMessage = $ErrorMessage
        Status       = ""
    })
}

# 1. app/package.json
$pkgPath = Join-RepoPath @("app", "package.json")
if (-not (Test-Path $pkgPath)) {
    Add-Entry -Source "npm package.json" -RelPath "app/package.json" -Version "" -ErrorMessage "File not found"
}
else {
    try {
        $pkgJson = Read-Utf8Text $pkgPath | ConvertFrom-Json
        $ver = if ($null -ne $pkgJson.version) { [string]$pkgJson.version } else { "" }
        $err = if ([string]::IsNullOrWhiteSpace($ver)) { "Missing 'version' field" } else { "" }
        Add-Entry -Source "npm package.json" -RelPath "app/package.json" -Version $ver.Trim() -ErrorMessage $err
    }
    catch {
        Add-Entry -Source "npm package.json" -RelPath "app/package.json" -Version "" -ErrorMessage "JSON parse error: $($_.Exception.Message)"
    }
}

# 2. app/src-tauri/Cargo.toml
$cargoPath = Join-RepoPath @("app", "src-tauri", "Cargo.toml")
if (-not (Test-Path $cargoPath)) {
    Add-Entry -Source "Rust Cargo.toml" -RelPath "app/src-tauri/Cargo.toml" -Version "" -ErrorMessage "File not found"
}
else {
    $cargoVer = Get-CargoPackageVersion (Read-Utf8Text $cargoPath)
    $err = if ([string]::IsNullOrWhiteSpace($cargoVer)) { "Missing [package] version" } else { "" }
    Add-Entry -Source "Rust Cargo.toml" -RelPath "app/src-tauri/Cargo.toml" -Version ([string]$cargoVer) -ErrorMessage $err
}

# 3. app/src-tauri/tauri.conf.json
$tauriPath = Join-RepoPath @("app", "src-tauri", "tauri.conf.json")
if (-not (Test-Path $tauriPath)) {
    Add-Entry -Source "Tauri config" -RelPath "app/src-tauri/tauri.conf.json" -Version "" -ErrorMessage "File not found"
}
else {
    try {
        $tauriJson = Read-Utf8Text $tauriPath | ConvertFrom-Json
        $ver = if ($null -ne $tauriJson.version) { [string]$tauriJson.version } else { "" }
        $err = if ([string]::IsNullOrWhiteSpace($ver)) { "Missing 'version' field" } else { "" }
        Add-Entry -Source "Tauri config" -RelPath "app/src-tauri/tauri.conf.json" -Version $ver.Trim() -ErrorMessage $err
    }
    catch {
        Add-Entry -Source "Tauri config" -RelPath "app/src-tauri/tauri.conf.json" -Version "" -ErrorMessage "JSON parse error: $($_.Exception.Message)"
    }
}

# 4. bridge/Plugin.cs (BridgeVersion const + BepInPlugin attribute)
$pluginPath = Join-RepoPath @("bridge", "Plugin.cs")
if (-not (Test-Path $pluginPath)) {
    Add-Entry -Source "BridgeVersion const" -RelPath "bridge/Plugin.cs" -Version "" -ErrorMessage "File not found"
}
else {
    $pluginText = Read-Utf8Text $pluginPath
    $constMatch = [System.Text.RegularExpressions.Regex]::Match(
        $pluginText,
        '(?:public|internal|private)?\s*const\s+string\s+BridgeVersion\s*=\s*"([^"]+)"'
    )
    if ($constMatch.Success) {
        Add-Entry -Source "BridgeVersion const" -RelPath "bridge/Plugin.cs" -Version $constMatch.Groups[1].Value.Trim()
    }
    else {
        Add-Entry -Source "BridgeVersion const" -RelPath "bridge/Plugin.cs" -Version "" -ErrorMessage "BridgeVersion constant not found"
    }

    $attrMatch = [System.Text.RegularExpressions.Regex]::Match(
        $pluginText,
        '\[BepInPlugin\(\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"([^"]+)"\s*\)\]'
    )
    if ($attrMatch.Success) {
        Add-Entry -Source "BepInPlugin attr" -RelPath "bridge/Plugin.cs" -Version $attrMatch.Groups[1].Value.Trim()
    }
}

# 5. app/src/utils/bridgeVersionCheck.ts (checked when file exists)
$verCheckPath = Join-RepoPath @("app", "src", "utils", "bridgeVersionCheck.ts")
if (-not (Test-Path $verCheckPath)) {
    Add-Entry -Source "Expected Bridge ver" -RelPath "app/src/utils/bridgeVersionCheck.ts" -Version "(not present)" -Optional $true
}
else {
    $verCheckText = Read-Utf8Text $verCheckPath
    $vcMatch = [System.Text.RegularExpressions.Regex]::Match(
        $verCheckText,
        'EXPECTED_BRIDGE_VERSION(?:\s*:\s*[^=]+)?\s*=\s*["'']([^"'']+)["'']'
    )
    if ($vcMatch.Success) {
        Add-Entry -Source "Expected Bridge ver" -RelPath "app/src/utils/bridgeVersionCheck.ts" -Version $vcMatch.Groups[1].Value.Trim()
    }
    else {
        Add-Entry -Source "Expected Bridge ver" -RelPath "app/src/utils/bridgeVersionCheck.ts" -Version "" -ErrorMessage "EXPECTED_BRIDGE_VERSION constant not found"
    }
}

# Determine canonical version (first valid version, prioritizing app/package.json)
$canonicalVersion = $null
foreach ($e in $entries) {
    if (-not $e.Optional -and [string]::IsNullOrWhiteSpace($e.ErrorMessage) -and (Test-SemVer $e.Version)) {
        $canonicalVersion = $e.Version
        break
    }
}

$hasFailure = $false
$checkedCount = 0
$mismatches = New-Object System.Collections.Generic.List[string]

foreach ($e in $entries) {
    if ($e.Optional -and $e.Version -eq "(not present)") {
        $e.Status = "SKIPPED (optional)"
        continue
    }

    $checkedCount += 1

    if (-not [string]::IsNullOrWhiteSpace($e.ErrorMessage)) {
        $e.Status = "ERROR: $($e.ErrorMessage)"
        $hasFailure = $true
        $mismatches.Add("  - $($e.RelPath) [$($e.Source)]: $($e.ErrorMessage)")
        continue
    }

    if (-not (Test-SemVer $e.Version)) {
        $e.Status = "INVALID SEMVER"
        $hasFailure = $true
        $mismatches.Add("  - $($e.RelPath) [$($e.Source)]: '$($e.Version)' is not valid SemVer (expected MAJOR.MINOR.PATCH)")
        continue
    }

    if ($null -ne $canonicalVersion -and $e.Version -ne $canonicalVersion) {
        $e.Status = "MISMATCH (expected $canonicalVersion)"
        $hasFailure = $true
        $mismatches.Add("  - $($e.RelPath) [$($e.Source)]: found '$($e.Version)', expected '$canonicalVersion'")
        continue
    }

    $e.Status = "OK"
}

Write-Host ""
Write-Host "FM27 Studio Version Sync Check" -ForegroundColor Cyan
Write-Host ("=" * 88)

$srcWidth = 22
$pathWidth = 38
$verWidth = 14
$header = "{0,-$srcWidth} {1,-$pathWidth} {2,-$verWidth} {3}" -f "Source", "File", "Version", "Status"
Write-Host $header -ForegroundColor White
Write-Host ("-" * 88)

foreach ($e in $entries) {
    $line = "{0,-$srcWidth} {1,-$pathWidth} {2,-$verWidth} {3}" -f $e.Source, $e.RelPath, $e.Version, $e.Status
    if ($e.Status -eq "OK") {
        Write-Host $line -ForegroundColor Green
    }
    elseif ($e.Status.StartsWith("SKIPPED")) {
        Write-Host $line -ForegroundColor DarkGray
    }
    else {
        Write-Host $line -ForegroundColor Red
    }
}

Write-Host ("=" * 88)

if ($hasFailure -or $checkedCount -eq 0 -or $null -eq $canonicalVersion) {
    Write-Host "VERSION SYNC FAILED: Drift or invalid version detected." -ForegroundColor Red
    foreach ($m in $mismatches) {
        Write-Host $m -ForegroundColor Yellow
    }
    Write-Host ""
    exit 1
}

Write-Host "SUCCESS: All $checkedCount version declarations are synchronized at v$canonicalVersion." -ForegroundColor Green
Write-Host ""
exit 0
