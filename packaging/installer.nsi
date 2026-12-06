Unicode true
Name "简页"
OutFile "${SETUP_PATH}"
InstallDir "$LOCALAPPDATA\Programs\Jianye Reader"
InstallDirRegKey HKCU "Software\JianyeReader" "Path"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "简页"
VIAddVersionKey /LANG=2052 "FileDescription" "简页安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "SousukeFang"

!addplugindir "${PLUGINS}"
!include "MUI2.nsh"
!include "x64.nsh"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\JianyeReader"
!define MUI_ICON "${ICON_PATH}"
!define MUI_UNICON "${ICON_PATH}"
!define MUI_ABORTWARNING
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDirectory
!define MUI_DIRECTORYPAGE_TEXT_TOP "选择简页的安装文件夹。导入的书籍和阅读进度会保存在其中的 Library 文件夹。"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "此安装包需要 64 位 Windows。"
    Abort
  ${EndIf}
FunctionEnd

Function CheckDirectory
  ReadRegStr $2 HKCU "Software\JianyeReader" "Path"
  StrCmp $2 "" check_contents
  StrCmp $2 "$INSTDIR" check_write
  IfFileExists "$2\Jianye Reader.exe" another_install

check_contents:
  FindFirst $0 $1 "$INSTDIR\*"
check_entry:
  StrCmp $1 "" contents_done
  StrCmp $1 "." next_entry
  StrCmp $1 ".." next_entry
  StrCmp $1 "Library" next_entry
  FindClose $0
  MessageBox MB_ICONSTOP "请选择空文件夹，或只包含简页 Library 的文件夹。"
  Abort
next_entry:
  FindNext $0 $1
  Goto check_entry
contents_done:
  FindClose $0

check_write:
  ClearErrors
  CreateDirectory "$INSTDIR"
  IfErrors directory_failed
  GetTempFileName $0 "$INSTDIR"
  IfErrors directory_failed
  Delete "$0"
  Return

another_install:
  MessageBox MB_ICONSTOP "简页已安装到 $2。若要更换位置，请先关闭并卸载该版本，再选择新目录。卸载会保留 Library。"
  Abort
directory_failed:
  MessageBox MB_ICONSTOP "无法写入此文件夹。请选择当前 Windows 用户有写入权限的位置。"
  Abort
FunctionEnd

Section "安装简页"
  Call CheckDirectory
  SetShellVarContext current
  !include "${INSTALL_MANIFEST}"
  SetOutPath "$INSTDIR"
  File /oname=jianye.ico "${ICON_PATH}"
  CreateDirectory "$INSTDIR\Library"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\JianyeReader" "Path" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "简页"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "SousukeFang"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\jianye.ico"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  CreateShortCut "$SMPROGRAMS\简页.lnk" "$INSTDIR\Jianye Reader.exe" "" "$INSTDIR\jianye.ico"
  CreateShortCut "$DESKTOP\简页.lnk" "$INSTDIR\Jianye Reader.exe" "" "$INSTDIR\jianye.ico"
  WinShell::SetLnkAUMI "$SMPROGRAMS\简页.lnk" "com.sousukefang.jianye"
  WinShell::SetLnkAUMI "$DESKTOP\简页.lnk" "com.sousukefang.jianye"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\简页.lnk"
  Delete "$DESKTOP\简页.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\JianyeReader"
  !include "${REMOVE_MANIFEST}"
  Delete "$INSTDIR\jianye.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
