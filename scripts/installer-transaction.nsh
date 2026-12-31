; All renames stay on one volume. The manifest limits replacement and cleanup
; to shipped paths. No recursive directory deletion, even on a failed install.
Var Tx
Var RequiredKB
!ifndef EXEBYTES
  !define EXEBYTES 0
!endif

!macro CheckDirectory path
  System::Call 'kernel32::GetFileAttributesW(w "${path}") i .r8'
  ${If} $8 != -1
    IntOp $8 $8 & 0x410
    StrCmp $8 16 0 failed
  ${EndIf}
!macroend

!macro CheckTree path
  !insertmacro CheckDirectory "$INSTDIR\${path}"
  !insertmacro CheckDirectory "$Tx\new\${path}"
  !insertmacro CheckDirectory "$Tx\old\${path}"
!macroend

Function CheckTransactionPaths
  !insertmacro CheckDirectory "$INSTDIR"
  !insertmacro CheckDirectory "$Tx"
  !insertmacro CheckDirectory "$Tx\new"
  !insertmacro CheckDirectory "$Tx\old"
  !insertmacro InkyDirs CheckTree
  ClearErrors
  Return
  failed:
    SetErrors
FunctionEnd

Function PrepareTransaction
  Call CheckTransactionPaths
  IfErrors failed
  CreateDirectory "$INSTDIR"
  IfErrors failed
  System::Call 'kernel32::GetDiskFreeSpaceExW(w "$INSTDIR", *l .r0, p 0, p 0) i .r1'
  StrCmp $1 0 failed
  System::Int64Op $0 / 1024
  Pop $0
  ${If} $0 L< $RequiredKB
    Goto failed
  ${EndIf}
  IfFileExists "$Tx\*.*" failed
  CreateDirectory "$Tx"
  WriteINIStr "$Tx\stage.ini" "Inky" "Version" "${VERSION}"
  CreateDirectory "$Tx\new"
  IfErrors failed
  Return
  failed:
    SetErrors
FunctionEnd

!macro BackupFile name
  ${If} ${FileExists} "$INSTDIR\${name}"
    IfFileExists "$INSTDIR\${name}\*.*" failed
    Rename "$INSTDIR\${name}" "$Tx\old\${name}"
  ${Else}
    ; A separate marker makes a second interrupted rollback safe to repeat.
    FileOpen $9 "$Tx\old\${name}.absent" w
    IfErrors failed
    FileClose $9
  ${EndIf}
  IfErrors failed
!macroend

!macro ReplaceFile name bytes
  !insertmacro BackupFile "${name}"
  Rename "$Tx\new\${name}" "$INSTDIR\${name}"
  IfErrors failed
!macroend

!macro VerifyFile name bytes
  FileOpen $9 "$Tx\new\${name}" r
  IfErrors failed
  FileSeek $9 0 END $8
  FileClose $9
  IfErrors failed
  !if ${bytes} > 0
    StrCmp $8 "${bytes}" 0 failed
  !else
    StrCmp $8 "0" failed
  !endif
!macroend

!macro RememberFolder name
  CreateDirectory "$Tx\old\${name}"
  IfErrors failed
  ${IfNot} ${FileExists} "$INSTDIR\${name}\*.*"
    FileOpen $9 "$Tx\old\${name}\.created" w
    IfErrors failed
    FileClose $9
  ${EndIf}
!macroend

!macro PrepareFolder name
  CreateDirectory "$INSTDIR\${name}"
  IfErrors failed
!macroend

!macro RestoreFolder name
  IfFileExists "$Tx\old\${name}\.created" 0 +2
  RMDir "$INSTDIR\${name}"
!macroend

Function ApplyTransaction
  ClearErrors
  !insertmacro VerifyFile "Inky.exe" ${EXEBYTES}
  !insertmacro InkyFiles VerifyFile
  CreateDirectory "$Tx\old"
  IfErrors failed
  Rename "$Tx\stage.ini" "$Tx\pending.ini"
  IfErrors failed
  !insertmacro InkyDirs RememberFolder
  !insertmacro InkyDirs PrepareFolder
  ; Block launches while changing the runtime. Publish the executable last.
  !insertmacro BackupFile "Inky.exe"
  !insertmacro InkyFiles ReplaceFile
  Rename "$Tx\new\Inky.exe" "$INSTDIR\Inky.exe"
  IfErrors failed
  Return
  failed:
    SetErrors
FunctionEnd

!macro RestoreFile name bytes
  ${If} ${FileExists} "$Tx\old\${name}"
    Delete "$INSTDIR\${name}"
    Rename "$Tx\old\${name}" "$INSTDIR\${name}"
    IfErrors failed
  ${ElseIf} ${FileExists} "$Tx\old\${name}.absent"
    Delete "$INSTDIR\${name}"
    IfErrors failed
  ${EndIf}
!macroend

!macro CleanFile name bytes
  Delete "$Tx\old\${name}.absent"
  Delete "$Tx\old\${name}"
  Delete "$Tx\new\${name}"
!macroend

!macro CleanFolder name
  Delete "$Tx\old\${name}\.created"
  RMDir "$Tx\old\${name}"
  RMDir "$Tx\new\${name}"
!macroend

Function CleanTransaction
  !insertmacro InkyFiles CleanFile
  !insertmacro CleanFile "Inky.exe" 0
  !insertmacro InkyDirs CleanFolder
  RMDir "$Tx\old"
  RMDir "$Tx\new"
  IfFileExists "$Tx\old\*.*" failed
  IfFileExists "$Tx\new\*.*" failed
  Delete "$Tx\registration"
  Delete "$Tx\stage.ini"
  Delete "$Tx\done.ini"
  RMDir "$Tx"
  IfFileExists "$Tx\*.*" failed
  ClearErrors
  Return
  failed:
    SetErrors
FunctionEnd

Function CommitTransaction
  ClearErrors
  Rename "$Tx\pending.ini" "$Tx\done.ini"
  IfErrors failed
  ; The commit is final. If a scanner holds a backup, retry cleanup next run.
  Call CleanTransaction
  ClearErrors
  Return
  failed:
    SetErrors
FunctionEnd

Function RecoverTransaction
  Call CheckTransactionPaths
  IfErrors failed
  IfFileExists "$Tx\*.*" 0 done
  ${If} ${FileExists} "$Tx\pending.ini"
    ReadINIStr $0 "$Tx\pending.ini" "Inky" "Version"
    StrCmp $0 "${VERSION}" 0 failed
    !insertmacro InkyFiles RestoreFile
    !insertmacro RestoreFile "Inky.exe" 0
    !insertmacro InkyDirs RestoreFolder
    ClearErrors
    Call RestoreRegistration
    IfErrors failed
    Call CommitTransaction
    Return
  ${ElseIf} ${FileExists} "$Tx\done.ini"
    ReadINIStr $0 "$Tx\done.ini" "Inky" "Version"
  ${ElseIf} ${FileExists} "$Tx\stage.ini"
    ReadINIStr $0 "$Tx\stage.ini" "Inky" "Version"
  ${Else}
    ; A previous exit may have happened between removing the journal and
    ; removing its directory. Only an empty directory can be retired here.
    RMDir "$Tx"
    IfErrors failed done
  ${EndIf}
  StrCmp $0 "${VERSION}" 0 failed
  Call CleanTransaction
  Return
  done:
    ClearErrors
    Return
  failed:
    SetErrors
FunctionEnd
