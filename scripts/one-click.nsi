Unicode true
!include "FileFunc.nsh"
!include "x64.nsh"
Name "Inky"
OutFile "${OUTPUT}"
Icon "${PAYLOAD}\resources\app\build\icon.ico"
RequestExecutionLevel user
ManifestDPIAware true
SilentInstall silent
AutoCloseWindow true
CRCCheck force
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Inky"
VIAddVersionKey "FileDescription" "Inky Portable"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Inky"

Section
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "请使用 64 位 Windows。$\r$\nInky requires 64-bit Windows."
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${GetParameters} $R0
  GetFullPathName $R1 "."
  ; NSIS owns this unique temporary directory and removes it after ExecWait.
  ; Inky keeps notes and preferences outside the embedded runtime.
  ClearErrors
  InitPluginsDir
  IfErrors failed
  SetOutPath "$PLUGINSDIR\Inky"
  IfErrors failed
  File /r "${PAYLOAD}\*.*"
  IfErrors failed
  SetOutPath "$R1"
  ClearErrors
  ExecWait '"$PLUGINSDIR\Inky\Inky.exe" $R0' $R2
  IfErrors failed
  SetErrorLevel $R2
  Goto done
failed:
  MessageBox MB_OK|MB_ICONSTOP "无法启动 Inky。请检查临时目录的权限和可用空间。$\r$\nCould not start Inky. Check temporary folder permissions and disk space."
  SetErrorLevel 1
done:
SectionEnd
