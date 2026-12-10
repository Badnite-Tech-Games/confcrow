; Per-user installer: no administrator rights needed. makensis runs with build/win as the working folder.
Unicode true
!include "MUI2.nsh"
!cd "${__FILEDIR__}\..\build\win"

Name "Confcrow"
OutFile "..\..\release\Confcrow-${VERSION}-windows-x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Confcrow"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Confcrow" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Confcrow"

!define MUI_ICON "Confcrow\confcrow.ico"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\confcrow.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Turkish"

Section
  ; a silent update starts while the app is still closing: wait until its file is free
  StrCpy $0 0
  wait:
    Delete "$INSTDIR\confcrow.exe"
    IfFileExists "$INSTDIR\confcrow.exe" 0 free
    Sleep 500
    IntOp $0 $0 + 1
    IntCmp $0 60 0 wait
    Abort
  free:
  SetOutPath "$INSTDIR"
  File /r "Confcrow\*"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Confcrow.lnk" "$INSTDIR\confcrow.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Confcrow"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "badnite.tech"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\confcrow.ico"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\uninstall.exe"'
SectionEnd

Section "Uninstall"
  ; Only files we installed, never the whole folder.
  Delete "$INSTDIR\confcrow.exe"
  Delete "$INSTDIR\confcrow.ico"
  Delete "$INSTDIR\confcrow.png"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD-PARTY.md"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\README.tr.md"
  Delete "$INSTDIR\licenses\*.txt"
  RMDir "$INSTDIR\licenses"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Confcrow.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
SectionEnd
