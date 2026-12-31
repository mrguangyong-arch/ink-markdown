Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
!include "WordFunc.nsh"
!include "nsDialogs.nsh"
!include "..\build\installed-files.nsh"
!define PROGID "Inky.Markdown"
!define CLASS "Software\Classes\${PROGID}"
!define OPENCMD '"$INSTDIR\Inky.exe" "%1"'
Var OpenWith
Var OpenCheck

Name "Inky"
OutFile "..\release\Inky-Setup-${VERSION}-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Inky"
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Inky"
VIAddVersionKey "FileDescription" "Inky Markdown Reader Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Inky"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\InkyMarkdown"
!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "Inky"
!define MUI_LANGDLL_INFO "选择安装语言 / Choose a language"
!define MUI_LANGDLL_ALWAYSSHOW
!define MUI_WELCOMEPAGE_TITLE "$(Welcome)"
!define MUI_WELCOMEPAGE_TEXT "$(Blurb)"
!insertmacro MUI_PAGE_WELCOME
Page custom ChooseOpenWith SaveOpenWith
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Inky.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DesktopLink)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateDesktopLink
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_RESERVEFILE_LANGDLL
!include "installer-transaction.nsh"

LangString Welcome ${LANG_SIMPCHINESE} "欢迎安装 Inky"
LangString Welcome ${LANG_ENGLISH} "Welcome to Inky"
LangString Blurb ${LANG_SIMPCHINESE} "在本地阅读、编辑和整理 Markdown 文档。$\r$\n$\r$\n本程序将为当前 Windows 用户安装 Inky。若已有旧版本运行，请先保存文档并退出。$\r$\n$\r$\n安装完成后，可在「主题」菜单中切换界面语言。"
LangString Blurb ${LANG_ENGLISH} "Read, edit and organize your Markdown files offline.$\r$\n$\r$\nThis wizard installs Inky for your Windows account. If Inky is running, save your notes and close it first.$\r$\n$\r$\nYou can change the language in the Theme menu at any time."
LangString DesktopLink ${LANG_SIMPCHINESE} "创建桌面快捷方式"
LangString DesktopLink ${LANG_ENGLISH} "Create a desktop shortcut"
LangString BadFolder ${LANG_SIMPCHINESE} "请选择空目录或 Inky 的原安装目录。"
LangString BadFolder ${LANG_ENGLISH} "Choose an empty folder or your existing Inky installation."
LangString CloseApp ${LANG_SIMPCHINESE} "请保存文档并关闭 Inky，然后重试。"
LangString CloseApp ${LANG_ENGLISH} "Save your notes and close Inky before continuing."
LangString AssociationTitle ${LANG_SIMPCHINESE} "文件打开方式"
LangString AssociationTitle ${LANG_ENGLISH} "File associations"
LangString AssociationNote ${LANG_SIMPCHINESE} "仅对当前账户生效，不会修改默认应用。"
LangString AssociationNote ${LANG_ENGLISH} "Only for your account. Your default app will stay the same."
LangString Association ${LANG_SIMPCHINESE} "将 Inky 添加到 .md 和 .markdown 文件的「打开方式」菜单"
LangString Association ${LANG_ENGLISH} "Add Inky to Open with for .md and .markdown files"
LangString StageFailure ${LANG_SIMPCHINESE} "无法准备安装文件。请检查可用空间、安装目录和写入权限，然后重试。"
LangString StageFailure ${LANG_ENGLISH} "Could not prepare the installation. Check disk space, destination and write access, then retry."
LangString Reverted ${LANG_SIMPCHINESE} "安装未完成，已撤销本次更改。请关闭占用文件的程序后重试。"
LangString Reverted ${LANG_ENGLISH} "Installation failed. Changes were rolled back. Close programs using these files and retry."
LangString Recovery ${LANG_SIMPCHINESE} "请关闭 Inky 并重新运行上次中断的安装包以恢复。请保留安装目录中的 .inky-update 文件夹。"
LangString Recovery ${LANG_ENGLISH} "Close Inky and rerun the interrupted installer to recover. Keep the .inky-update folder in the installation directory."
LangString Busy ${LANG_SIMPCHINESE} "另一个 Inky 安装程序正在运行。"
LangString Busy ${LANG_ENGLISH} "Another Inky installer is running."

LangString Downgrade ${LANG_SIMPCHINESE} "已有更高版本的 Inky。回退版本可能影响设置，请先备份文档和配置。确定继续回退吗？"
LangString Downgrade ${LANG_ENGLISH} "A newer Inky is already installed. Downgrading can affect settings. Back up notes and preferences first. Continue downgrading?"

!macro LockInstaller
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\Inky.Markdown.Setup") p .r0 ?e'
  Pop $1
  ${If} $0 == 0
  ${OrIf} $1 == 183
    MessageBox MB_ICONSTOP "$(Busy)" /SD IDOK
    Abort
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Inky requires Windows x64." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
  !insertmacro LockInstaller
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCpy $OpenWith 0
  ${If} $0 != ""
    StrCpy $INSTDIR $0
    ReadRegDWORD $1 HKCU "${UNKEY}" "OpenWith"
    StrCmp $1 1 0 +2
    StrCpy $OpenWith 1
  ${Else}
    ReadRegStr $0 HKCU "${UNKEY}" "SetupLocation"
    StrCmp $0 "" +2
    StrCpy $INSTDIR $0
  ${EndIf}
  IfSilent silent interactive
  interactive:
    !insertmacro MUI_LANGDLL_DISPLAY
    Goto done
  silent:
    ${GetParameters} $0
    ${GetOptions} "$0" "/OPENWITH=" $1
    ${If} $1 == "1"
    ${OrIf} $1 == "0"
      StrCpy $OpenWith $1
    ${EndIf}
    ClearErrors
    ${GetOptions} "$0" "/LANG=" $1
    ${If} $1 == "1033"
      StrCpy $LANGUAGE ${LANG_ENGLISH}
    ${ElseIf} $1 == "2052"
      StrCpy $LANGUAGE ${LANG_SIMPCHINESE}
    ${EndIf}
  done:
FunctionEnd

Function ChooseOpenWith
  !insertmacro MUI_HEADER_TEXT "$(AssociationTitle)" "$(AssociationNote)"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateCheckbox} 0 12u 100% 24u "$(Association)"
  Pop $OpenCheck
  ${NSD_SetState} $OpenCheck $OpenWith
  nsDialogs::Show
FunctionEnd

Function SaveOpenWith
  ${NSD_GetState} $OpenCheck $OpenWith
FunctionEnd

!macro RemoveAssociation
  ReadRegStr $7 HKCU "${CLASS}\shell\open\command" ""
  ${If} $7 == '${OPENCMD}'
    !insertmacro RemoveExtension ".md"
    !insertmacro RemoveExtension ".markdown"
    DeleteRegKey HKCU "${CLASS}"
    System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, p 0, p 0)'
  ${EndIf}
  ClearErrors
!macroend

!macro RemoveExtension ext
  DeleteRegValue HKCU "Software\Classes\${ext}\OpenWithProgids" "${PROGID}"
  ; Extension keys are shared. Check values (including the unnamed default)
  ; and subkeys before attempting to remove an empty container.
  ${If} HKCU ${RegKeyIsEmpty} "Software\Classes\${ext}\OpenWithProgids"
    DeleteRegKey /ifempty HKCU "Software\Classes\${ext}\OpenWithProgids"
  ${EndIf}
  ${If} HKCU ${RegKeyIsEmpty} "Software\Classes\${ext}"
    DeleteRegKey /ifempty HKCU "Software\Classes\${ext}"
  ${EndIf}
!macroend

Function SetAssociation
  ${If} $OpenWith == 1
    ReadRegStr $7 HKCU "${CLASS}\shell\open\command" ""
    ${If} $7 != ""
    ${AndIf} $7 != '${OPENCMD}'
      SetErrors
      Return
    ${EndIf}
    ClearErrors
    WriteRegStr HKCU "${CLASS}\shell\open\command" "" '${OPENCMD}'
    WriteRegStr HKCU "${CLASS}" "" "Inky Markdown"
    WriteRegStr HKCU "${CLASS}\DefaultIcon" "" '"$INSTDIR\Inky.exe",0'
    WriteRegStr HKCU "Software\Classes\.md\OpenWithProgids" "${PROGID}" ""
    WriteRegStr HKCU "Software\Classes\.markdown\OpenWithProgids" "${PROGID}" ""
    IfErrors failed
    System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, p 0, p 0)'
  ${Else}
    !insertmacro RemoveAssociation
  ${EndIf}
  Return
  failed:
    SetErrors
FunctionEnd

Function SaveRegistration
  ReadRegStr $1 HKCU "${UNKEY}" "DisplayVersion"
  ReadRegDWORD $2 HKCU "${UNKEY}" "Language"
  ReadRegDWORD $3 HKCU "${UNKEY}" "EstimatedSize"
  ReadRegDWORD $4 HKCU "${UNKEY}" "OpenWith"
  ClearErrors
  WriteINIStr "$Tx\stage.ini" "Previous" "Version" "$1"
  WriteINIStr "$Tx\stage.ini" "Previous" "Language" "$2"
  WriteINIStr "$Tx\stage.ini" "Previous" "Size" "$3"
  WriteINIStr "$Tx\stage.ini" "Previous" "OpenWith" "$4"
FunctionEnd

Function RestoreRegistration
  ; No registry writes happen until all payload replacements succeeded.
  ${IfNot} ${FileExists} "$Tx\registration"
    ClearErrors
    Return
  ${EndIf}
  ReadINIStr $1 "$Tx\pending.ini" "Previous" "Version"
  ReadINIStr $2 "$Tx\pending.ini" "Previous" "Language"
  ReadINIStr $3 "$Tx\pending.ini" "Previous" "Size"
  ReadINIStr $OpenWith "$Tx\pending.ini" "Previous" "OpenWith"
  Call SetAssociation
  IfErrors failed
  ${If} $1 == ""
    DeleteRegKey HKCU "${UNKEY}"
    WriteRegStr HKCU "${UNKEY}" "SetupLocation" "$INSTDIR"
  ${Else}
    ${If} $OpenWith == ""
      DeleteRegValue HKCU "${UNKEY}" "OpenWith"
      ClearErrors
    ${Else}
      WriteRegDWORD HKCU "${UNKEY}" "OpenWith" $OpenWith
    ${EndIf}
    WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "$1"
    WriteRegDWORD HKCU "${UNKEY}" "Language" $2
    WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $3
  ${EndIf}
  Return
  failed:
    SetErrors
FunctionEnd

Function FinishSetup
  DeleteRegValue HKCU "${UNKEY}" "SetupLocation"
  ${If} HKCU ${RegKeyIsEmpty} "${UNKEY}"
    DeleteRegKey /ifempty HKCU "${UNKEY}"
  ${EndIf}
  ClearErrors
FunctionEnd

Function CreateDesktopLink
  IfFileExists "$DESKTOP\Inky.lnk" done
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\Inky.lnk" "$INSTDIR\Inky.exe"
  WriteRegDWORD HKCU "${UNKEY}" "DesktopLink" 1
  done:
FunctionEnd

Section "Inky"
  StrCpy $Tx "$INSTDIR\.inky-update"
  ReadRegStr $1 HKCU "${UNKEY}" "InstallLocation"
  ; Never treat files found in a user-selected directory as an upgrade journal
  ; without a matching record from a previous run under this Windows account.
  ${If} $1 == ""
    ReadRegStr $1 HKCU "${UNKEY}" "SetupLocation"
    ${If} $1 == ""
    ${AndIf} ${FileExists} "$Tx\*.*"
      MessageBox MB_ICONSTOP "$(BadFolder)" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  ${If} $1 != ""
  ${AndIf} $1 != $INSTDIR
    MessageBox MB_ICONSTOP "$(BadFolder)" /SD IDOK
    Abort
  ${EndIf}
  Push $OpenWith
  Call RecoverTransaction
  Pop $OpenWith
  IfErrors blocked
  Call FinishSetup
  ReadRegStr $1 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $1 "$INSTDIR" check
  StrCmp $1 "" +3
  MessageBox MB_ICONSTOP "$(BadFolder)" /SD IDOK
  Abort
  IfFileExists "$INSTDIR\*.*" 0 install
  FindFirst $1 $2 "$INSTDIR\*.*"
  loop:
    StrCmp $2 "" empty
    StrCmp $2 "." next
    StrCmp $2 ".." next
    FindClose $1
    MessageBox MB_ICONSTOP "$(BadFolder)" /SD IDOK
    Abort
  next:
    FindNext $1 $2
    Goto loop
  empty:
    FindClose $1
    Goto install
  check:
    IfFileExists "$INSTDIR\Inky.exe" 0 install
    ReadRegStr $2 HKCU "${UNKEY}" "DisplayVersion"
    ${VersionCompare} "$2" "${VERSION}" $3
    StrCmp $3 "1" 0 locktest
    MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONEXCLAMATION "$(Downgrade)" /SD IDNO IDYES locktest
    Abort
  locktest:
    StrCpy $5 0
  retry:
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\Inky.exe", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .r0'
    IntCmp $0 -1 waitretry success success
  waitretry:
    IntOp $5 $5 + 1
    IntCmp $5 10 locked 0 locked
    Sleep 500
    Goto retry
  success:
    System::Call 'kernel32::CloseHandle(p r0)'
    Goto install
  locked:
    MessageBox MB_ICONSTOP "$(CloseApp)" /SD IDOK
    Abort
  install:
  IntOp $RequiredKB ${SIZEKB} + 4096
  ClearErrors
  WriteRegStr HKCU "${UNKEY}" "SetupLocation" "$INSTDIR"
  IfErrors prepareFailed
  Call PrepareTransaction
  IfErrors prepareFailed
  Call SaveRegistration
  IfErrors rollback
  SetOutPath "$Tx\new"
  IfErrors rollback
  SetOverwrite try
  File /r "..\release\Inky\*.*"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  IfErrors rollback
  FileOpen $0 "$Tx\new\Inky.language" w
  IfErrors rollback
  ${If} $LANGUAGE == ${LANG_ENGLISH}
    FileWrite $0 "en"
  ${Else}
    FileWrite $0 "zh-CN"
  ${EndIf}
  FileClose $0
  WriteUninstaller "$Tx\new\Uninstall.exe"
  IfErrors rollback
  Call ApplyTransaction
  IfErrors rollback
  FileOpen $0 "$Tx\registration" w
  IfErrors rollback
  FileClose $0
  Call SetAssociation
  IfErrors rollback
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "Inky"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Inky"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\Inky.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '$\"$INSTDIR\Uninstall.exe$\" /S'
  WriteRegDWORD HKCU "${UNKEY}" "Language" $LANGUAGE
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${SIZEKB}
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "OpenWith" $OpenWith
  IfErrors rollback
  Call CommitTransaction
  IfErrors rollback
  Call FinishSetup
  IfFileExists "$SMPROGRAMS\Inky.lnk" done
  CreateShortcut "$SMPROGRAMS\Inky.lnk" "$INSTDIR\Inky.exe"
  WriteRegDWORD HKCU "${UNKEY}" "StartLink" 1
  Goto done
  prepareFailed:
    IfFileExists "$Tx\*.*" +2
    Call FinishSetup
    MessageBox MB_ICONSTOP "$(StageFailure)" /SD IDOK
    SetErrorLevel 11
    Abort
  rollback:
    SetOutPath "$INSTDIR"
    Call RecoverTransaction
    IfErrors blocked
    Call FinishSetup
    MessageBox MB_ICONSTOP "$(Reverted)" /SD IDOK
    SetErrorLevel 12
    Abort
  blocked:
    MessageBox MB_ICONSTOP "$(Recovery)" /SD IDOK
    SetErrorLevel 13
    Abort
  done:
SectionEnd

!macro CheckUninstallFolder name
  !insertmacro CheckDirectory "$INSTDIR\${name}"
!macroend

Function un.onInit
  SetRegView 64
  SetShellVarContext current
  !insertmacro LockInstaller
  ReadRegStr $0 HKCU "${UNKEY}" "InstallLocation"
  StrCmp $0 "$INSTDIR" +2
  Abort
  ReadRegDWORD $0 HKCU "${UNKEY}" "Language"
  StrCpy $LANGUAGE $0
  IfFileExists "$INSTDIR\.inky-update\pending.ini" 0 +3
  MessageBox MB_ICONSTOP "$(Recovery)" /SD IDOK
  Abort
  !insertmacro CheckDirectory "$INSTDIR"
  !insertmacro InkyDirs CheckUninstallFolder
  Return
  failed:
    MessageBox MB_ICONSTOP "$(BadFolder)" /SD IDOK
    Abort
FunctionEnd

!macro UninstallFile name bytes
  Delete "$INSTDIR\${name}"
!macroend
!macro UninstallFolder name
  RMDir "$INSTDIR\${name}"
!macroend

Section "Uninstall"
  IfFileExists "$INSTDIR\Inky.exe" 0 clean
  ClearErrors
  Delete "$INSTDIR\Inky.exe"
  IfErrors 0 clean
  MessageBox MB_ICONSTOP "$(CloseApp)" /SD IDOK
  Abort
  clean:
  ReadRegDWORD $0 HKCU "${UNKEY}" "OpenWith"
  ${If} $0 == 1
    !insertmacro RemoveAssociation
  ${EndIf}
  ReadRegDWORD $0 HKCU "${UNKEY}" "DesktopLink"
  StrCmp $0 1 0 +2
  Delete "$DESKTOP\Inky.lnk"
  ReadRegDWORD $0 HKCU "${UNKEY}" "StartLink"
  StrCmp $0 1 0 +2
  Delete "$SMPROGRAMS\Inky.lnk"
  ; Delete only the files shipped with this build. Leave notes and settings alone.
  ; Explicitly retire the two hashed application assets shipped in 1.1.0.
  Delete "$INSTDIR\resources\app\dist\assets\index-BkFLymxs.js"
  Delete "$INSTDIR\resources\app\dist\assets\index-C_IYxJHO.css"
  !insertmacro InkyFiles UninstallFile
  !insertmacro InkyDirs UninstallFolder
  DeleteRegKey HKCU "${UNKEY}"
  RMDir "$INSTDIR"
SectionEnd
