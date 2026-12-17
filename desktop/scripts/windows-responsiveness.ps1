param([int]$ProcessId, [int]$DurationMs)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Use a disposable GitHub Windows runner.'
}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
$process = Get-Process -Id $ProcessId
if ($process.ProcessName -ne 'nod') { throw 'Expected the launched Nod process.' }
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$invoke = [System.Windows.Automation.InvokePattern]::Pattern
function Named($name) {
  [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $name)
}
function Search-Focused {
  $field = [System.Windows.Automation.AutomationElement]::FocusedElement
  $field -and $field.Current.ProcessId -eq $ProcessId -and $field.Current.Name -eq 'Search messages'
}
$search = Named 'Search chat'
$clear = Named 'Clear search'
do {
  Start-Sleep -Milliseconds 100
  $process.Refresh()
  if ($process.HasExited) { exit 2 }
  $handle = $process.MainWindowHandle
  if ($handle -eq [IntPtr]::Zero) { continue }
  try {
    $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $button = $window.FindFirst($descendants, $search)
  } catch [System.Windows.Automation.ElementNotAvailableException] {
    continue
  }
} until ($button -and $button.Current.IsEnabled -and -not $button.Current.IsOffscreen)
$button.GetCurrentPattern($invoke).Invoke()
while (-not (Search-Focused)) { Start-Sleep -Milliseconds 25 }
$clock = [Diagnostics.Stopwatch]::StartNew()
[Console]::WriteLine(0)
do {
  if (-not (Search-Focused)) { exit 3 }
  [System.Windows.Forms.SendKeys]::SendWait('7')
  do {
    Start-Sleep -Milliseconds 25
    $reset = $window.FindFirst($descendants, $clear)
  } until ($reset)
  [Console]::WriteLine($clock.ElapsedMilliseconds)
  Start-Sleep -Milliseconds 150
  $reset.GetCurrentPattern($invoke).Invoke()
  do {
    Start-Sleep -Milliseconds 25
  } while ($window.FindFirst($descendants, $clear) -or -not (Search-Focused))
  $last = $clock.ElapsedMilliseconds
  [Console]::WriteLine($last)
  if ($last -ge $DurationMs) { break }
  Start-Sleep -Milliseconds 150
} while ($true)
