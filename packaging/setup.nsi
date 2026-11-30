; Spotifast CLI installer (Windows) — NSIS
Unicode true
!include "MUI2.nsh"
!include "WinMessages.nsh"

!define APPNAME "Spotifast"
!define COMPANY "Spotifast"
!define VERSION "0.0.4"
!define INSTKEY "Software\Spotifast"

Name "${APPNAME} ${VERSION}"
OutFile "..\setup.exe"
InstallDir "$LOCALAPPDATA\Spotifast"
RequestExecutionLevel user

!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "..\LICENSE"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\spotifast.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS "-h"
!define MUI_FINISHPAGE_RUN_TEXT "Jalankan spotifast -h (uji)"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Indonesian"

Section "Install" SecMain
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /oname=spotifast.exe "..\cli\dist\spotifast-windows-amd64"
  File "..\LICENSE"
  File "..\README.md"

  SetOutPath "$INSTDIR\Themes"
  File /r /x .git "..\cli\Themes\*"
  SetOutPath "$INSTDIR\Extensions"
  File /r /x .git "..\cli\Extensions\*"
  SetOutPath "$INSTDIR\CustomApps"
  File /r /x .git "..\cli\CustomApps\*"
  SetOutPath "$INSTDIR\jsHelper"
  File "..\cli\jsHelper\spicetifyWrapper.js"
  SetOutPath "$INSTDIR\web"
  File /r /x .git "..\web\*"

  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${INSTKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifast" \
    "DisplayName" "${APPNAME} ${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifast" \
    "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifast" \
    "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifast" \
    "NoRepair" 1

  Push "$INSTDIR"
  Call AddToPath
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Push "$INSTDIR"
  Call un.RemoveFromPath
  Delete "$INSTDIR\uninstall.exe"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${INSTKEY}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifast"
SectionEnd

; --- PATH helpers -----------------------------------------------
Function StrStr
  Exch $0
  Exch
  Exch $1
  Push $2
  Push $3
  Push $4
  StrCpy $2 -1
  IntOp $2 $2 + 1
  StrCpy $3 $0 $2
  StrCmp $3 "" +4
  StrCpy $4 $1 $2
  StrCmp $3 $4 0 -4
  StrCpy $0 $1 "" $2
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function AddToPath
  Exch $0
  Push $1
  ReadRegStr $1 HKCU "Environment" "Path"
  StrCmp $1 "" AddNew 0
  Push "$0;"
  Push "$1;"
  Call StrStr
  Pop $1
  StrCmp $1 "" DoAppend
  Goto Done
AddNew:
  StrCpy $1 "$0"
  Goto WriteIt
DoAppend:
  ReadRegStr $1 HKCU "Environment" "Path"
  StrCpy $1 "$1;$0"
WriteIt:
  WriteRegExpandStr HKCU "Environment" "Path" $1
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment"
Done:
  Pop $1
  Pop $0
FunctionEnd

Function un.StrStr
  Exch $0
  Exch
  Exch $1
  Push $2
  Push $3
  Push $4
  StrCpy $2 -1
  IntOp $2 $2 + 1
  StrCpy $3 $0 $2
  StrCmp $3 "" +4
  StrCpy $4 $1 $2
  StrCmp $3 $4 0 -4
  StrCpy $0 $1 "" $2
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function un.RemoveFromPath
  Exch $0
  Push $1
  Push $2
  Push $3
  ReadRegStr $1 HKCU "Environment" "Path"
  StrCpy $2 ";$0"
  Push $1
  Push $2
  Call un.StrStr
  Pop $1
  StrCmp $1 "" Skip1
  StrLen $3 $1
  StrCpy $2 $1 $3 1
  StrCmp $2 ";" Skip1 0
  StrCpy $2 $1 "" 1
  StrCpy $1 "$0$2"
Skip1:
  StrCpy $2 "$0;"
  Push $1
  Push $2
  Call un.StrStr
  Pop $1
  StrCmp $1 "" WriteIt
  StrLen $3 $1
  StrCpy $2 $1 "" $3
  Push $2
  Push "$0;"
  Call un.StrStr
  Pop $2
  StrCmp $2 "" Skip2
  StrCpy $1 "$2"
Skip2:
WriteIt:
  WriteRegExpandStr HKCU "Environment" "Path" $1
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment"
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

