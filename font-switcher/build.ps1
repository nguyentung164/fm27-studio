param(
    [switch]$Deploy,
    [string]$FmRoot = "B:\_AntiDenuvo\Football Manager 27",
    [string]$CscPath = ""
)

$ErrorActionPreference = "Stop"

function Resolve-CscPath {
    param([string]$Requested)

    if (-not [string]::IsNullOrWhiteSpace($Requested)) {
        if (Test-Path $Requested) { return $Requested }
        throw "Specified csc.exe not found: $Requested"
    }

    $candidates = @(
        "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\MSBuild\Current\Bin\Roslyn\csc.exe",
        "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\Roslyn\csc.exe",
        "C:\Program Files\Microsoft Visual Studio\2022\Professional\MSBuild\Current\Bin\Roslyn\csc.exe",
        "C:\Program Files\Microsoft Visual Studio\2022\Enterprise\MSBuild\Current\Bin\Roslyn\csc.exe"
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }

    $vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path $vswhere) {
        $found = & $vswhere -latest -products * -requires Microsoft.Component.MSBuild -find "MSBuild\**\Bin\Roslyn\csc.exe" 2>$null | Select-Object -First 1
        if (-not [string]::IsNullOrWhiteSpace($found) -and (Test-Path $found)) {
            return $found
        }
    }

    throw "Could not locate Roslyn csc.exe. Install Visual Studio 2022 Build Tools or pass -CscPath <path-to-csc.exe>."
}

$fmRootClean = $FmRoot.TrimEnd('\', '/')
$bep         = Join-Path $fmRootClean "BepInEx"
$dotnetDir   = Join-Path $fmRootClean "dotnet"
$coreDir     = Join-Path $bep "core"
$interopDir  = Join-Path $bep "interop"
$csc         = Resolve-CscPath -Requested $CscPath

$srcFile     = Join-Path $PSScriptRoot "FM27FontSwitcher.cs"
$outDir      = Join-Path $PSScriptRoot "bin"
$outDll      = Join-Path $outDir "FM27FontSwitcher.dll"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$refs = @(
    # .NET 6.0 runtime assemblies bundled with BepInEx
    (Join-Path $dotnetDir "System.Private.CoreLib.dll"),
    (Join-Path $dotnetDir "System.Runtime.dll"),
    (Join-Path $dotnetDir "System.Collections.dll"),
    (Join-Path $dotnetDir "System.Linq.dll"),
    (Join-Path $dotnetDir "System.IO.FileSystem.dll"),
    (Join-Path $dotnetDir "System.Runtime.Extensions.dll"),
    (Join-Path $dotnetDir "System.Diagnostics.Process.dll"),
    (Join-Path $dotnetDir "System.ComponentModel.Primitives.dll"),
    (Join-Path $dotnetDir "netstandard.dll"),

    # BepInEx 6 IL2CPP core
    (Join-Path $coreDir "BepInEx.Core.dll"),
    (Join-Path $coreDir "BepInEx.Unity.IL2CPP.dll"),
    (Join-Path $coreDir "0Harmony.dll"),
    (Join-Path $coreDir "Il2CppInterop.Runtime.dll"),
    (Join-Path $coreDir "Il2CppInterop.Common.dll"),

    # FM27 IL2CPP Interop
    (Join-Path $interopDir "Il2Cppmscorlib.dll"),
    (Join-Path $interopDir "UnityEngine.CoreModule.dll"),
    (Join-Path $interopDir "UnityEngine.TextRenderingModule.dll"),
    (Join-Path $interopDir "UnityEngine.UIElementsModule.dll"),
    (Join-Path $interopDir "UnityEngine.TextCoreTextEngineModule.dll"),
    (Join-Path $interopDir "UnityEngine.TextCoreFontEngineModule.dll"),
    (Join-Path $interopDir "Unity.InputSystem.dll"),
    (Join-Path $interopDir "SI.Core.dll"),
    (Join-Path $interopDir "SI.Lattice.dll"),
    (Join-Path $interopDir "SI.UI.dll")
)

$argsList = @(
    "-nologo",
    "-noconfig",
    "-nostdlib+",
    "-target:library",
    "-optimize+",
    "-langversion:10",
    "-utf8output",
    "-out:$outDll"
)
foreach ($r in $refs) {
    if (-not (Test-Path $r)) { throw "Missing reference DLL: $r" }
    $argsList += "-r:$r"
}
$argsList += $srcFile

Write-Host "Compiling FM27FontSwitcher.dll using $csc..."
& $csc @argsList
if ($LASTEXITCODE -ne 0) { throw "Compilation failed with exit code $LASTEXITCODE" }
Write-Host "SUCCESS: Built $outDll ($((Get-Item $outDll).Length) bytes)"

if ($Deploy) {
    $running = Get-Process -Name "fm" -ErrorAction SilentlyContinue
    if ($running) {
        throw "Football Manager 27 (fm.exe, PID $($running.Id -join ',')) is currently running. Close the game before deploying."
    }

    $pluginDir = Join-Path $bep "plugins\FM27FontSwitcher"
    New-Item -ItemType Directory -Force -Path $pluginDir | Out-Null

    $targetDll = Join-Path $pluginDir "FM27FontSwitcher.dll"
    $bakDll    = "$targetDll.prev.bak"
    if (Test-Path $targetDll) {
        Copy-Item -Path $targetDll -Destination $bakDll -Force
    }
    Copy-Item -Path $outDll -Destination $targetDll -Force

    # Clean up deprecated bundled fonts removed in v3.2.0+
    $deprecatedFonts = @(
        "barlow-condensed",
        "yanone-kaffeesatz",
        "saira-condensed",
        "archivo-narrow",
        "encode-sans-condensed",
        "cabin-condensed",
        "cuprum"
    )
    foreach ($oldFont in $deprecatedFonts) {
        $oldPath = Join-Path $pluginDir "fonts\$oldFont"
        if (Test-Path $oldPath) {
            Remove-Item -Path $oldPath -Recurse -Force -ErrorAction SilentlyContinue
            Write-Host "REMOVED deprecated font: $oldFont"
        }
    }

    # Sync bundled fonts & backgrounds without removing user-added custom fonts or overwriting settings.cfg
    $fontsSrc = Join-Path $PSScriptRoot "fonts"
    if (Test-Path $fontsSrc) {
        Copy-Item -Path $fontsSrc -Destination $pluginDir -Recurse -Force
    }
    $bgSrc = Join-Path $PSScriptRoot "backgrounds"
    if (Test-Path $bgSrc) {
        Copy-Item -Path $bgSrc -Destination $pluginDir -Recurse -Force
    }

    $targetCfg = Join-Path $pluginDir "settings.cfg"
    $exampleCfg = Join-Path $PSScriptRoot "settings.example.cfg"
    if (-not (Test-Path $targetCfg) -and (Test-Path $exampleCfg)) {
        Copy-Item -Path $exampleCfg -Destination $targetCfg
        Write-Host "INITIALIZED: Created default $targetCfg from settings.example.cfg"
    }

    Write-Host "DEPLOYED: $targetDll ($((Get-Item $targetDll).Length) bytes, backup: $bakDll)"
}
