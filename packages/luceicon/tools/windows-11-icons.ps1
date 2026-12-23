#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or [Environment]::OSVersion.Version.Build -lt 22000) {
    throw 'The native icon example requires Windows 11.'
}

$root = Split-Path -Parent $PSScriptRoot
$repository = Split-Path -Parent (Split-Path -Parent $root)
$destination = Join-Path $root 'windows-11'
$providersDestination = Join-Path $root 'windows-11-providers'
$system = [Environment]::SystemDirectory

function Export-WindowsIcon([string]$Path, [string]$Source, [int]$Resource = 0) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path))
    if ($Source.EndsWith('.png')) {
        [IO.File]::Copy($Source, $Path, $true)
        return
    }
    $icon = [Drawing.Icon]::ExtractIcon($Source, $Resource, 256)
    if (!$icon) { throw "Missing icon in $Source at $Resource for $Path" }
    try {
        $bitmap = $icon.ToBitmap()
        try { $bitmap.Save($Path, [Drawing.Imaging.ImageFormat]::Png) }
        finally { $bitmap.Dispose() }
    } finally { $icon.Dispose() }
}

function Save-IconPack([string]$Directory, [string]$Name, [Collections.IDictionary]$Icons) {
    $manifestPath = Join-Path $Directory 'manifest.json'
    $previous = if (Test-Path -LiteralPath $manifestPath) {
        (Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json -AsHashtable).icons.Values
    }
    $manifest = [ordered]@{ format = 'luceicon/2'; name = $Name; icons = $Icons }
    $manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $manifestPath -Encoding utf8NoBOM
    foreach ($image in Get-ChildItem -LiteralPath $Directory -Recurse -File -Filter '*.png') {
        $relative = [IO.Path]::GetRelativePath($Directory, $image.FullName).Replace('\', '/')
        if ($relative -in $previous -and $relative -notin $Icons.Values) {
            Remove-Item -LiteralPath $image.FullName
        }
    }
    Write-Host "${Name}: $($Icons.Count) icon mappings in $Directory"
}

$families = @{}
foreach ($entry in (Get-Content -Raw -LiteralPath (Join-Path $repository 'src/data/sources/windows-app.json') | ConvertFrom-Json)) {
    if ($entry.msix) { $families[$entry.id] = $entry.msix }
}
$installed = @{}
foreach ($package in Get-AppxPackage) { $installed[$package.PackageFamilyName] = $package }

$icons = [ordered]@{ 'Microsoft.FileExplorer' = 'icons/Microsoft.FileExplorer.png' }
Export-WindowsIcon (Join-Path $destination $icons['Microsoft.FileExplorer']) (Join-Path $env:SystemRoot 'explorer.exe')
foreach ($id in 'Microsoft.WindowsSettings', 'Microsoft.Calculator', 'Microsoft.Notepad', 'Microsoft.Paint', 'Microsoft.Photos', 'Microsoft.SnippingTool', 'Microsoft.StickyNotes', 'Microsoft.Store', 'Microsoft.WindowsTerminal') {
    $package = $installed[$families[$id]]
    if (!$package) { Write-Warning "Skipping $id (not installed)"; continue }
    $application = @((Get-AppxPackageManifest -Package $package.PackageFullName).Package.Applications.Application)[0]
    $logo = Join-Path $package.InstallLocation $application.VisualElements.Square44x44Logo
    $image = 'targetsize-256_altform-unplated.png', 'targetsize-256.png' |
        ForEach-Object { [IO.Path]::ChangeExtension($logo, $_) } |
        Where-Object { [IO.File]::Exists($_) } | Select-Object -First 1
    if (!$image) { Write-Warning "Skipping $id (no 256 px app icon)"; continue }
    $icons[$id] = "icons/$id.png"
    Export-WindowsIcon (Join-Path $destination $icons[$id]) $image
}

$resources = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'windows-11-icons.json') | ConvertFrom-Json
$providers = [ordered]@{}
foreach ($entry in $resources.PSObject.Properties) {
    $id = $entry.Name
    $source = $entry.Value
    $relative = "icons/$id.png"
    $providers.Add($id, $relative)
    foreach ($other in $source.also) { $providers.Add($other, $relative) }
    $path = Join-Path $providersDestination $relative
    $library = Join-Path $system $source.file
    $index = -$source.id
    if ($source.registered) {
        $key = Get-Item -LiteralPath "Registry::HKEY_CLASSES_ROOT\$($source.registered)\DefaultIcon" -ErrorAction SilentlyContinue
        $location = ${key}?.GetValue('')
        if ($location -match '^"?([A-Za-z]:\\.+\\msedge\.exe)"?,(-?\d+)$' -and [IO.File]::Exists($Matches[1])) {
            $library = $Matches[1]
            $index = [int]$Matches[2]
        } else {
            Write-Warning "$id uses the Windows document icon because $($source.registered) is unavailable."
        }
    }
    Export-WindowsIcon $path $library $index
    if ($source.common) {
        $icons[$id] = $relative
        Export-WindowsIcon (Join-Path $destination $relative) $path
    }
}
Save-IconPack $destination 'Windows 11' $icons
Save-IconPack $providersDestination 'Windows 11 · Providers' $providers
