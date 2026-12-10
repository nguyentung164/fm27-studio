param(
    [string]$FmRoot = "B:\_AntiDenuvo\Football Manager 27",
    [string]$CscPath = "",
    [switch]$SkipBuild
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

    throw "Could not locate Roslyn csc.exe. Install Visual Studio Build Tools or pass -CscPath <path-to-csc.exe>."
}

function Test-IsManagedAssembly {
    param([string]$DllPath)
    try {
        [void][System.Reflection.AssemblyName]::GetAssemblyName($DllPath)
        return $true
    }
    catch {
        return $false
    }
}

$fmRootClean = $FmRoot.TrimEnd('\', '/')
$dotnet  = Join-Path $fmRootClean "dotnet"
$core    = Join-Path $fmRootClean "BepInEx\core"
$interop = Join-Path $fmRootClean "BepInEx\interop"
$csc     = Resolve-CscPath -Requested $CscPath

# Step 1: Build FM27StudioBridge.dll (NEVER pass -Deploy!)
if (-not $SkipBuild) {
    $buildScript = Join-Path $PSScriptRoot "build.ps1"
    $buildParams = @{ FmRoot = $fmRootClean }
    if (-not [string]::IsNullOrWhiteSpace($CscPath)) {
        $buildParams["CscPath"] = $CscPath
    }
    & $buildScript @buildParams
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

$bridgeDll = Join-Path $PSScriptRoot "bin\FM27StudioBridge.dll"
$testSrc   = Join-Path $PSScriptRoot "tests\BridgeTests.cs"
if (-not (Test-Path $bridgeDll)) { throw "Built bridge DLL not found: $bridgeDll" }
if (-not (Test-Path $testSrc))   { throw "BridgeTests.cs not found: $testSrc" }

$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("fm27_bridge_tests_" + [System.Diagnostics.Process]::GetCurrentProcess().Id + "_" + [System.Guid]::NewGuid().ToString("N").Substring(0, 8))
$prevFmRootEnv = $env:FM27_ROOT
$exitCode = 1

try {
    New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
    $tempBridgeDll = Join-Path $tempDir "FM27StudioBridge.dll"
    $tempTestDll   = Join-Path $tempDir "BridgeTests.dll"
    $tempRuntimeCfg = Join-Path $tempDir "BridgeTests.runtimeconfig.json"

    Copy-Item -Path $bridgeDll -Destination $tempBridgeDll -Force

    # Collect managed DLLs from FM27's dotnet folder (skipping native DLLs such as coreclr.dll/clrjit.dll
    # and facade mscorlib.dll which duplicates System.Private.CoreLib types under /nostdlib+)
    $refs = New-Object System.Collections.Generic.List[string]
    if (-not (Test-Path $dotnet)) { throw "FM27 dotnet directory not found: $dotnet" }
    Get-ChildItem -Path $dotnet -Filter "*.dll" | Sort-Object Name | ForEach-Object {
        if ($_.Name -ieq "mscorlib.dll") { return }
        if (Test-IsManagedAssembly -DllPath $_.FullName) {
            $refs.Add($_.FullName)
        }
    }

    $bepInExRefs = @(
        "$core\BepInEx.Core.dll",
        "$core\BepInEx.Unity.IL2CPP.dll",
        "$core\Il2CppInterop.Runtime.dll",
        "$core\Il2CppInterop.Common.dll",
        "$interop\Il2Cppmscorlib.dll",
        "$interop\UnityEngine.CoreModule.dll",
        "$interop\UnityEngine.ImageConversionModule.dll",
        "$interop\Unity.Addressables.dll",
        "$interop\Unity.ResourceManager.dll",
        "$interop\SI.Core.dll",
        "$interop\SI.Bindable.dll",
        "$interop\SI.Bindable.Reference.Core.dll",
        "$interop\SI.Interop.dll",
        "$interop\SI.Marshalling.dll",
        "$interop\SI.Addressables.dll",
        "$interop\SI.Match.dll",
        "$interop\FM.GamePlugin.dll",
        "$interop\FM.Graphics.dll",
        "$interop\FM.Match.dll",
        "$interop\FM.UI.dll",
        $tempBridgeDll
    )
    foreach ($r in $bepInExRefs) {
        if (-not (Test-Path $r)) { throw "Missing test reference DLL: $r" }
        $refs.Add($r)
    }

    $cscArgs = New-Object System.Collections.Generic.List[string]
    $cscArgs.Add("/nologo")
    $cscArgs.Add("/target:exe")
    $cscArgs.Add("/optimize+")
    $cscArgs.Add("/warn:4")
    $cscArgs.Add("/warnaserror+")
    $cscArgs.Add("/nostdlib+")
    $cscArgs.Add("/noconfig")
    $cscArgs.Add("/nullable:disable")
    $cscArgs.Add("/langversion:latest")
    $cscArgs.Add("/out:$tempTestDll")
    foreach ($r in $refs) {
        $cscArgs.Add("/reference:$r")
    }
    $cscArgs.Add($testSrc)

    Write-Host "Compiling BridgeTests.cs using $csc..."
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0) {
        $exitCode = $LASTEXITCODE
        throw "BridgeTests compilation failed ($exitCode)"
    }

    $runtimeCfgJson = '{"runtimeOptions":{"tfm":"net6.0","rollForward":"LatestMajor","framework":{"name":"Microsoft.NETCore.App","version":"6.0.0"}}}'
    [System.IO.File]::WriteAllText($tempRuntimeCfg, $runtimeCfgJson, [System.Text.UTF8Encoding]::new($false))

    $env:FM27_ROOT = $fmRootClean
    Write-Host "Running BridgeTests via dotnet exec --roll-forward Major..."
    & dotnet exec --roll-forward Major $tempTestDll
    $exitCode = $LASTEXITCODE
}
finally {
    if ($null -eq $prevFmRootEnv) {
        Remove-Item Env:FM27_ROOT -ErrorAction SilentlyContinue
    }
    else {
        $env:FM27_ROOT = $prevFmRootEnv
    }
    if (Test-Path $tempDir) {
        Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

exit $exitCode
