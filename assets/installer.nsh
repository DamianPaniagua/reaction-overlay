; Leave nothing behind when the app is removed. Installing a newer version also runs the old uninstaller, and
; then everything stays as it is.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Takes our line out of Plex's settings.
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --clean-up'
    RMDir /r "$APPDATA\Reaction Overlay\scene-finder"
    ClearErrors
    ${GetParameters} $R0
    ${GetOptions} $R0 "/S" $R1
    ${if} ${Errors}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your templates, settings and website sign-ins?" IDNO keepThem
      RMDir /r "$APPDATA\Reaction Overlay"
      keepThem:
    ${endIf}
    ClearErrors
  ${endIf}
!macroend
