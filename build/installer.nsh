; What the setup does beyond electron-builder's own template, which is in
; node_modules/app-builder-lib/templates/nsis. Its build takes every warning as an error, so nothing
; may be declared here and left unused. tests/unit/installer.test.ts reads this file; whether it
; really works is tried on Windows, with the finished setup (tests/install/setup.spec.ts).

; ---- The app that is running ---------------------------------------------------------------------
; The notes live in the tray, so nearly every update finds them running. The template asks first and
; then ends them by force: what was typed last is lost, and the next start says that the app did not
; close normally. So the setup has them end properly, and asks nothing. Only when they are still
; there after that (he chose to keep editing, or they hang) does the template's own question come.

; What that question is made of. The template leaves it out when there is a customCheckAppRunning.
!macro customHeader
  !include "getProcessInfo.nsh"
  Var pid
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    DetailPrint "$(appClosing)"
    ; How often to look, once they were told to end, whether they are gone.
    StrCpy $R2 0
    GetDLLVersion "$INSTDIR\${APP_EXECUTABLE_FILENAME}" $R1 $R3
    IntOp $R1 $R1 >> 16
    ${If} $R1 >= 1
      ; 1.0.0 and later quit when they are asked to, as from the tray.
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit'
      StrCpy $R2 15
    ${Else}
      !insertmacro endEarlierVersion
    ${EndIf}
    ${DoWhile} $R2 > 0
      Sleep 500
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${If} $R0 != 0
        ${Break}
      ${EndIf}
      IntOp $R2 $R2 - 1
    ${Loop}
    !insertmacro _CHECK_APP_RUNNING
    ClearErrors
  ${EndIf}
!macroend

; 0.9 and older cannot be asked. What they know is Windows ending the session: they store what is
; being typed and note that they were closed properly. So their window gets the two messages Windows
; sends then, and in between their pages are ended: a page that is gone has everything it keeps for
; itself written to the disk at once (a write-up that was not placed yet), which otherwise can take a
; minute. Then the rest is ended. With their window not found, the template's question comes.
!macro endEarlierVersion
  StrCpy $R3 ""
  ${Do}
    FindWindow $R3 "Chrome_WidgetWin_1" "${PRODUCT_NAME}" "" $R3
    ${If} $R3 == 0
      ${Break}
    ${EndIf}
    ; A browser's window can have that name too, and would close for these messages: only the app's own.
    System::Call 'user32::GetWindowThreadProcessId(p R3, *i .R4)'
    System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i R4) p .R5'
    System::Call 'kernel32::QueryFullProcessImageNameW(p R5, i 0, w .R6, *i ${NSIS_MAX_STRLEN})'
    System::Call 'kernel32::CloseHandle(p R5)'
    ${If} $R6 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      SendMessage $R3 0x0011 0 1 /TIMEOUT=3000 ; WM_QUERYENDSESSION, for an update
      Sleep 1500
      ${If} $IsPowerShellAvailable == 0
        nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR', 'CurrentCultureIgnoreCase') -and $$_.CommandLine -like '*--type=renderer*'} | % { Stop-Process -Id $$_.ProcessId -Force }"`
        Pop $R7
        Sleep 1000
      ${EndIf}
      SendMessage $R3 0x0016 1 1 /TIMEOUT=3000 ; WM_ENDSESSION
      Sleep 500
      ; Without PowerShell this ends every "Trading Notes.exe" but the one with this number, and does
      ; nothing at all without a number. The setup itself has another name, so none is left out.
      StrCpy $pid 0
      !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
      StrCpy $R2 5
      ${Break}
    ${EndIf}
  ${Loop}
!macroend

; ---- Questions -----------------------------------------------------------------------------------
; "Only for me, or for everyone?" is asked only on a computer that has it for everyone. Else it is
; for him, in the folder it is in already.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $hasPerMachineInstallation == "0"
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend

; ---- Q's shortcuts, and what is left behind ------------------------------------------------------
; Separate pinnable launcher, shared single-instance app and local journal.
; The app's taskbar identity and relaunch arguments match these shortcuts on the Q tab.
!macro customInstall
  CreateShortCut "$SMPROGRAMS\Q - Local AI Setup.lnk" "$INSTDIR\resources\q-local\Q-Local-Setup.exe" "" "$INSTDIR\resources\app.asar.unpacked\resources\q.ico" 0 "" "" "Check this PC and optionally set up local questions and chart review"
  CreateShortCut "$SMPROGRAMS\Q - Trading Notes.lnk" "$appExe" "--q" "$INSTDIR\resources\app.asar.unpacked\resources\q.ico" 0 "" "" "Ask Q about a setup or review your journal"
  WinShell::SetLnkAUMI "$SMPROGRAMS\Q - Trading Notes.lnk" "com.tradingnotes.app.q"
  ${IfNot} ${isNoDesktopShortcut}
    ${If} $keepShortcuts == "false"
    ${OrIf} ${FileExists} "$DESKTOP\Q - Trading Notes.lnk"
      CreateShortCut "$DESKTOP\Q - Trading Notes.lnk" "$appExe" "--q" "$INSTDIR\resources\app.asar.unpacked\resources\q.ico" 0 "" "" "Ask Q about a setup or review your journal"
      WinShell::SetLnkAUMI "$DESKTOP\Q - Trading Notes.lnk" "com.tradingnotes.app.q"
    ${EndIf}
  ${EndIf}
  ; The template keeps a copy of the whole setup for an updater this app does not have: 300 MB.
  ${If} $installMode == "all"
    SetShellVarContext current
  ${EndIf}
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  ${StdUtils.GetParentPath} $R5 "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$R5"
  ${If} $installMode == "all"
    SetShellVarContext all
  ${EndIf}
  ClearErrors
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\Q - Local AI Setup.lnk"
  ${IfNot} ${isKeepShortcuts}
    WinShell::UninstAppUserModelId "com.tradingnotes.app.q"
    WinShell::UninstShortcut "$SMPROGRAMS\Q - Trading Notes.lnk"
    WinShell::UninstShortcut "$DESKTOP\Q - Trading Notes.lnk"
    Delete "$SMPROGRAMS\Q - Trading Notes.lnk"
    Delete "$DESKTOP\Q - Trading Notes.lnk"
  ${EndIf}
  ; Start with Windows, and whether Windows' own switch for it is off: gone with the app, kept by an update.
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
  ${EndIf}
!macroend
