# Assemble an offline Windows x64 distribution from the verified allowlist.
param(
  [string]$NodeExe = (Get-Command node.exe).Source,
  [string]$License = 'outputs/node-LICENSE.txt',
  [string]$Destination = 'outputs/Silent-Lighthouse-Marine-Light-Windows-x64.zip'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
  $signature = Get-AuthenticodeSignature -LiteralPath $NodeExe
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'OpenJS Foundation') {
    throw 'Expected a signed OpenJS Node.js binary'
  }
  if ((& $NodeExe -p 'process.version+"/"+process.platform+"/"+process.arch') -ne 'v26.13.1/win32/x64') {
    throw 'This license and launcher are for Node.js v26.13.1 win32 x64'
  }
  if ((Get-FileHash -LiteralPath $License).Hash -ne '8E603AA87C70D36E497004F0DEC63111511CB61B7D65ACE12E10EA791599286C') {
    throw 'Use the unmodified LICENSE from nodejs/node v26.13.1'
  }
  & $NodeExe tools/verify-release.cjs
  if ($LASTEXITCODE) {throw 'Integrity check failed'}
  $release = Get-Content -Raw -LiteralPath game/runtime-release.json | ConvertFrom-Json
  $files = [ordered]@{
    'runtime/node.exe' = $NodeExe
    'runtime/LICENSE' = $License
    'THREE-LICENSE.txt' = 'game/vendor/three-LICENSE.txt'
    'game/runtime-release.json' = 'game/runtime-release.json'
    'tools/serve.cjs' = 'tools/serve.cjs'
    'tools/release-http.cjs' = 'tools/release-http.cjs'
  }
  foreach ($name in $release.files.PSObject.Properties.Name) { $files["game/$name"] = "game/$name" }
  $out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
  $zip = [IO.Compression.ZipFile]::Open($out, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($item in $files.GetEnumerator()) {
      $src = (Resolve-Path -LiteralPath $item.Value).Path
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$src,$item.Key)
    }
    $entry = $zip.CreateEntry('START-GAME.cmd')
    $stream = $entry.Open()
    try {
      $lines = @('@echo off','cd /d "%~dp0"','"runtime\node.exe" "tools\serve.cjs" %*','if errorlevel 1 pause','')
      $bytes = [Text.Encoding]::ASCII.GetBytes(($lines -join "`r`n"))
      $stream.Write($bytes,0,$bytes.Length)
    } finally { $stream.Dispose() }
  } finally { $zip.Dispose() }
  $zip = [IO.Compression.ZipFile]::OpenRead($out)
  try {
    if ($zip.Entries.Count -ne ($files.Count+1)) {throw 'Unexpected archive contents'}
    foreach ($item in $files.GetEnumerator()) {
      $stream = $zip.GetEntry($item.Key).Open()
      try {
        $hash = (Get-FileHash -InputStream $stream).Hash
        if ($hash -ne (Get-FileHash -LiteralPath $item.Value).Hash) {throw "ZIP mismatch $($item.Key)"}
      } finally { $stream.Dispose() }
    }
  } finally { $zip.Dispose() }
  Get-FileHash -LiteralPath $out
} finally { Pop-Location }
