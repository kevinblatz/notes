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
!macroend
