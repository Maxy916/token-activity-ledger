param([Parameter(Mandatory=$true)][string]$NodePath,[switch]$PreserveHistory=$true,[switch]$RefreshSnapshot)
$ErrorActionPreference = 'Stop'
$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path.ToLowerInvariant()
$sha = [System.Security.Cryptography.SHA256]::Create()
try { $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($workspace))).Replace('-','').Substring(0,24) }
finally { $sha.Dispose() }
$mutex = [System.Threading.Mutex]::new($false,('Local\workbuddy-token-update-'+$hash))
$acquired = $false
$result = 1
try {
    try { $acquired = $mutex.WaitOne([TimeSpan]::FromMinutes(6)) }
    catch [System.Threading.AbandonedMutexException] { $acquired = $true }
    if (-not $acquired) { throw 'Timed out waiting for another update.' }
    $tempDir = Join-Path $workspace '.cache'
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    $env:TEMP = $tempDir
    $env:TMP = $tempDir
    $env:WORKBUDDY_MUTEX_HELD = '1'
    if ($PreserveHistory) { & $NodePath (Join-Path $PSScriptRoot 'daily-update.cjs') --preserve-history }
    else { & $NodePath (Join-Path $PSScriptRoot 'daily-update.cjs') }
    $result = $LASTEXITCODE
    if ($result -eq 0 -and $RefreshSnapshot) {
        & $NodePath (Join-Path $workspace 'workbuddysite/update.cjs')
        $result = $LASTEXITCODE
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
} finally {
    if ($acquired) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
exit $result
