param(
    [switch]$Deploy,
    [switch]$Test,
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

    throw "Could not locate Roslyn csc.exe. Install Visual Studio Build Tools or pass -CscPath <path-to-csc.exe>."
}

$fmRootClean = $FmRoot.TrimEnd('\', '/')
$fmRootPrefix = $fmRootClean + '\'
$dotnet  = Join-Path $fmRootClean "dotnet"
$core    = Join-Path $fmRootClean "BepInEx\core"
$interop = Join-Path $fmRootClean "BepInEx\interop"
$csc     = Resolve-CscPath -Requested $CscPath

$src     = Join-Path $PSScriptRoot "Plugin.cs"
$outDir  = Join-Path $PSScriptRoot "bin"
$outDll  = Join-Path $outDir "FM27StudioBridge.dll"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$refs = @(
    "$dotnet\System.Private.CoreLib.dll",
    "$dotnet\System.Runtime.dll",
    "$dotnet\System.Runtime.InteropServices.dll",
    "$dotnet\System.Collections.dll",
    "$dotnet\System.Collections.Concurrent.dll",
    "$dotnet\System.Linq.dll",
    "$dotnet\System.Net.HttpListener.dll",
    "$dotnet\System.Net.Primitives.dll",
    "$dotnet\Microsoft.Win32.Primitives.dll",
    "$dotnet\System.Net.WebHeaderCollection.dll",
    "$dotnet\System.Private.Uri.dll",
    "$dotnet\System.Collections.Specialized.dll",
    "$dotnet\System.Threading.dll",
    "$dotnet\System.Threading.Thread.dll",
    "$dotnet\System.Threading.ThreadPool.dll",
    "$dotnet\System.Console.dll",
    "$dotnet\System.Memory.dll",
    "$dotnet\System.Text.RegularExpressions.dll",
    "$dotnet\netstandard.dll",
    "$core\BepInEx.Core.dll",
    "$core\BepInEx.Unity.IL2CPP.dll",
    "$core\Il2CppInterop.Runtime.dll",
    "$core\Il2CppInterop.Common.dll",
    "$interop\Il2Cppmscorlib.dll",
    "$interop\UnityEngine.CoreModule.dll",
    "$interop\UnityEngine.UIElementsModule.dll",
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
    "$interop\FM.UI.dll"
)

$argsList = @(
    "/nologo",
    "/target:library",
    "/optimize+",
    "/warn:4",
    "/warnaserror+",
    "/nostdlib+",
    "/noconfig",
    "/nullable:disable",
    "/langversion:latest",
    "/out:$outDll"
)
foreach ($r in $refs) {
    if (-not (Test-Path $r)) { throw "Missing reference DLL: $r" }
    $argsList += "/reference:$r"
}
$argsList += $src
$modulesDir = Join-Path $PSScriptRoot "Modules"
if (Test-Path $modulesDir) {
    Get-ChildItem -Path $modulesDir -Filter "*.cs" | Sort-Object Name | ForEach-Object {
        $argsList += $_.FullName
    }
}

Write-Host "Compiling FM27StudioBridge.dll using $csc..."
& $csc @argsList
if ($LASTEXITCODE -ne 0) { throw "Compilation failed ($LASTEXITCODE)" }
Write-Host "SUCCESS: Built $outDll ($((Get-Item $outDll).Length) bytes)"

if ($Test) {
    $testScript = Join-Path $PSScriptRoot "test.ps1"
    if (-not (Test-Path $testScript)) { throw "Test runner script not found: $testScript" }
    $testParams = @{ FmRoot = $fmRootClean; SkipBuild = $true }
    if (-not [string]::IsNullOrWhiteSpace($CscPath)) {
        $testParams["CscPath"] = $CscPath
    }
    & $testScript @testParams
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

if ($Deploy) {
    $pluginDir  = Join-Path $fmRootClean "BepInEx\plugins\FM27StudioBridge"
    $deployDll  = Join-Path $pluginDir "FM27StudioBridge.dll"
    $stagingDll = Join-Path $pluginDir "FM27StudioBridge.dll.staging"
    $backupDll  = Join-Path $pluginDir "FM27StudioBridge.dll.prev.bak"

    $fmProcs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $isFmName = $_.ProcessName -match '^(fm|fm27|fm2027|Football Manager( 27| 2027)?)$'
        $isFmPath = $false
        try {
            if ($_.Path -and $_.Path.StartsWith($fmRootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                $isFmPath = $true
            }
        } catch { }
        $isFmName -or $isFmPath
    }

    if ($fmProcs) {
        $procNames = ($fmProcs | Select-Object -ExpandProperty ProcessName -Unique) -join ", "
        Write-Host "DEPLOY ABORTED: Football Manager is currently running ($procNames). Close FM27 first, then re-run 'build.ps1 -Deploy' to update $deployDll." -ForegroundColor Yellow
        exit 1
    }

    New-Item -ItemType Directory -Force -Path $pluginDir | Out-Null
    $backedUp = $false
    try {
        Copy-Item -Path $outDll -Destination $stagingDll -Force -ErrorAction Stop
        if (Test-Path $deployDll) {
            Copy-Item -Path $deployDll -Destination $backupDll -Force -ErrorAction Stop
            $backedUp = $true
            [System.IO.File]::Replace($stagingDll, $deployDll, $backupDll, $true)
            Write-Host "DEPLOYED: Atomically replaced $deployDll (backup: $backupDll)"
        }
        else {
            [System.IO.File]::Move($stagingDll, $deployDll)
            Write-Host "DEPLOYED: Installed $outDll -> $deployDll"
        }
    }
    catch [System.IO.IOException], [System.UnauthorizedAccessException] {
        Write-Host "DEPLOY FAILED: Cannot overwrite '$deployDll' (file may be locked or access denied — close FM27 first): $($_.Exception.Message)" -ForegroundColor Red
        if (Test-Path $stagingDll) { Remove-Item -Path $stagingDll -Force -ErrorAction SilentlyContinue }
        if ($backedUp -and (-not (Test-Path $deployDll)) -and (Test-Path $backupDll)) {
            Copy-Item -Path $backupDll -Destination $deployDll -Force -ErrorAction SilentlyContinue
        }
        exit 1
    }
    catch {
        Write-Host "DEPLOY FAILED: $($_.Exception.Message)" -ForegroundColor Red
        if (Test-Path $stagingDll) { Remove-Item -Path $stagingDll -Force -ErrorAction SilentlyContinue }
        if ($backedUp -and (-not (Test-Path $deployDll)) -and (Test-Path $backupDll)) {
            Copy-Item -Path $backupDll -Destination $deployDll -Force -ErrorAction SilentlyContinue
        }
        exit 1
    }
}
