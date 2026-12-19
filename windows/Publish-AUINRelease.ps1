param(
    [Parameter(Mandatory)][ValidatePattern('^v[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$')][string]$Tag,
    [Parameter(Mandatory)][string]$Image,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$SourceCommit,
    [string]$Title = "AUIN OS $Tag",
    [string]$Notes = 'Locally built standalone AUIN OS installer and SHA-256 checksum.',
    [switch]$Stable
)
$ErrorActionPreference = 'Stop'
$repo = 'the-decrypter/auin'
$gh = Get-Command gh.exe -ErrorAction SilentlyContinue
if ($gh) {
    $cli = $gh.Source
} else {
    $cli = Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe'
    if (!(Test-Path -LiteralPath $cli -PathType Leaf)) {
        throw 'GitHub CLI is required. Install it with winget install --id GitHub.cli --exact.'
    }
}
$imageFile = Get-Item -LiteralPath $Image
if ($imageFile.Name -ne 'AUIN-Standalone-Setup.img' -or $imageFile.PSIsContainer) {
    throw 'Choose the AUIN-Standalone-Setup.img file.'
}
$checksumFile = Get-Item -LiteralPath ($imageFile.FullName + '.sha256')
$checksum = (Get-Content -LiteralPath $checksumFile.FullName -Raw).Trim()
if ($checksum -notmatch '^([a-fA-F0-9]{64})[ \t]+\*?AUIN-Standalone-Setup\.img$') {
    throw 'The adjacent checksum file is not valid for this image.'
}
$expected = $Matches[1]
if ((Get-FileHash -LiteralPath $imageFile.FullName -Algorithm SHA256).Hash -ne $expected) {
    throw 'The image failed SHA-256 verification.'
}
& $cli auth status --hostname github.com
if ($LASTEXITCODE -ne 0) { throw 'Sign in with gh auth login --hostname github.com before publishing.' }

$argsForRelease = @(
    'release', 'create', $Tag, '--repo', $repo, '--target', $SourceCommit,
    '--title', $Title, '--notes', $Notes
)
if (!$Stable) { $argsForRelease += @('--prerelease', '--latest=false') }
$argsForRelease += @('--', $imageFile.FullName, $checksumFile.FullName)
& $cli @argsForRelease
if ($LASTEXITCODE -ne 0) { throw 'Release publishing failed. Check GitHub for a draft before rerunning.' }
& $cli release view $Tag --repo $repo --json url,isDraft,isPrerelease,assets
if ($LASTEXITCODE -ne 0) { throw 'The release was created, but asset verification failed.' }
