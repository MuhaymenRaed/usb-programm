# The eyes and hands of the setup runner (see watcher.js).
#
# Answers questions about processes and windows, one JSON line in, one JSON line
# out, for as long as its input stays open. It decides nothing: which processes
# belong to a setup and which button is pressed is worked out in processTree.js
# and wizard.js, where it can be tested. It starts nothing and changes nothing on
# the PC either; it can press a button in a setup's window, bring that window to
# the front, and end a setup when the technician says so.
#
# Windows PowerShell 5.1, which every Windows 10 and 11 has. ASCII only: without
# a byte order mark, 5.1 reads anything else as the local code page.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -AssemblyName System.Web.Extensions
$json = [System.Web.Script.Serialization.JavaScriptSerializer]::new()
$json.MaxJsonLength = 16MB

$utf8 = [System.Text.UTF8Encoding]::new($false)
$reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
$writer = [System.IO.StreamWriter]::new([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true

$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

# -- Processes ---------------------------------------------------------------

$known = @{}
$lastLook = [DateTime]::MinValue

# Windows is asked for the whole table only when a process appeared that has not
# been seen before, and every few seconds in case a number was handed out again.
#
# The answer is either the new table or who is alive, never what the two have in
# common. Making the table takes half a second, and a setup that starts another
# program and leaves meanwhile is only in the one, and that program only in the
# other: the setup would seem to be over.
function Get-Processes($wanted) {
  $alive = @{}
  $news = ([DateTime]::UtcNow - $script:lastLook).TotalSeconds -gt 5
  foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
    $alive[$p.Id] = $p
    if (-not $script:known.ContainsKey($p.Id)) { $news = $true }
  }
  $list = [System.Collections.ArrayList]::new()
  if ($news) {
    $script:known = @{}
    foreach ($w in (Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, ExecutablePath, CreationDate)) {
      $started = 0
      if ($w.CreationDate) { $started = [long]($w.CreationDate.ToUniversalTime() - $epoch).TotalMilliseconds }
      $entry = @([int]$w.ProcessId, [int]$w.ParentProcessId, [string]$w.ExecutablePath, $started)
      $script:known[$entry[0]] = $entry
      [void]$list.Add($entry)
    }
    $script:lastLook = [DateTime]::UtcNow
  } else {
    foreach ($id in $alive.Keys) { [void]$list.Add($script:known[$id]) }
  }
  # How much work the interesting ones have done; the rest is not asked.
  $busy = @{}
  foreach ($id in $wanted) {
    if ($alive.ContainsKey([int]$id)) {
      try { $busy["$id"] = [long]$alive[[int]$id].TotalProcessorTime.TotalMilliseconds } catch { }
    }
  }
  foreach ($p in $alive.Values) { $p.Dispose() }
  return @{ list = $list; busy = $busy }
}

# -- Windows -----------------------------------------------------------------

$automation = $false
$elements = @{}

function Initialize-Automation {
  if ($script:automation) { return }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, UIAutomationClientsideProviders
  # Without these providers the classic controls nearly every setup is made of
  # come out as nameless panes. They should load by themselves, but the library
  # looks for whoever called it, trips over PowerShell the first time - and only
  # the first time.
  $providers = [UIAutomationClientsideProviders.UIAutomationClientSideProviders].Assembly.GetName()
  foreach ($try in 1, 2) {
    try { [System.Windows.Automation.ClientSettings]::RegisterClientSideProviderAssembly($providers); break } catch { }
  }
  $script:automation = $true

  $ae = [System.Windows.Automation.AutomationElement]
  $ct = [System.Windows.Automation.ControlType]
  $script:kinds = @{
    $ct::Button.Id = 'button'; $ct::CheckBox.Id = 'check'; $ct::RadioButton.Id = 'radio'
    $ct::ComboBox.Id = 'combo'; $ct::Edit.Id = 'edit'; $ct::ProgressBar.Id = 'progress'
    $ct::Text.Id = 'text'; $ct::Document.Id = 'text'
  }
  [System.Windows.Automation.Condition[]]$conditions = @($script:kinds.Keys | ForEach-Object {
    [System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty, [System.Windows.Automation.ControlType]::LookupById($_))
  })
  $script:interesting = [System.Windows.Automation.OrCondition]::new($conditions)

  # Everything is fetched in one go: asking a window for one property at a time
  # is what makes automation slow.
  $script:cache = [System.Windows.Automation.CacheRequest]::new()
  foreach ($property in $ae::NameProperty, $ae::ControlTypeProperty, $ae::IsEnabledProperty, $ae::IsOffscreenProperty, $ae::AutomationIdProperty) {
    $script:cache.Add($property)
  }
  $script:cache.Add([System.Windows.Automation.TogglePattern]::ToggleStateProperty)
  $script:cache.Add([System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty)
}

# The buttons Windows draws in a title bar are not part of the page.
$frame = 'Close', 'Minimize', 'Maximize', 'Restore', 'Help', 'Minimize-Restore', 'Maximize-Restore'

function Get-Page($window, $prefix) {
  $ae = [System.Windows.Automation.AutomationElement]
  $controls = [System.Collections.ArrayList]::new()
  $words = [System.Text.StringBuilder]::new()
  $found = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $script:interesting)
  $n = 0
  foreach ($element in $found) {
    if ($n -ge 150) { break }
    if ($element.Cached.IsOffscreen) { continue }
    $kind = $script:kinds[$element.Cached.ControlType.Id]
    $name = [string]$element.Cached.Name
    if ($kind -eq 'text') {
      if ($words.Length -lt 4000) { [void]$words.Append($name).Append("`n") }
      continue
    }
    if ($kind -eq 'button' -and $frame -contains $element.Cached.AutomationId) { continue }
    $on = $false
    if ($kind -eq 'check') {
      $state = $element.GetCachedPropertyValue([System.Windows.Automation.TogglePattern]::ToggleStateProperty)
      $on = "$state" -eq 'On'
    } elseif ($kind -eq 'radio') {
      $on = $element.GetCachedPropertyValue([System.Windows.Automation.SelectionItemPattern]::IsSelectedProperty) -eq $true
    }
    $n += 1
    $id = "$prefix.$n"
    $script:elements[$id] = $element
    [void]$controls.Add(@{ id = $id; type = $kind; name = $name; enabled = [bool]$element.Cached.IsEnabled; on = $on })
  }
  return @{ controls = $controls; text = $words.ToString() }
}

# Every open window of these processes, dialogs standing in front of their owner
# included, each described the way wizard.js expects a page.
function Get-Windows($ids) {
  Initialize-Automation
  $script:elements = @{}
  $ae = [System.Windows.Automation.AutomationElement]
  $ct = [System.Windows.Automation.ControlType]
  $isWindow = [System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty, $ct::Window)
  $list = [System.Collections.ArrayList]::new()
  $queue = [System.Collections.Queue]::new()

  foreach ($id in $ids) {
    $mine = [System.Windows.Automation.PropertyCondition]::new($ae::ProcessIdProperty, [int]$id)
    foreach ($window in $ae::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $mine)) { $queue.Enqueue(@($window, [int]$id)) }
  }

  $scope = $script:cache.Activate()
  try {
    while ($queue.Count -gt 0 -and $list.Count -lt 12) {
      $window, $owner = $queue.Dequeue()
      try {
        $current = $window.Current
        $bounds = $current.BoundingRectangle
        if ($current.IsOffscreen -or $bounds.IsEmpty -or $bounds.Width -lt 40 -or $bounds.Height -lt 20) { continue }
        foreach ($inner in $window.FindAll([System.Windows.Automation.TreeScope]::Children, $isWindow)) { $queue.Enqueue(@($inner, $owner)) }
        $handle = $current.NativeWindowHandle
        $page = Get-Page $window "$handle"
        $script:elements["$handle"] = $window
        [void]$list.Add(@{
          window = $handle; pid = $owner; title = [string]$current.Name; enabled = [bool]$current.IsEnabled
          text = $page.text; controls = $page.controls
        })
      } catch { } # closed while it was being looked at
    }
  } finally { $scope.Dispose() }
  return @{ windows = $list }
}

function Invoke-Step($what, $id) {
  $element = $script:elements[$id]
  if (-not $element) { return @{ done = $false } }
  $pattern = $null
  if ($what -eq 'press') {
    if (-not $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { return @{ done = $false } }
    $pattern.Invoke()
    return @{ done = $true }
  }
  $wanted = $what -eq 'select'
  if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) {
    if ($wanted) { $pattern.Select() }
    return @{ done = $wanted }
  }
  if ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) {
    if (("$($pattern.Current.ToggleState)" -eq 'On') -ne $wanted) { $pattern.Toggle() }
    return @{ done = $true }
  }
  return @{ done = $false }
}

function Show-Window($handle) {
  Initialize-Automation
  $element = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$handle)
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) {
    if ("$($pattern.Current.WindowVisualState)" -eq 'Minimized') {
      $pattern.SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Normal)
    }
  }
  try { $element.SetFocus() } catch { }
  $shell = New-Object -ComObject WScript.Shell
  return @{ done = [bool]$shell.AppActivate($element.Current.ProcessId) }
}

# -- Installed programs ------------------------------------------------------

# What "Apps & features" lists, in one line each: enough to see what was added.
function Get-Installed {
  $places = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
  $list = [System.Collections.ArrayList]::new()
  foreach ($place in $places) {
    if (-not (Test-Path -LiteralPath $place)) { continue }
    foreach ($key in (Get-Item -LiteralPath $place).GetSubKeyNames()) {
      $entry = (Get-Item -LiteralPath $place).OpenSubKey($key)
      if (-not $entry) { continue }
      [void]$list.Add("$place|$key|$($entry.GetValue('DisplayName'))|$($entry.GetValue('DisplayVersion'))|$($entry.GetValue('InstallDate'))")
      $entry.Close()
    }
  }
  return @{ list = $list }
}

function Stop-Processes($ids) {
  $ended = 0
  foreach ($id in $ids) {
    try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop; $ended += 1 } catch { }
  }
  return @{ ended = $ended }
}

# -- One question at a time --------------------------------------------------

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [System.Security.Principal.WindowsPrincipal]::new($identity)
$writer.WriteLine($json.Serialize(@{
  ready = $true
  user = [string]$identity.User.Value
  admin = $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
}))

while ($null -ne ($line = $reader.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $ask = $json.DeserializeObject($line)
    $id = $ask['id']
    $answer = switch ($ask['op']) {
      'processes' { Get-Processes $ask['pids'] }
      'windows' { Get-Windows $ask['pids'] }
      'step' { Invoke-Step $ask['do'] $ask['control'] }
      'show' { Show-Window $ask['window'] }
      'installed' { Get-Installed }
      'stop' { Stop-Processes $ask['pids'] }
      default { throw "unknown question: $($ask['op'])" }
    }
    # What comes out of a function is wrapped by PowerShell; the serializer
    # wants the thing itself.
    $writer.WriteLine($json.Serialize(@{ id = $id; ok = $true; answer = $answer.PSObject.BaseObject }))
  } catch {
    $writer.WriteLine($json.Serialize(@{ id = $id; ok = $false; error = "$($_.Exception.Message)" }))
  }
}
