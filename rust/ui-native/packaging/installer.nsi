; Spotifree (Rust native) — NSIS installer
; Output: Spotifree.setup.exe

!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "Spotifree"
OutFile "..\..\..\Spotifree.setup.exe"
InstallDir "$LOCALAPPDATA\Spotifree"
InstallDirRegKey HKCU "Software\Spotifree" ""

RequestExecutionLevel user

VIProductVersion "1.5.0.0"
VIAddVersionKey "ProductName" "Spotifree"
VIAddVersionKey "ProductVersion" "1.5.0"
VIAddVersionKey "FileDescription" "Spotifree — streaming musik native (Rust)"
VIAddVersionKey "FileVersion" "1.5.0.0"

!define MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
!define MUI_UNICON "${NSISDIR}\Contrib\Graphics\Icons\modern-uninstall.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${NSISDIR}\Contrib\Graphics\Wizard\win.bmp"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\ui-native.exe"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "Install" SecMain
  SetOutPath "$INSTDIR"
  File "..\target\release\ui-native.exe"
  ; shortcuts
  CreateDirectory "$SMPROGRAMS\Spotifree"
  CreateShortcut "$SMPROGRAMS\Spotifree\Spotifree.lnk" "$INSTDIR\ui-native.exe"
  CreateShortcut "$DESKTOP\Spotifree.lnk" "$INSTDIR\ui-native.exe"
  ; registry uninstall info
  WriteRegStr HKCU "Software\Spotifree" "" $INSTDIR
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifree" "DisplayName" "Spotifree"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifree" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifree" "DisplayVersion" "0.1.0"
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\ui-native.exe"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Spotifree\Spotifree.lnk"
  RMDir "$SMPROGRAMS\Spotifree"
  Delete "$DESKTOP\Spotifree.lnk"
  DeleteRegKey HKCU "Software\Spotifree"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Spotifree"
SectionEnd
