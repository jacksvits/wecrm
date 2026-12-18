param(
  [Parameter(Mandatory = $true)][string]$AgentExe,
  [Parameter(Mandatory = $true)][string]$OutputDir
)

$ErrorActionPreference = 'Stop'
$TestServer = 'http://127.0.0.1:8765'
$TestContact = '123-456-789'
$Target = Join-Path $env:ProgramFiles 'WeAGENT'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Nsi = Join-Path $ScriptDir 'installer.nsi'
$Universal = Join-Path $OutputDir 'WeAGENT-Setup.exe'
$Personal = Join-Path $OutputDir "WeAGENT-$TestContact-Setup.exe"
$Invalid = Join-Path $OutputDir 'WeAGENT-Invalid-Setup.exe'

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

function Assert-True([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

function Build-Installer([string]$Contact, [string]$Output) {
  & makensis /V2 "/DDEFAULT_SERVER=$TestServer" "/DDEFAULT_CONTACT=$Contact" "/DAGENT_EXE=$AgentExe" "/DOUTPUT_INSTALLER=$Output" $Nsi
  Assert-True ($LASTEXITCODE -eq 0) "NSIS build failed: $Output"
  $bytes = [System.IO.File]::ReadAllBytes($Output)
  Assert-True ($bytes.Length -gt 1000000) "Installer is unexpectedly small: $Output"
  Assert-True ($bytes[0] -eq 0x4d -and $bytes[1] -eq 0x5a) "Installer is not a PE/MZ file: $Output"
}

function Invoke-Installer([string]$Path, [string[]]$Arguments) {
  Write-Host "RUN: $Path $($Arguments -join ' ')"
  $process = Start-Process -FilePath $Path -ArgumentList $Arguments -PassThru
  if (-not $process.WaitForExit(180000)) {
    $process.Kill()
    throw "Installer timed out: $Path"
  }
  Write-Host "EXIT $($process.ExitCode): $Path"
  return $process.ExitCode
}

function Assert-ServiceAbsent {
  $service = $null
  for ($i = 0; $i -lt 45; $i++) {
    $service = Get-Service -Name WecrmAgent -ErrorAction SilentlyContinue
    if (-not $service) { break }
    Start-Sleep -Seconds 2
  }
  if ($service) {
    & sc.exe queryex WecrmAgent
    Get-Process -Name WeAGENT, Uninstall -ErrorAction SilentlyContinue | Format-List Id, ProcessName, Path
    Get-ChildItem $Target -ErrorAction SilentlyContinue
    Get-Content (Join-Path $env:ProgramData 'WeCRM\agent.log') -Tail 40 -ErrorAction SilentlyContinue
  }
  Assert-True (-not $service) 'WecrmAgent service still exists'
  for ($i = 0; $i -lt 15 -and (Test-Path (Join-Path $Target 'WeAGENT.exe')); $i++) {
    Start-Sleep -Seconds 2
  }
}

function Assert-Installation([int]$ExitCode) {
  Write-Host "CHECK INSTALLATION: $(Get-Date -Format o)"
  Assert-True ($ExitCode -eq 0) "Installer returned $ExitCode"
  Assert-True (Test-Path (Join-Path $Target 'WeAGENT.exe')) 'Installed WeAGENT.exe is missing'
  Assert-True (Test-Path (Join-Path $Target 'Uninstall.exe')) 'Uninstall.exe is missing'
  $service = Get-Service -Name WecrmAgent -ErrorAction Stop
  for ($i = 0; $i -lt 30 -and $service.Status -in @('StartPending', 'StopPending'); $i++) {
    Start-Sleep -Seconds 2
    $service = Get-Service -Name WecrmAgent -ErrorAction Stop
  }
  if ($service.Status -ne 'Running') {
    & sc.exe queryex WecrmAgent
    Get-Content (Join-Path $env:ProgramData 'WeCRM\agent.log') -Tail 80 -ErrorAction SilentlyContinue
    Get-WinEvent -LogName Application -MaxEvents 30 -ErrorAction SilentlyContinue |
      Where-Object { $_.Message -match 'WecrmAgent|WeAGENT|Python' } |
      Select-Object TimeCreated, Id, LevelDisplayName, Message | Format-List
  }
  Assert-True ($service.Status -eq 'Running') "Service is not running: $($service.Status)"
  $config = Get-ItemProperty -Path 'HKLM:\SOFTWARE\WeCRM\Agent'
  Assert-True ($config.ServerUrl -eq $TestServer) "Unexpected ServerUrl: $($config.ServerUrl)"
  Assert-True ($config.ContactKey -eq $TestContact) "Unexpected ContactKey: $($config.ContactKey)"
}

# Onefile должен запускаться с PATH, в котором нет Python и каталога сборки.
$OldPath = $env:PATH
try {
  $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
  $helpOutput = (& $AgentExe --help 2>&1 | Out-String)
  # HandleCommandLine из pywin32 возвращает 1 для справки — это не сбой запуска.
  Assert-True ($LASTEXITCODE -eq 0 -or $LASTEXITCODE -eq 1) "Standalone agent --help failed: $LASTEXITCODE`n$helpOutput"
  Assert-True ($helpOutput -notmatch 'Traceback|No module named|failed to execute') "Standalone agent startup error: $helpOutput"
}
finally {
  $env:PATH = $OldPath
}

Build-Installer '' $Universal
Build-Installer $TestContact $Personal
Build-Installer '123-45-789' $Invalid

# Пустой и неверный ID обязаны остановить установку даже в silent-режиме.
$exitCode = Invoke-Installer $Universal @('/S')
Assert-True ($exitCode -ne 0) 'Universal installer accepted an empty contact ID'
$exitCode = Invoke-Installer $Invalid @('/S')
Assert-True ($exitCode -ne 0) 'Installer accepted a malformed contact ID'
Assert-ServiceAbsent
Assert-True (-not (Test-Path $Target)) 'Invalid installation created the target directory'

# Локальный HTTP endpoint: тест не создаёт фиктивных устройств в production CRM.
$HttpJob = Start-Job -ScriptBlock {
  $listener = New-Object System.Net.HttpListener
  $listener.Prefixes.Add('http://127.0.0.1:8765/')
  $listener.Start()
  try {
    while ($listener.IsListening) {
      $context = $listener.GetContext()
      $reader = New-Object System.IO.StreamReader($context.Request.InputStream, $context.Request.ContentEncoding)
      $null = $reader.ReadToEnd()
      $reader.Close()
      if ($context.Request.Url.AbsolutePath -eq '/api/agent/report') {
        $json = '{"ok":true,"deviceId":"ci-test","token":"0123456789abcdef0123456789abcdef0123456789abcdef"}'
      } else {
        $json = '{"ok":true}'
      }
      $buffer = [System.Text.Encoding]::UTF8.GetBytes($json)
      $context.Response.StatusCode = 200
      $context.Response.ContentType = 'application/json'
      $context.Response.ContentLength64 = $buffer.Length
      $context.Response.OutputStream.Write($buffer, 0, $buffer.Length)
      $context.Response.Close()
    }
  }
  finally {
    $listener.Stop()
    $listener.Close()
  }
}

try {
  Start-Sleep -Seconds 2
  Assert-True ($HttpJob.State -eq 'Running') "Local HTTP server did not start: $($HttpJob | Out-String)"

  # Персональная установка и повторная установка поверх существующей версии.
  $exitCode = Invoke-Installer $Personal @('/S')
  Assert-Installation $exitCode
  $exitCode = Invoke-Installer $Personal @('/S')
  Assert-Installation $exitCode
  Start-Sleep -Seconds 2
  $logPath = Join-Path $env:ProgramData 'WeCRM\agent.log'
  $successReports = @(Select-String -Path $logPath -Pattern 'HTTP 200' -ErrorAction SilentlyContinue)
  $comErrors = @(Select-String -Path $logPath -Pattern 'CoInitialize has not been called' -ErrorAction SilentlyContinue)
  Assert-True ($successReports.Count -gt 0) 'No successful report in agent.log'
  Assert-True ($comErrors.Count -eq 0) 'WMI worker COM initialization error in agent.log'
  $exitCode = Invoke-Installer (Join-Path $Target 'Uninstall.exe') @('/S')
  Assert-True ($exitCode -eq 0) 'Personal uninstall failed'
  Assert-ServiceAbsent
  Assert-True (-not (Test-Path (Join-Path $Target 'WeAGENT.exe'))) 'Personal agent was not removed'

  # Универсальный вариант получает ID через то же runtime-поле/параметр.
  $exitCode = Invoke-Installer $Universal @('/S', "/SERVER=`"$TestServer`"", "/CONTACT=`"$TestContact`"")
  Assert-Installation $exitCode
  $exitCode = Invoke-Installer (Join-Path $Target 'Uninstall.exe') @('/S')
  Assert-True ($exitCode -eq 0) 'Universal uninstall failed'
  Assert-ServiceAbsent
}
finally {
  Stop-Job $HttpJob -ErrorAction SilentlyContinue
  Remove-Job $HttpJob -Force -ErrorAction SilentlyContinue
  & sc.exe stop WecrmAgent 2>$null | Out-Null
  & sc.exe delete WecrmAgent 2>$null | Out-Null
  Remove-Item $Invalid -Force -ErrorAction SilentlyContinue
}

Write-Host 'WeAGENT standalone EXE and NSIS installer smoke tests passed.'
# finally содержит диагностический sc.exe delete для уже удалённой службы;
# не позволяем его ожидаемому коду ошибки перекрыть успешный результат теста.
exit 0
