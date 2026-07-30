; ZioUnified NSIS Installer
; Compile with: makensis installer.nsi

!define PRODUCT_NAME "ZioUnified Visualizer"
!define PRODUCT_VERSION "1.0.0"
!define PRODUCT_PUBLISHER "ZineMotion"
!define PRODUCT_WEB_SITE "https://github.com/zinemotion/ZioUnified"
!define PRODUCT_DIR_REGKEY "Software\Microsoft\Windows\CurrentVersion\App Paths\ZioUnified.exe"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
OutFile "ZioUnified_Installer.exe"
InstallDir "$PROGRAMFILES64\ZioUnified"
InstallDirRegKey HKLM "${PRODUCT_DIR_REGKEY}" ""
RequestExecutionLevel admin

Section "Install"
  SetOutPath "$INSTDIR"
  File "dist\ZioUnified.exe"
  File /r "dist\Desktop_Visualizer\*.*"

  CreateDirectory "$SMPROGRAMS\ZioUnified"
  CreateShortCut "$SMPROGRAMS\ZioUnified\ZioUnified Visualizer.lnk" "$INSTDIR\ZioUnified.exe"
  CreateShortCut "$DESKTOP\ZioUnified Visualizer.lnk" "$INSTDIR\ZioUnified.exe"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\ZioUnified.exe"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" DisplayName "${PRODUCT_NAME}"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" Publisher "${PRODUCT_PUBLISHER}"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" UninstallString "$INSTDIR\uninstall.exe"
  WriteRegStr HKLM "${PRODUCT_UNINST_KEY}" DisplayIcon "$INSTDIR\ZioUnified.exe"
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\ZioUnified.exe"
  RMDir /r "$INSTDIR"
  Delete "$SMPROGRAMS\ZioUnified\ZioUnified Visualizer.lnk"
  RMDir "$SMPROGRAMS\ZioUnified"
  Delete "$DESKTOP\ZioUnified Visualizer.lnk"
  DeleteRegKey HKLM "${PRODUCT_UNINST_KEY}"
  DeleteRegKey HKLM "${PRODUCT_DIR_REGKEY}"
SectionEnd
