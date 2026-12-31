; File-only fixture. No app, registry, shortcuts, or access outside a fresh fixture.
Unicode true
!include "LogicLib.nsh"
Name "Inky file transaction test"
OutFile "${FIXTURE}\test.exe"
SilentInstall silent
RequestExecutionLevel user
!define VERSION "test"
!macro InkyFiles op
  !insertmacro ${op} "added.txt" 3
  !insertmacro ${op} "extra\sub\added.txt" 3
  !insertmacro ${op} "dir\locked.txt" 3
!macroend
!macro InkyDirs op
  !insertmacro ${op} "dir"
  !insertmacro ${op} "extra\sub"
  !insertmacro ${op} "extra"
!macroend
!include "..\scripts\installer-transaction.nsh"

Function RestoreRegistration
  ClearErrors
FunctionEnd

Section
  StrCpy $INSTDIR "${FIXTURE}\sandbox"
  StrCpy $Tx "$INSTDIR\.inky-update"
  Call RecoverTransaction
  IfErrors failed
  IfFileExists "$INSTDIR\recover-only" done
  StrCpy $RequiredKB 64
  IfFileExists "$INSTDIR\no-space" 0 +2
  StrCpy $RequiredKB 999999999999
  Call PrepareTransaction
  IfErrors failed
  SetOutPath "$Tx\new"
  File "/oname=Inky.exe" "${FIXTURE}\new.txt"
  File "/oname=added.txt" "${FIXTURE}\new.txt"
  SetOutPath "$Tx\new\extra\sub"
  File "/oname=added.txt" "${FIXTURE}\new.txt"
  SetOutPath "$Tx\new\dir"
  File "/oname=locked.txt" "${FIXTURE}\new.txt"
  SetOutPath "$INSTDIR"
  Call ApplyTransaction
  IfErrors rollback
  ; End this fixture process without running commit or cleanup. No graceful callback.
  IfFileExists "$INSTDIR\interrupt" 0 +2
  System::Call 'kernel32::ExitProcess(i 0)'
  Call CommitTransaction
  IfErrors rollback done
  rollback:
    Call RecoverTransaction
  failed:
    SetErrorLevel 9
    Abort
  done:
SectionEnd
