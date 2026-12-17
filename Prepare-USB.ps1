$ErrorActionPreference = 'Stop'
$api = 'https://api.github.com/repos/the-decrypter/auin/releases?per_page=30'
$prefix = 'https://github.com/the-decrypter/auin/releases/download/'
$releases = Invoke-RestMethod $api -TimeoutSec 15
$release = $releases | Where-Object {
    $_.tag_name -match '^auin-os-[0-9]+$' -and $_.assets.name -contains 'AUIN-boot-install-amd64.iso.sha256'
} | Select-Object -First 1
if (!$release) { throw 'A public AUIN OS release is not ready yet. Check the AUIN GitHub releases.' }
$checksum = $release.assets | Where-Object name -EQ 'AUIN-boot-install-amd64.iso.sha256'
$parts = @($release.assets | Where-Object name -Match '^AUIN-boot-install-amd64\.iso\.part-[0-9]{2}$' | Sort-Object name)
if ($parts.Count -eq 0) { throw 'The release is missing its installer image parts.' }
for ($i = 0; $i -lt $parts.Count; $i++) {
    if ($parts[$i].name -ne ('AUIN-boot-install-amd64.iso.part-{0:00}' -f $i)) { throw 'An installer part is missing.' }
}
foreach ($asset in @($checksum) + $parts) {
    if (!$asset.browser_download_url.StartsWith($prefix, [StringComparison]::Ordinal)) { throw 'Unexpected download location.' }
}
$sha = (Invoke-WebRequest -UseBasicParsing $checksum.browser_download_url -TimeoutSec 15).Content
if ($sha -is [byte[]]) { $sha = [Text.Encoding]::UTF8.GetString($sha) }
if ($sha -notmatch '^([0-9a-fA-F]{64}) +\*?AUIN-boot-install-amd64\.iso\s*$') { throw 'Invalid ISO checksum.' }
$expected = $Matches[1]
Add-Type -AssemblyName System.Windows.Forms
$picker = New-Object System.Windows.Forms.SaveFileDialog
$picker.FileName = 'AUIN-boot-install-amd64.iso'
$picker.Filter = 'Disk image (*.iso)|*.iso'
if ($picker.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { exit }
$destination = $picker.FileName
if (Test-Path -LiteralPath $destination) { throw 'Choose a new filename for the downloaded ISO.' }
$folder = Join-Path ([IO.Path]::GetDirectoryName($destination)) ('AUIN-download-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
$temp = Join-Path $folder 'installer.partial'
$stream = [IO.File]::Open($temp, [IO.FileMode]::CreateNew)
try {
    foreach ($asset in $parts) {
        Write-Host ('Downloading ' + $asset.name)
        $part = Join-Path $folder $asset.name
        curl.exe --fail --show-error --silent --location --retry 2 --output $part $asset.browser_download_url
        if ($LASTEXITCODE -ne 0) { throw 'An installer part failed to download.' }
        $reader = [IO.File]::Open($part, 'Open', 'Read', 'None', 4096, 'DeleteOnClose')
        try {
            $digest = Get-FileHash -InputStream $reader -Algorithm SHA256
            if ($asset.digest -notmatch '^sha256:([0-9a-fA-F]{64})$' -or $digest.Hash -ne $Matches[1]) {
                throw 'An installer part failed digest verification.'
            }
            $reader.Position = 0
            $reader.CopyTo($stream)
        } finally { $reader.Dispose() }
    }
} finally { $stream.Dispose() }
if ((Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $expected) {
    throw 'The assembled image failed digest verification.'
}
[IO.File]::Move($temp, $destination)
[void][Windows.Forms.MessageBox]::Show(
    "Verified ISO saved to:`n$destination`n`nOpen Rufus from rufus.ie. Select this ISO and your USB drive, verify the target can be erased, and start. Boot the target PC from that USB and choose Graphical install.",
    'AUIN installation media'
)
