; ═══════════════════════════════════════════════════════════════════════════
;  Sajad Tech — installer customisations
;
;  Every setup is an UPDATE when the app is already installed: it finds the
;  installed copy (same appId → same GUID → its install folder from the
;  registry), removes the old program files, and puts the new ones in the
;  same place. What must survive, and how:
;
;    settings       %APPDATA%\service-flash-usb — never touched by setup
;                   (deleteAppDataOnUninstall is off, and main.js pins it)
;    the library    $INSTDIR\software — parked beside the install folder
;                   while the old version is removed, then put back
;    shortcuts      recreated under the current name by setup
; ═══════════════════════════════════════════════════════════════════════════

!ifndef BUILD_UNINSTALLER
  Var sfLibraryParked   ; where the library waits while the old version goes
  Var sfOldDir          ; the folder the previous version was installed in
  Var sfIcon            ; the icon file every shortcut is pointed at
!endif

; Defining customCheckAppRunning (below) tells electron-builder to skip its own
; setup for the standard "is the app running?" check, which that check still
; needs — so it is brought in here instead. Both are include-guarded.
!include "getProcessInfo.nsh"
Var pid

; ── Protect the library before the previous version is removed ───────────
;
; electron-builder runs the PREVIOUS version's uninstaller before installing.
; That uninstaller is whatever shipped with the old version — and one written
; before the library lived in the install folder deletes the whole folder.
; So the library is moved out of its reach first: a rename to a sibling of the
; install folder ("…\Service Flash USB.library-update"), instant because it
; never leaves the drive, and invisible to any uninstaller.
;
; This hooks the "is the app running?" check, which is the last thing setup
; does before running the old uninstaller. The standard check runs first,
; unchanged, so the app is closed before its folder is touched.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING

  !ifndef BUILD_UNINSTALLER
    StrCpy $sfLibraryParked ""
    ReadRegStr $sfOldDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${if} $sfOldDir != ""
      ${if} ${FileExists} "$sfOldDir\software\*.*"
        ${ifNot} ${FileExists} "$sfOldDir.library-update\*.*"
          ClearErrors
          Rename "$sfOldDir\software" "$sfOldDir.library-update"
          ${ifNot} ${Errors}
            StrCpy $sfLibraryParked "$sfOldDir.library-update"
            DetailPrint "Software library set aside for the update."
          ${else}
            ; Something inside is held open. Leave it where it is — the
            ; uninstaller of every version that kept a library there also
            ; knows to leave it alone.
            DetailPrint "Software library left in place (in use)."
          ${endif}
        ${endif}
      ${elseif} ${FileExists} "$sfOldDir.library-update\*.*"
        ; A previous update stopped after parking the library: finish it now.
        StrCpy $sfLibraryParked "$sfOldDir.library-update"
      ${endif}
    ${endif}
  !endif
!macroend

; If the old version could not be removed, setup stops — so the library goes
; straight back where it was and the old version keeps working exactly as
; before. Otherwise this mirrors electron-builder's own result handling.
!macro customUnInstallCheck
  ${if} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${elseif} $R0 != 0
    ${if} $sfLibraryParked != ""
      Rename "$sfLibraryParked" "$sfOldDir\software"
    ${endif}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endif}
!macroend

; Every setup leaves a copy of itself in %LOCALAPPDATA%\…-updater\installer.exe.
; The next update is made from it: only the parts that differ are downloaded.
; So the copy left by the lite setup — the one updates are made of — stays. The
; one left by a setup that carries the library is a gigabyte or more that no
; update can use, and is removed as soon as it is written.
; (SF_SETUP_KIND is set by electron-builder.config.js while this is compiled.)
!macro sfDropInstallerCopy
  !if "$%SF_SETUP_KIND%" == "full"
    !insertmacro sfRemoveInstallerCopy
  !endif
!macroend

!macro sfRemoveInstallerCopy
  !ifdef APP_INSTALLER_STORE_FILE
    Push $0
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    ${StdUtils.GetParentPath} $0 "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    RMDir "$0"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
    Pop $0
  !endif
!macroend

; Show the brand icon everywhere, on PCs that remember the previous one too.
;
; Windows caches icons by file path, and the .exe has kept its path through the
; rebrand (it has to — see electron-builder.config.js), so a shortcut that takes
; its icon from the .exe can go on showing the old bolt. Everything is pointed
; at the icon file instead, whose name is new, and Windows is asked to redraw.
; The app repairs taskbar pins itself on its first run (shellIdentity.js).
!macro sfUseBrandIcon
  StrCpy $sfIcon "$INSTDIR\resources\sajad-tech.ico"

  ${if} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$sfIcon" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${endif}
  ${if} ${FileExists} "$newDesktopLink"
    CreateShortCut "$newDesktopLink" "$appExe" "" "$sfIcon" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${endif}
  ClearErrors

  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$sfIcon"

  ; Windows' own icon refresher. It only exists as a 64-bit program, which this
  ; 32-bit setup has to reach through Sysnative.
  ${if} ${FileExists} "$WINDIR\Sysnative\ie4uinit.exe"
    nsExec::Exec '"$WINDIR\Sysnative\ie4uinit.exe" -show'
    Pop $0
  ${endif}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customInstall
  ; Taskbar identity, registered up front so Windows shows "Sajad Tech" (not
  ; "Electron") and our icon from the very first launch.
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${APP_ID}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${APP_ID}" "IconUri" "$INSTDIR\resources\icon.png"
  DeleteRegValue HKCU "Software\Classes\AppUserModelId\${APP_ID}" "IconPath"

  !insertmacro sfUseBrandIcon

  ; ── Put the library back ────────────────────────────────────────────
  ; Into the folder the app now runs from. That is the same folder as before
  ; unless the technician chose another one in this setup, in which case the
  ; library moves along with the app.
  ${if} $sfLibraryParked != ""
    RMDir "$INSTDIR\software" ; only removes it if it is empty
    ClearErrors
    Rename "$sfLibraryParked" "$INSTDIR\software"
    ${if} ${Errors}
      ; A different drive: copy it across, and drop the parked copy only once
      ; everything arrived.
      ClearErrors
      CreateDirectory "$INSTDIR\software"
      CopyFiles /SILENT "$sfLibraryParked\*.*" "$INSTDIR\software"
      ${ifNot} ${Errors}
        RMDir /r "$sfLibraryParked"
      ${else}
        MessageBox MB_OK|MB_ICONEXCLAMATION "Your software library could not be moved to the new folder.$\r$\nIt is safe here:$\r$\n$sfLibraryParked" /SD IDOK
      ${endif}
    ${endif}
    DetailPrint "Software library restored."
  ${endif}

  !insertmacro sfDropInstallerCopy

  ; The library folder always exists after setup. Anything the setup carries is
  ; in $INSTDIR\library-seed and is taken in by the app on its first run — only
  ; what is missing, so nothing the technician has is ever overwritten. The
  ; category scaffold and README are written by the app too (library.js —
  ; ensureLibrary), which keeps every Arabic string in one UTF-8 place.
  CreateDirectory "$INSTDIR\software"
!macroend

!macro customUnInstall
  ; Leave the taskbar identity in place during an update — the new version
  ; writes it again a moment later, and pins keep their icon in between.
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\${APP_ID}"
    ; And everything the updater kept: the copy of the setup, a downloaded update.
    !insertmacro sfRemoveUpdaterFolder
  ${endif}
!macroend

!macro sfRemoveUpdaterFolder
  !ifdef APP_INSTALLER_STORE_FILE
    Push $0
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    ${StdUtils.GetParentPath} $0 "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
    ; Only ever the updater's own folder, never $LOCALAPPDATA itself.
    ${if} $0 != ""
    ${andIf} $0 != "$LOCALAPPDATA"
      RMDir /r "$0"
    ${endif}
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
    Pop $0
  !endif
!macroend

; ── Remove the program, never the library ────────────────────────────────
;
; The default uninstall does RMDir /r "$INSTDIR", which would delete the
; software library along with the app — every program the technician added,
; often tens of gigabytes that cannot simply be downloaded again. So removal is
; file by file: the wildcards cover everything Electron ships, and the closing
; RMDir is deliberately not recursive, so $INSTDIR disappears only when no
; library is left inside it. Future updates run THIS uninstaller first, so this
; is also what keeps the library safe on every update from now on.
!macro customRemoveFiles
  SetOutPath "$TEMP"

  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\swiftshader"
  ; The copy of the library a setup carried, if the app never ran to take it in.
  RMDir /r "$INSTDIR\library-seed"

  Delete "$INSTDIR\*.exe"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\*.html"
  Delete "$INSTDIR\*.txt"
  Delete "$INSTDIR\*.log"
  Delete "$INSTDIR\uninstallerIcon.ico"

  RMDir "$INSTDIR"
!macroend
