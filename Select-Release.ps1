param([string]$LocalApp = $PSScriptRoot)

$ErrorActionPreference = 'Stop'
if ($env:AUIN_NO_UPDATE -eq '1') { Write-Output $LocalApp; exit }
$latest = 'https://api.github.com/repos/the-decrypter/auin/releases/latest'
$releasePrefix = 'https://github.com/the-decrypter/auin/releases/download/'
$versions = Join-Path $env:LOCALAPPDATA 'AUIN\versions'
$work = $null
try {
    $release = Invoke-RestMethod -Uri $latest -TimeoutSec 6
    $asset = $release.assets | Where-Object {
        $_.name -eq 'AUIN-Windows.zip' -and $_.digest -match '^sha256:[0-9a-f]{64}$' -and
        $_.size -gt 0 -and $_.size -lt 100MB -and $_.browser_download_url.StartsWith($releasePrefix)
    } | Select-Object -First 1
    if (!$asset) { Write-Output $LocalApp; exit }
    $hash = $asset.digest.Split(':')[1].ToLowerInvariant()
    $version = Join-Path $versions $hash
    if (!(Test-Path -LiteralPath (Join-Path $version 'auin.mjs') -PathType Leaf)) {
        New-Item -ItemType Directory -Force -Path $versions | Out-Null
        $work = Join-Path $versions ([guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $work | Out-Null
        $zip = Join-Path $work 'release.zip'
        Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $zip -TimeoutSec 25
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash) {
            throw 'AUIN release archive failed digest verification.'
        }
        $staging = Join-Path $work 'staging'
        Expand-Archive -LiteralPath $zip -DestinationPath $staging
        if (!(Test-Path -LiteralPath (Join-Path $staging 'auin.mjs') -PathType Leaf) -or
            !(Test-Path -LiteralPath (Join-Path $staging 'public\index.html') -PathType Leaf)) {
            throw 'AUIN release contains an unexpected directory layout.'
        }
        try { [IO.Directory]::Move($staging, $version) }
        catch { if (!(Test-Path -LiteralPath (Join-Path $version 'auin.mjs') -PathType Leaf)) { throw } }
    }
    Write-Output $version
} catch {
    [Console]::Error.WriteLine('AUIN update unavailable. Starting the local copy.')
    Write-Output $LocalApp
} finally {
    if ($work -and (Test-Path -LiteralPath $work)) {
        $safeRoot = [IO.Path]::GetFullPath($versions) + [IO.Path]::DirectorySeparatorChar
        $safeTarget = [IO.Path]::GetFullPath($work)
        if ($safeTarget.StartsWith($safeRoot, [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $safeTarget -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
