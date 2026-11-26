# Richtet unter Windows eine Aufgabe ein, die den Notentracker im Hintergrund startet.
#   Einrichten:  powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1
#   Entfernen:   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1 -Remove
# Als Administrator ausgeführt startet die App schon beim Hochfahren, sonst bei der Anmeldung.
param([switch]$Remove, [int]$Port = 4000)

$ErrorActionPreference = 'Stop'
$name = 'Notentracker'

if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $name
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
}
if ($Remove) { Write-Output 'Autostart entfernt.'; return }

$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$user = "$env:USERDOMAIN\$env:USERNAME"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)

# conhost --headless: läuft ohne sichtbares Fenster
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
  -Argument "--headless `"$node`" server\server.js --port=$Port" -WorkingDirectory $root

if ($admin) {
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
} else {
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
}

$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 `
  -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
  -Description 'Notentracker (nur lokal, Zugriff über Tailscale)' | Out-Null
Start-ScheduledTask -TaskName $name

$when = if ($admin) { 'beim Hochfahren' } else { 'bei deiner Anmeldung' }
Write-Output "Autostart eingerichtet (Start $when, Port $Port)."
