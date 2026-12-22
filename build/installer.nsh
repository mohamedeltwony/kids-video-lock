; Included by electron-builder into the NSIS installer (per-user install, so everything is under HKCU).
;
; electron-builder already writes, from package.json "fileAssociations":
;   HKCU\Software\Classes\KidsVideoLock.Video (the ProgID, with shell\open\command)
;   HKCU\Software\Classes\.<ext>\OpenWithProgids  KidsVideoLock.Video
; and removes them on uninstall.
;
; This file adds what Windows' Default Apps page needs to list the player as an app the parent can choose, and
; what lets the player open that page directly (ms-settings:defaultapps?registeredAppUser=Kids Video Lock):
;   HKCU\Software\KidsVideoLock\Capabilities  (name, description, icon, FileAssociations)
;   HKCU\Software\RegisteredApplications      "Kids Video Lock" = "Software\KidsVideoLock\Capabilities"
; Windows does not let an installer make itself the default; the parent confirms it in Settings.
;
; Keep in sync with src/main/defaults.js (APP_NAME, PROGID, EXTENSIONS); tests/installer.test.js checks it.

!define KVL_CAPS "Software\KidsVideoLock\Capabilities"
!define KVL_PROGID "KidsVideoLock.Video"
!define KVL_NAME "Kids Video Lock"

!macro kvlType EXT
  WriteRegStr HKCU "${KVL_CAPS}\FileAssociations" ".${EXT}" "${KVL_PROGID}"
!macroend

; electron-builder's association also sets the old-style default of .<ext> to the ProgID. On uninstall, clear it
; only if it still points at this player, so videos do not end up opening with nothing.
!macro kvlClearDefault EXT
  ReadRegStr $0 HKCU "Software\Classes\.${EXT}" ""
  StrCmp $0 "${KVL_PROGID}" 0 +2
    DeleteRegValue HKCU "Software\Classes\.${EXT}" ""
!macroend

!macro customInstall
  WriteRegStr HKCU "${KVL_CAPS}" "ApplicationName" "${KVL_NAME}"
  WriteRegStr HKCU "${KVL_CAPS}" "ApplicationDescription" "A video player for young children with a daily allowance."
  WriteRegStr HKCU "${KVL_CAPS}" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  !insertmacro kvlType "mp4"
  !insertmacro kvlType "mkv"
  !insertmacro kvlType "webm"
  !insertmacro kvlType "mov"
  !insertmacro kvlType "m4v"
  WriteRegStr HKCU "Software\RegisteredApplications" "${KVL_NAME}" "${KVL_CAPS}"
  WriteRegStr HKCU "Software\Classes\${KVL_PROGID}" "FriendlyTypeName" "Kids Video Lock video"
  ; electron-builder writes the open command as `$appExe "%1"` without quotes around the app path, which contains
  ; spaces ("...\Kids Video Lock\Kids Video Lock.exe"). Write it again, quoted.
  WriteRegStr HKCU "Software\Classes\${KVL_PROGID}\shell\open\command" "" '"$appExe" "%1"'

  ; Tell Explorer the associations changed (SHCNE_ASSOCCHANGED, SHCNF_FLUSH).
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "${KVL_NAME}"
  DeleteRegKey HKCU "Software\KidsVideoLock"
  !insertmacro kvlClearDefault "mp4"
  !insertmacro kvlClearDefault "mkv"
  !insertmacro kvlClearDefault "webm"
  !insertmacro kvlClearDefault "mov"
  !insertmacro kvlClearDefault "m4v"
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend
