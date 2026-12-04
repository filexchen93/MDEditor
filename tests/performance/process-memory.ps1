param([Parameter(Mandatory = $true)][string]$AppBinaryPath)
$ErrorActionPreference = 'Stop'
$binary = (Resolve-Path -LiteralPath $AppBinaryPath).Path
$apps = @(Get-Process -Name mdeditor -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $binary })
if ($apps.Count -ne 1) { throw "Expected one benchmark application process, found $($apps.Count)." }
$rootProcess = $apps[0]
$allProcesses = @(Get-CimInstance -ClassName Win32_Process)
$selected = @($rootProcess.Id)
for ($level = 0; $level -lt 20; $level++) {
  $children = @($allProcesses | Where-Object { $selected -contains [int]$_.ParentProcessId -and $selected -notcontains [int]$_.ProcessId } | ForEach-Object { [int]$_.ProcessId })
  if ($children.Count -eq 0) { break }
  $selected += $children
}
$entries = @()
foreach ($processId in $selected) {
  $item = Get-Process -Id $processId -ErrorAction SilentlyContinue
  if ($null -eq $item) { continue }
  $entries += [pscustomobject][ordered]@{
    pid = $item.Id
    name = $item.ProcessName
    workingSetBytes = $item.WorkingSet64
    privateBytes = $item.PrivateMemorySize64
  }
}
[ordered]@{
  capturedAt = [DateTimeOffset]::UtcNow.ToString('o')
  appStartedAtUnixMs = ([DateTimeOffset]$rootProcess.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds()
  applicationBinary = $rootProcess.Path
  applicationPid = $rootProcess.Id
  processCount = $entries.Count
  workingSetSumBytes = [long](($entries | Measure-Object -Property workingSetBytes -Sum).Sum)
  privateSumBytes = [long](($entries | Measure-Object -Property privateBytes -Sum).Sum)
  processes = $entries
} | ConvertTo-Json -Depth 5 -Compress
