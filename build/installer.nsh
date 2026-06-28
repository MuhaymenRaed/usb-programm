; Write the AppUserModelID registry entry during install so Windows resolves
; "Service Flash USB" (not "Electron") the very first time the app runs.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\AppUserModelId\iq.sajjadtech.serviceflash" "DisplayName" "Service Flash USB"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\iq.sajjadtech.serviceflash" "IconPath" "$INSTDIR\Service Flash USB.exe,0"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\iq.sajjadtech.serviceflash"
!macroend
