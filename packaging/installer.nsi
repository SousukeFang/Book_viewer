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
!include "WinMessages.nsh"
!include "WordFunc.nsh"

Var Upgrade
Var NextRenderer

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\JianyeReader"
!define MUI_ICON "${ICON_PATH}"
!define MUI_UNICON "${ICON_PATH}"
!define MUI_ABORTWARNING
!define MUI_PAGE_CUSTOMFUNCTION_PRE DirectoryPage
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
  ReadRegStr $0 HKCU "Software\JianyeReader" "Path"
  StrCmp $0 "" ready
  IfFileExists "$0\Jianye Reader.exe" 0 ready
  StrCpy $INSTDIR "$0"
  StrCpy $Upgrade "1"
  ReadRegStr $0 HKCU "${UNINSTALL_KEY}" "DisplayVersion"
  ${VersionCompare} "$0" "${APP_VERSION}" $1
  StrCmp $1 "1" 0 ready
  MessageBox MB_ICONSTOP "已安装的简页版本更新。请使用与当前版本相同或更新的安装包。" /SD IDOK
  SetErrorLevel 2
  Abort
ready:
FunctionEnd

Function DirectoryPage
  StrCmp $Upgrade "1" 0 show_directory
  Abort
show_directory:
FunctionEnd

Function CloseRunningReader
retry:
  System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "Local\SousukeFang.JianyeReader") p .r8'
  StrCmp $8 0 closed
  System::Call 'kernel32::CloseHandle(p r8)'
  FindWindow $0 "" "简页"
  StrCmp $0 0 blocked
  System::Call 'user32::GetWindowThreadProcessId(p r0, *i .r1) i'
  System::Call 'kernel32::OpenProcess(i 0x00101000, i 0, i r1) p .r2'
  StrCmp $2 0 blocked
  StrCpy $3 ${NSIS_MAX_STRLEN}
  System::Call 'kernel32::QueryFullProcessImageNameW(p r2, i 0, w .r4, *i r3) i .r5'
  StrCmp $5 0 wrong_window
  StrCmp $4 "$INSTDIR\Jianye Reader.exe" 0 wrong_window
  SendMessage $0 ${WM_CLOSE} 0 0 /TIMEOUT=1500
  System::Call 'kernel32::WaitForSingleObject(p r2, i 8000) i .r5'
  System::Call 'kernel32::CloseHandle(p r2)'
  StrCmp $5 0 closed blocked
wrong_window:
  System::Call 'kernel32::CloseHandle(p r2)'
blocked:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "简页正在运行。请关闭简页后重试。" /SD IDCANCEL IDRETRY retry
  SetErrorLevel 2
  Abort
closed:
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
  Call CloseRunningReader
  SetShellVarContext current
  StrCmp $Upgrade "1" 0 prepare
  SetAutoClose true
prepare:
  ; Stage the generated renderer separately so old hashed assets leave together.
  SetOutPath "$INSTDIR"
  IfFileExists "$INSTDIR\.jianye-previous-renderer\index.html" 0 stage
  IfFileExists "$INSTDIR\renderer\index.html" purge_previous
  ClearErrors
  Rename "$INSTDIR\.jianye-previous-renderer" "$INSTDIR\renderer"
  IfErrors install_failed stage
purge_previous:
  RMDir /r "$INSTDIR\.jianye-previous-renderer"
stage:
  ClearErrors
  GetTempFileName $NextRenderer "$INSTDIR"
  IfErrors install_failed
  Delete "$NextRenderer"
  SetOverwrite on
  !include "${INSTALL_MANIFEST}"
  SetOutPath "$INSTDIR"
  IfErrors install_failed
  IfFileExists "$INSTDIR\renderer\index.html" 0 switch_renderer
  ClearErrors
  Rename "$INSTDIR\renderer" "$INSTDIR\.jianye-previous-renderer"
  IfErrors install_failed
switch_renderer:
  ClearErrors
  Rename "$NextRenderer" "$INSTDIR\renderer"
  IfErrors restore_renderer
  StrCpy $NextRenderer ""
  IfFileExists "$INSTDIR\.jianye-previous-renderer\index.html" 0 register
  RMDir /r "$INSTDIR\.jianye-previous-renderer"
register:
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
  Goto installed
restore_renderer:
  IfFileExists "$INSTDIR\.jianye-previous-renderer\index.html" 0 install_failed
  Rename "$INSTDIR\.jianye-previous-renderer" "$INSTDIR\renderer"
install_failed:
  MessageBox MB_ICONSTOP "无法更新简页程序文件。请检查文件夹权限和可用磁盘空间，再重新运行安装包。" /SD IDOK
  SetErrorLevel 3
  Abort
installed:
SectionEnd

Function .onInstFailed
  StrCmp $NextRenderer "" +2
  RMDir /r "$NextRenderer"
FunctionEnd

Function .onInstSuccess
  StrCmp $Upgrade "1" 0 done
  IfSilent done
  Exec '"$INSTDIR\Jianye Reader.exe"'
done:
FunctionEnd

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
