; WeAGENT — самодостаточный NSIS-установщик службы Windows.
; Обязательные параметры компиляции: AGENT_EXE и OUTPUT_INSTALLER.
; DEFAULT_SERVER/DEFAULT_CONTACT задают редактируемые начальные значения полей.

Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel admin
Name "WeAGENT"
Caption "Установка WeAGENT"
BrandingText "WeCRM"
OutFile "${OUTPUT_INSTALLER}"
InstallDir "$PROGRAMFILES64\WeAGENT"
InstallDirRegKey HKLM "SOFTWARE\WeCRM\Agent" "InstallDir"
XPStyle on

!ifndef AGENT_EXE
  !error "AGENT_EXE is required"
!endif
!ifndef OUTPUT_INSTALLER
  !error "OUTPUT_INSTALLER is required"
!endif
!ifndef DEFAULT_SERVER
  !define DEFAULT_SERVER "https://welans.cc"
!endif
!ifndef DEFAULT_CONTACT
  !define DEFAULT_CONTACT ""
!endif

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "nsDialogs.nsh"

LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"

Var ServerUrl
Var ContactKey
Var ConfigValid
Var ConfigDialog
Var ServerText
Var ContactText

Function IsDigit
  ; Вход: $9 — один символ. Выход: $8 — 1 для цифры, иначе 0.
  StrCmp $9 "0" digit
  StrCmp $9 "1" digit
  StrCmp $9 "2" digit
  StrCmp $9 "3" digit
  StrCmp $9 "4" digit
  StrCmp $9 "5" digit
  StrCmp $9 "6" digit
  StrCmp $9 "7" digit
  StrCmp $9 "8" digit
  StrCmp $9 "9" digit
  StrCpy $8 "0"
  Return
  digit:
    StrCpy $8 "1"
  Return
FunctionEnd

Function ValidateConfig
  ; ID строго в формате 000-000-000: 11 символов, дефисы на позициях 3 и 7.
  StrCpy $ConfigValid "0"
  StrCmp $ServerUrl "" invalid
  StrLen $0 $ContactKey
  StrCmp $0 11 length_ok invalid
  length_ok:
  StrCpy $1 $ContactKey 1 3
  StrCmp $1 "-" hyphen3_ok invalid
  hyphen3_ok:
  StrCpy $1 $ContactKey 1 7
  StrCmp $1 "-" hyphen7_ok invalid
  hyphen7_ok:
  StrCpy $0 0
  char_loop:
    IntCmp $0 11 valid
    IntCmp $0 3 next_char
    IntCmp $0 7 next_char
    StrCpy $9 $ContactKey 1 $0
    Call IsDigit
    StrCmp $8 "1" next_char invalid
  next_char:
    IntOp $0 $0 + 1
    GoTo char_loop
  valid:
    StrCpy $ConfigValid "1"
    Return
  invalid:
    StrCpy $ConfigValid "0"
FunctionEnd

Function .onInit
  SetRegView 64
  StrCpy $ServerUrl "${DEFAULT_SERVER}"
  StrCpy $ContactKey "${DEFAULT_CONTACT}"

  ; Параметры нужны также для автоматического smoke-теста в Windows CI.
  ClearErrors
  ${GetOptions} $CMDLINE "/SERVER=" $0
  IfErrors no_server_override
  StrCpy $ServerUrl $0
  no_server_override:
  ClearErrors
  ${GetOptions} $CMDLINE "/CONTACT=" $0
  IfErrors no_contact_override
  StrCpy $ContactKey $0
  no_contact_override:
FunctionEnd

Function ConfigPageCreate
  nsDialogs::Create 1018
  Pop $ConfigDialog
  ${If} $ConfigDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 20u "Введите адрес сервера WeCRM и ID контакта из его карточки. Оба значения можно изменить перед установкой."
  Pop $0
  ${NSD_CreateLabel} 0 30u 100% 12u "Адрес сервера WeCRM"
  Pop $0
  ${NSD_CreateText} 0 44u 100% 14u $ServerUrl
  Pop $ServerText
  ${NSD_CreateLabel} 0 70u 100% 12u "ID контакта для агента (формат 000-000-000)"
  Pop $0
  ${NSD_CreateText} 0 84u 100% 14u $ContactKey
  Pop $ContactText
  ${NSD_CreateLabel} 0 108u 100% 28u "Для установки нужны права администратора. Агент будет установлен как автоматически запускаемая служба Windows."
  Pop $0

  nsDialogs::Show
FunctionEnd

Function ConfigPageLeave
  ${NSD_GetText} $ServerText $ServerUrl
  ${NSD_GetText} $ContactText $ContactKey
  Call ValidateConfig
  StrCmp $ConfigValid "1" config_ok
  MessageBox MB_OK|MB_ICONEXCLAMATION "Укажите адрес сервера и корректный ID контакта в формате 000-000-000." /SD IDOK
  Abort
  config_ok:
FunctionEnd

Page custom ConfigPageCreate ConfigPageLeave
Page directory
Page instfiles

Section "WeAGENT" SEC01
  Call ValidateConfig
  StrCmp $ConfigValid "1" config_valid
  SetErrorLevel 2
  MessageBox MB_OK|MB_ICONEXCLAMATION "Установка остановлена: ID контакта должен иметь формат 000-000-000." /SD IDOK
  Quit
  config_valid:

  SetShellVarContext all
  SetOutPath "$INSTDIR"

  ; Корректно обновляем существующую установку: сначала останавливаем службу.
  IfFileExists "$INSTDIR\WeAGENT.exe" 0 no_old_agent
    nsExec::ExecToLog '"$INSTDIR\WeAGENT.exe" stop'
    Sleep 3000
    ; Если WMI/HTTP ещё завершался, не даём старому onefile-процессу
    ; удерживать службу в StopPending во время повторной установки.
    nsExec::ExecToLog 'taskkill.exe /F /IM WeAGENT.exe'
    nsExec::ExecToLog '"$INSTDIR\WeAGENT.exe" remove'
    Sleep 1000
  no_old_agent:
  nsExec::ExecToLog 'sc.exe stop WecrmAgent'
  nsExec::ExecToLog 'sc.exe delete WecrmAgent'
  Sleep 1000

  File "/oname=WeAGENT.exe" "${AGENT_EXE}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  WriteRegStr HKLM "SOFTWARE\WeCRM\Agent" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "SOFTWARE\WeCRM\Agent" "ServerUrl" "$ServerUrl"
  WriteRegStr HKLM "SOFTWARE\WeCRM\Agent" "ContactKey" "$ContactKey"
  WriteRegStr HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "DisplayName" "WeAGENT — агент WeCRM"
  WriteRegStr HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "DisplayVersion" "1.1.1"
  WriteRegStr HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "Publisher" "WeCRM"
  WriteRegStr HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "NoModify" 1
  WriteRegDWORD HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT" "NoRepair" 1

  FileOpen $0 "$DESKTOP\WeLANS Тех поддержка.url" w
  FileWrite $0 "[InternetShortcut]$\r$\n"
  FileWrite $0 "URL=$ServerUrl$\r$\n"
  FileWrite $0 "IconFile=$ServerUrl/favicon.ico$\r$\n"
  FileWrite $0 "IconIndex=0$\r$\n"
  FileClose $0

  nsExec::ExecToStack '"$INSTDIR\WeAGENT.exe" install'
  Pop $0
  Pop $1
  StrCmp $0 "0" service_installed
  SetErrorLevel 3
  MessageBox MB_OK|MB_ICONSTOP "Не удалось установить службу WecrmAgent.$\r$\n$1" /SD IDOK
  Quit
  service_installed:

  nsExec::ExecToLog 'sc.exe config WecrmAgent start= auto'
  nsExec::ExecToLog 'sc.exe failure WecrmAgent reset= 0 actions= restart/5000/restart/10000/restart/30000'
  nsExec::ExecToLog 'sc.exe description WecrmAgent "Reports computer and system information to WeCRM"'

  nsExec::ExecToStack '"$INSTDIR\WeAGENT.exe" start'
  Pop $0
  Pop $1
  StrCmp $0 "0" service_started
  SetErrorLevel 4
  MessageBox MB_OK|MB_ICONSTOP "Служба установлена, но не запустилась.$\r$\n$1" /SD IDOK
  Quit
  service_started:

  ; Первый отчёт не отменяет установку: служба продолжит попытки самостоятельно.
  nsExec::ExecToStack '"$INSTDIR\WeAGENT.exe" debug'
  Pop $0
  Pop $1
  StrCmp $0 "0" report_ok
  MessageBox MB_OK|MB_ICONEXCLAMATION "WeAGENT установлен и запущен, но первый отчёт пока не отправлен. Служба повторит попытку автоматически.$\r$\n$1" /SD IDOK
  report_ok:
  SetErrorLevel 0
SectionEnd

UninstallText "Удалить WeAGENT и остановить службу WecrmAgent?"
UninstallCaption "Удаление WeAGENT"
UninstPage instfiles

Section "Uninstall"
  SetShellVarContext all
  SetRegView 64
  IfFileExists "$INSTDIR\WeAGENT.exe" 0 no_installed_agent
    nsExec::ExecToLog '"$INSTDIR\WeAGENT.exe" stop'
    Sleep 3000
    ; Если WMI/HTTP ещё завершался, не даём старому onefile-процессу
    ; удерживать службу в StopPending во время повторной установки.
    nsExec::ExecToLog 'taskkill.exe /F /IM WeAGENT.exe'
    nsExec::ExecToLog '"$INSTDIR\WeAGENT.exe" remove'
    Sleep 1000
  no_installed_agent:
  nsExec::ExecToLog 'sc.exe stop WecrmAgent'
  nsExec::ExecToLog 'sc.exe delete WecrmAgent'
  Sleep 1000

  Delete "$INSTDIR\WeAGENT.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\WeLANS Тех поддержка.url"
  DeleteRegKey HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\WeAGENT"
  ; ServerUrl/ContactKey/DeviceKey/Token сохраняются для последующей переустановки.
  SetErrorLevel 0
SectionEnd
