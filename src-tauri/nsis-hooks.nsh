!macro NSIS_HOOK_POSTINSTALL
  Delete "$DESKTOP\c001apk-desktop.lnk"
  CreateShortCut "$DESKTOP\c001apk Desktop.lnk" "$INSTDIR\c001apk-desktop.exe"
  Delete "$SMPROGRAMS\c001apk-desktop\c001apk-desktop.lnk"
  CreateDirectory "$SMPROGRAMS\c001apk Desktop"
  CreateShortCut "$SMPROGRAMS\c001apk Desktop\c001apk Desktop.lnk" "$INSTDIR\c001apk-desktop.exe"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$DESKTOP\c001apk Desktop.lnk"
  RMDir /r "$SMPROGRAMS\c001apk Desktop"
!macroend
