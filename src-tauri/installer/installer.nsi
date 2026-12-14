; Based on Tauri's MIT-licensed tauri-cli-v2.12.4 Windows installer template.
; Copyright (c) 2017 - Present Tauri Apps Contributors. See LICENSE_TAURI_MIT.
; Yomikura preserves reading data by default and only discards verified local data on request.
Unicode true
ManifestDPIAware true
; Add in `dpiAwareness` `PerMonitorV2` to manifest for Windows 10 1607+ (note this should not affect lower versions since they should be able to ignore this and pick up `dpiAware` `true` set by `ManifestDPIAware true`)
; Currently undocumented on NSIS's website but is in the Docs folder of source tree, see
; https://github.com/kichik/nsis/blob/5fc0b87b819a9eec006df4967d08e522ddd651c9/Docs/src/attributes.but#L286-L300
; https://github.com/tauri-apps/tauri/pull/10106
ManifestDPIAwareness PerMonitorV2

!if "{{compression}}" == "none"
  SetCompress off
!else
  ; Set the compression algorithm. We default to LZMA.
  SetCompressor /SOLID "{{compression}}"
!endif

; Keep above !include to stay ahead of any plugin command
; see https://github.com/tauri-apps/tauri/pull/15422#discussion_r3289239624
{{#if signed_plugins_path}}
!addplugindir "{{signed_plugins_path}}"
{{/if}}

!include MUI2.nsh
!include FileFunc.nsh
!include TextFunc.nsh
!include x64.nsh
!include WordFunc.nsh
!include "utils.nsh"
!include "FileAssociation.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "StrFunc.nsh"
${StrCase}
${StrLoc}
${StrRep}

{{#if installer_hooks}}
!include "{{installer_hooks}}"
{{/if}}

!define WEBVIEW2APPGUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

!define MANUFACTURER "{{manufacturer}}"
!define PRODUCTNAME "{{product_name}}"
!define VERSION "{{version}}"
!define VERSIONWITHBUILD "{{version_with_build}}"
!define HOMEPAGE "{{homepage}}"
!define INSTALLMODE "{{install_mode}}"
!define LICENSE "{{license}}"
!define INSTALLERICON "{{installer_icon}}"
!define SIDEBARIMAGE "{{sidebar_image}}"
!define HEADERIMAGE "{{header_image}}"
!define UNINSTALLERICON "{{uninstaller_icon}}"
!define UNINSTALLERHEADERIMAGE "{{uninstaller_header_image}}"
!define MAINBINARYNAME "{{main_binary_name}}"
!if "${MAINBINARYNAME}" != "app"
  !error "The lifecycle receipt policy must be updated before renaming app.exe."
!endif
!define MAINBINARYSRCPATH "{{main_binary_path}}"
!define BUNDLEID "{{bundle_id}}"
!define COPYRIGHT "{{copyright}}"
!define OUTFILE "{{out_file}}"
!define ARCH "{{arch}}"
!define ADDITIONALPLUGINSPATH "{{additional_plugins_path}}"
!define DISPLAYLANGUAGESELECTOR "{{display_language_selector}}"
!define INSTALLWEBVIEW2MODE "{{install_webview2_mode}}"
!define WEBVIEW2INSTALLERARGS "{{webview2_installer_args}}"
!define WEBVIEW2BOOTSTRAPPERPATH "{{webview2_bootstrapper_path}}"
!define WEBVIEW2INSTALLERPATH "{{webview2_installer_path}}"
!define MINIMUMWEBVIEW2VERSION "{{minimum_webview2_version}}"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"
!define UNINSTALLERSIGNCOMMAND "{{uninstaller_sign_cmd}}"
!define ESTIMATEDSIZE "{{estimated_size}}"
!define STARTMENUFOLDER "{{start_menu_folder}}"
!define YOMI_UNINSTALLER "yomikura-uninstall.exe"
!define YOMI_SETUP_MUTEX "Local\Yomikura.Windows.Setup"
!ifndef YOMI_LIFECYCLE_HELPER
  !define YOMI_LIFECYCLE_HELPER "${YOMI_LIFECYCLE_SOURCE}\.generated\yomikura-lifecycle.exe"
!endif
!if "${INSTALLMODE}" != "currentUser"
  !error "Yomikura's lifecycle installer supports current-user deployment only."
!endif

; Bind the helper's staged payload check to the bytes compiled into Setup.
; An override is available for compile-only template fixtures.
!ifndef YOMI_APP_DIGEST
  !tempfile YOMI_DIGEST_INCLUDE
  !system 'cmd.exe /D /S /C ""${YOMI_LIFECYCLE_HELPER}" emit-app-digest "${MAINBINARYSRCPATH}" > "${YOMI_DIGEST_INCLUDE}""' = 0
  !include "${YOMI_DIGEST_INCLUDE}"
  !delfile "${YOMI_DIGEST_INCLUDE}"
  !undef YOMI_DIGEST_INCLUDE
!endif

Var PassiveMode
Var UpdateMode
Var NoShortcutMode

Var YomiStockMode
Var YomiUserAccepted
Var YomiLifecycleError
Var YomiExplicitDestination
Var YomiRemoveCommand
!insertmacro YomiLifecycleVariables

Name "${PRODUCTNAME}"
BrandingText "${COPYRIGHT}"
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" "${COPYRIGHT}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

# additional plugins
!addplugindir "${ADDITIONALPLUGINSPATH}"

; Uninstaller signing command
!if "${UNINSTALLERSIGNCOMMAND}" != ""
  !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
!endif

RequestExecutionLevel user

; Installer icon
!if "${INSTALLERICON}" != ""
  !define MUI_ICON "${INSTALLERICON}"
!endif

; Installer sidebar image
!if "${SIDEBARIMAGE}" != ""
  !define MUI_WELCOMEFINISHPAGE_BITMAP "${SIDEBARIMAGE}"
!endif

; Uninstaller icon
!if "${UNINSTALLERICON}" != ""
  !define MUI_UNICON "${UNINSTALLERICON}"
!endif

; Define registry key to store installer language
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${MANUPRODUCTKEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "Installer Language"

; Installer pages, in display order. The normal desktop flow has one Ready page.
; 2. License Page (if defined)
!if "${LICENSE}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MUI_PAGE_LICENSE "${LICENSE}"
!endif

; Legacy WiX installations are detected without invoking their uninstallers.
Function FindWixInstall
  StrCpy $R6 ""
  StrCpy $0 0
  wix_loop:
    EnumRegKey $1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" wix_loop_done ; Exit loop if there is no more keys to loop on
    IntOp $0 $0 + 1
    ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "Publisher"
    StrCmp "$R0$R1" "${PRODUCTNAME}${MANUFACTURER}" 0 wix_loop
    ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    ${StrCase} $R1 $R0 "L"
    ${StrLoc} $R0 $R1 "msiexec" ">"
    StrCmp $R0 0 0 wix_loop_done
    StrCpy $R6 "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1"
  wix_loop_done:
FunctionEnd

; The stock pages remain available for maintenance and command-line install modes.
!define MUI_PAGE_CUSTOMFUNCTION_PRE YomiStockPage
!insertmacro MUI_PAGE_DIRECTORY

; 6. Start menu shortcut page
Var AppStartMenuFolder
!if "${STARTMENUFOLDER}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE YomiStockPage
  !define MUI_STARTMENUPAGE_DEFAULTFOLDER "${STARTMENUFOLDER}"
!else
  !define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!endif
!insertmacro MUI_PAGE_STARTMENU Application $AppStartMenuFolder

Page custom YomiReady YomiCommit
!define MUI_PAGE_CUSTOMFUNCTION_SHOW YomiRunning
!insertmacro MUI_PAGE_INSTFILES
Page custom YomiComplete

; 8. Finish page
;
; Don't auto jump to finish page after installation page,
; because the installation page has useful info that can be used debug any issues with the installer.
!define MUI_FINISHPAGE_NOAUTOCLOSE
; Use show readme button in the finish page as a button create a desktop shortcut
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(createDesktop)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateOrUpdateDesktopShortcut
; Show run app after installation.
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION RunMainBinary
!define MUI_PAGE_CUSTOMFUNCTION_PRE YomiStockPage
!insertmacro MUI_PAGE_FINISH

Function RunMainBinary
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

!define MUI_PAGE_CUSTOMFUNCTION_PRE un.YomiStockPage
!insertmacro MUI_UNPAGE_CONFIRM
UninstPage custom un.YomiReady un.YomiCommit
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.YomiRunning
!insertmacro MUI_UNPAGE_INSTFILES
UninstPage custom un.YomiComplete

; Languages
{{#each languages}}
!insertmacro MUI_LANGUAGE "{{this}}"
{{/each}}
!insertmacro MUI_RESERVEFILE_LANGDLL
{{#each language_files}}
  !include "{{this}}"
{{/each}}

!insertmacro YomiLifecycleFunctions "" "Install" "${HEADERIMAGE}" "${INSTALLERICON}"
!insertmacro YomiLifecycleFunctions "un." "Uninstall" "${UNINSTALLERHEADERIMAGE}" "${UNINSTALLERICON}"

!macro YomiStopInInit MESSAGE
  DetailPrint "${MESSAGE}"
  ${IfNot} ${Silent}
  ${AndIf} $PassiveMode != 1
  ${AndIf} $UpdateMode != 1
    MessageBox MB_ICONSTOP|MB_OK "${MESSAGE}"
  ${EndIf}
  SetErrorLevel 2
  Abort
!macroend

; Serialize Setup and Uninstall around the native helper and shell registration.
; Windows releases this lifetime mutex if the owning process exits.
!macro YomiAcquireSetupMutex
  System::Call 'kernel32::CreateMutexW(p 0,i 1,w "${YOMI_SETUP_MUTEX}") p .r0 ?e'
  Pop $1
  ${If} $0 == 0
  ${OrIf} $1 == 183
    !insertmacro YomiStopInInit "Close the other Yomikura Setup or Uninstall window, then try again."
  ${EndIf}
!macroend

!macro YomiEmbedHelper PREFIX
Function ${PREFIX}YomiExtractHelper
  InitPluginsDir
  ClearErrors
  File "/oname=$PLUGINSDIR\yomikura-lifecycle.exe" "${YOMI_LIFECYCLE_HELPER}"
  ${If} ${Errors}
    StrCpy $YomiLifecycleError "Setup could not prepare the lifecycle helper."
  ${Else}
    StrCpy $YomiLifecycleError ""
  ${EndIf}
FunctionEnd
!macroend

!insertmacro YomiEmbedHelper ""
!insertmacro YomiEmbedHelper "un."

; NSIS consumes /D= before .onInit and can discard its invalid path.
; Recover only the exact final suffix removed by the pinned NSIS bootstrap.
Function YomiReadDestination
  StrCpy $YomiExplicitDestination 0
  System::Call 'kernel32::GetCommandLineW() p.r0'
  System::Call 'kernel32::lstrlenW(p r0) i.r1'
  ${If} $1 >= ${NSIS_MAX_STRLEN}
    !insertmacro YomiStopInInit "The Setup command is too long. Run Setup again with a shorter destination."
  ${EndIf}
  System::Call '*$0(&w${NSIS_MAX_STRLEN} .r1)'
  StrLen $2 $CMDLINE
  StrCpy $3 $1 $2
  ${If} $3 != $CMDLINE
    !insertmacro YomiStopInInit "Setup could not verify the command line. Use a final unquoted /D= argument."
  ${EndIf}
  StrCpy $3 $1 "" $2
  ${If} $3 != ""
    StrCpy $0 $3 4
    ${If} $0 != " /D="
      !insertmacro YomiStopInInit "Setup could not read the requested folder. Use a final unquoted /D= argument."
    ${EndIf}
    StrCpy $INSTDIR $3 "" 4
    StrCpy $YomiExplicitDestination 1
  ${Else}
    ${GetOptions} "$CMDLINE" "/D=" $R0
    ${IfNot} ${Errors}
      !insertmacro YomiStopInInit "Use /D= as the final, unquoted Setup argument."
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInit
  StrCpy $YomiDesktopShortcut 1
  StrCpy $YomiOpenWhenFinished 1
  StrCpy $YomiUserAccepted 0
  StrCpy $YomiStockMode 0

  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}
  ${GetOptions} $CMDLINE "/NS" $NoShortcutMode
  ${IfNot} ${Errors}
    StrCpy $NoShortcutMode 1
  ${EndIf}
  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  !insertmacro SetContext
  !insertmacro YomiAcquireSetupMutex
  Call FindWixInstall
  ${If} $R6 != ""
    !insertmacro YomiStopInInit "Setup found an older Windows Installer package. Its files and uninstall program were left untouched."
  ${EndIf}

  Call YomiReadDestination
  ${If} $YomiExplicitDestination == 0
  ${AndIf} $INSTDIR == "${PLACEHOLDER_INSTALL_DIR}"
    StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"
    Call RestorePreviousInstallLocation
  ${EndIf}

  !if "${DISPLAYLANGUAGESELECTOR}" == "true"
    !insertmacro MUI_LANGDLL_DISPLAY
  !endif
  !if "${LICENSE}" != ""
    StrCpy $YomiStockMode 1
  !endif
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    StrCpy $YomiStockMode 1
  ${EndIf}
FunctionEnd

Section WebView2
  ${If} $YomiStockMode = 0
  ${AndIf} $YomiUserAccepted <> 1
    Call YomiFailed
    Abort "Setup could not confirm your installation choice."
  ${EndIf}
  Call YomiPreflight
  ${If} $YomiLifecycleError != ""
    Call YomiFailed
    Abort "$YomiLifecycleError"
  ${EndIf}
  !insertmacro YomiLifecycleProgress "" "Checking the reading room..." "WebView2 runtime" 5
  ; Check if Webview2 is already installed and skip this section
  ${If} ${RunningX64}
    ReadRegStr $4 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${Else}
    ReadRegStr $4 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${EndIf}
  ${If} $4 == ""
    ReadRegStr $4 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
  ${EndIf}

  ${If} $4 == ""
    ; Webview2 installation
    ;
    ; Skip if updating
    ${If} $UpdateMode <> 1
      !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
        !insertmacro YomiLifecycleProgress "" "Downloading the WebView2 runtime..." "MicrosoftEdgeWebview2Setup.exe" 10
        DetailPrint "$(webview2Downloading)"
        NSISdl::download "https://go.microsoft.com/fwlink/p/?LinkId=2124703" "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Pop $0
        ${If} $0 == "success"
          DetailPrint "$(webview2DownloadSuccess)"
        ${Else}
          DetailPrint "$(webview2DownloadError)"
          Abort "$(webview2AbortError)"
        ${EndIf}
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Goto install_webview2
      !endif

      !if "${INSTALLWEBVIEW2MODE}" == "embedBootstrapper"
        File "/oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" "${WEBVIEW2BOOTSTRAPPERPATH}"
        DetailPrint "$(installingWebview2)"
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Goto install_webview2
      !endif

      !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
        File "/oname=$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe" "${WEBVIEW2INSTALLERPATH}"
        DetailPrint "$(installingWebview2)"
        StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebView2RuntimeInstaller.exe"
        Goto install_webview2
      !endif

      Goto webview2_done

      install_webview2:
        ${GetFileName} "$6" $R0
        !insertmacro YomiLifecycleProgress "" "Installing WebView2..." "$R0" 14
        DetailPrint "$(installingWebview2)"
        ; $6 holds the path to the webview2 installer
        ClearErrors
        ExecWait '"$6" ${WEBVIEW2INSTALLERARGS} /install' $1
        ${IfNot} ${Errors}
        ${AndIf} $1 = 0
          DetailPrint "$(webview2InstallSuccess)"
        ${Else}
          DetailPrint "$(webview2InstallError)"
          Call YomiFailed
          Abort "$(webview2AbortError)"
        ${EndIf}
      webview2_done:
    ${EndIf}
  ${Else}
    !if "${MINIMUMWEBVIEW2VERSION}" != ""
      ${VersionCompare} "${MINIMUMWEBVIEW2VERSION}" "$4" $R0
      ${If} $R0 = 1
        update_webview:
          DetailPrint "$(installingWebview2)"
          ${If} ${RunningX64}
            ReadRegStr $R1 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate" "path"
          ${Else}
            ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\EdgeUpdate" "path"
          ${EndIf}
          ${If} $R1 == ""
            ReadRegStr $R1 HKCU "SOFTWARE\Microsoft\EdgeUpdate" "path"
          ${EndIf}
          ${If} $R1 != ""
            ; Chromium updater docs: https://source.chromium.org/chromium/chromium/src/+/main:docs/updater/user_manual.md
            ; Modified from "HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Microsoft EdgeWebView\ModifyPath"
            ExecWait `"$R1" /install appguid=${WEBVIEW2APPGUID}&needsadmin=true` $1
            ${If} $1 = 0
              DetailPrint "$(webview2InstallSuccess)"
            ${Else}
              MessageBox MB_ICONEXCLAMATION|MB_ABORTRETRYIGNORE "$(webview2InstallError)" IDIGNORE ignore IDRETRY update_webview
              Quit
              ignore:
            ${EndIf}
          ${EndIf}
      ${EndIf}
    !endif
  ${EndIf}
SectionEnd

!macro YomiWriteUnusedShellValue KEY NAME VALUE
  ClearErrors
  ReadRegStr $R2 SHCTX "${KEY}" "${NAME}"
  ${If} ${Errors}
    WriteRegStr SHCTX "${KEY}" "${NAME}" "${VALUE}"
  ${EndIf}
!macroend

!macro YomiRemoveMatchingShellValue KEY NAME VALUE
  ClearErrors
  ReadRegStr $R2 SHCTX "${KEY}" "${NAME}"
  ${IfNot} ${Errors}
  ${AndIf} $R2 == "${VALUE}"
    DeleteRegValue SHCTX "${KEY}" "${NAME}"
  ${EndIf}
!macroend

{{#each file_associations}}
!error "Add a verified Windows lifecycle ownership policy for this file association."
{{/each}}
{{#each deep_link_protocols}}
!error "Add a verified Windows lifecycle ownership policy for this deep-link protocol."
{{/each}}
{{#each resources}}
!error "The Windows lifecycle manifest has no entry for an extra bundle resource."
{{/each}}
{{#each binaries}}
!error "The Windows lifecycle manifest has no entry for an extra sidecar binary."
{{/each}}

Section Install
  !insertmacro YomiLifecycleProgress "" "Preparing your reading room..." "" 20

  ; Only the native helper publishes files in the install directory. Setup
  ; extracts the app and generated uninstaller into its private staging area.
  ClearErrors
  CreateDirectory "$PLUGINSDIR\yomikura-payload"
  ${If} ${Errors}
    Call YomiFailed
    Abort "Windows could not prepare the setup staging directory."
  ${EndIf}
  File "/oname=$PLUGINSDIR\yomikura-payload\${MAINBINARYNAME}.exe" "${MAINBINARYSRCPATH}"
  ${If} ${Errors}
    Call YomiFailed
    Abort "Setup could not extract the Yomikura executable."
  ${EndIf}
  ClearErrors
  File "/oname=$PLUGINSDIR\yomikura-payload\yomikura-uninstall-launcher.exe" "${YOMI_LIFECYCLE_SOURCE}\.generated\yomikura-uninstall-launcher.exe"
  ${If} ${Errors}
    Call YomiFailed
    Abort "Setup could not extract the uninstall controller."
  ${EndIf}
  ClearErrors
  WriteUninstaller "$PLUGINSDIR\yomikura-payload\${YOMI_UNINSTALLER}"
  ${If} ${Errors}
    Call YomiFailed
    Abort "Setup could not prepare the Yomikura uninstaller."
  ${EndIf}

  !insertmacro YomiLifecycleProgress "" "Installing Yomikura Desktop..." "${MAINBINARYNAME}.exe" 35
  nsExec::ExecToStack '"$PLUGINSDIR\yomikura-lifecycle.exe" install "$INSTDIR" "$PLUGINSDIR\yomikura-payload" "${MAINBINARYNAME}.exe" "${VERSION}" "${YOMI_APP_DIGEST}"'
  Pop $R0
  Pop $R1
  ${If} $R0 != "0"
    Call YomiFailed
    Abort "Yomikura could not be installed. $R1"
  ${EndIf}
  ${TrimNewLines} "$R1" $R1
  StrLen $R0 $R1
  ${If} $R0 != 64
    Call YomiFailed
    Abort "Setup could not read the verified uninstall controller identity."
  ${EndIf}
  StrCpy $YomiRemoveCommand "$\"$LOCALAPPDATA\app.yomikura\lifecycle\uninstall-$R1.exe$\" run-uninstaller $\"$INSTDIR$\""

  !insertmacro YomiLifecycleProgress "" "Registering Yomikura..." "" 70
  ; Register additional protocol integrations only when their slot is empty
  ; or their launch command already points to this verified installation.
  ReadRegStr $R0 SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open\command" ""
  ${If} $R0 == ""
  ${OrIf} $R0 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"--open-backup=%1$\""
    !insertmacro YomiWriteUnusedShellValue "Software\Classes\Yomikura.LibraryBackup" "" "Yomikura library backup"
    !insertmacro YomiWriteUnusedShellValue "Software\Classes\Yomikura.LibraryBackup\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
    WriteRegStr SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"--open-backup=%1$\""
    !insertmacro YomiWriteUnusedShellValue "Software\Classes\.tachibk\OpenWithProgids" "Yomikura.LibraryBackup" ""
  ${EndIf}
  ReadRegStr $R0 SHCTX "Software\Classes\yomikura\shell\open\command" ""
  ${If} $R0 == ""
  ${OrIf} $R0 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    !insertmacro YomiWriteUnusedShellValue "Software\Classes\yomikura" "" "URL:Yomikura"
    !insertmacro YomiWriteUnusedShellValue "Software\Classes\yomikura" "URL Protocol" ""
    WriteRegStr SHCTX "Software\Classes\yomikura\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ; Keep the previously installed legacy uninstall.exe outside the new receipt.
  WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR
  WriteRegStr SHCTX "${UNINSTKEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

  ; Registry information for add/remove programs
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "${MANUFACTURER}"
  WriteRegStr SHCTX "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoModify" "1"
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoRepair" "1"

  ${GetSize} "$INSTDIR" "/M=${YOMI_UNINSTALLER} /S=0K /G=0" $0 $1 $2
  IntOp $0 $0 + ${ESTIMATEDSIZE}
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"

  !if "${HOMEPAGE}" != ""
    WriteRegStr SHCTX "${UNINSTKEY}" "URLInfoAbout" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "URLUpdateInfo" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "HelpLink" "${HOMEPAGE}"
  !endif

  WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$YomiRemoveCommand"

  ; Verify the shell points to the new uninstall entry before reporting success.
  ClearErrors
  ReadRegStr $R0 SHCTX "${UNINSTKEY}" "UninstallString"
  ReadRegStr $R1 SHCTX "${UNINSTKEY}" "DisplayVersion"
  ReadRegStr $R2 SHCTX "${UNINSTKEY}" "InstallLocation"
  ReadRegStr $R3 SHCTX "${MANUPRODUCTKEY}" ""
  ${If} ${Errors}
  ${OrIf} $R0 != $YomiRemoveCommand
  ${OrIf} $R1 != "${VERSION}"
  ${OrIf} $R2 != "$\"$INSTDIR$\""
  ${OrIf} $R3 != $INSTDIR
    Call YomiFailed
    Abort "Windows could not register the Yomikura installation. Retry Setup to finish recovery."
  ${EndIf}

  nsExec::ExecToStack '"$PLUGINSDIR\yomikura-lifecycle.exe" finish-install "$INSTDIR" "${MAINBINARYNAME}.exe" "${VERSION}"'
  Pop $R0
  Pop $R1
  ${If} $R0 != "0"
    Call YomiFailed
    Abort "Setup could not confirm the installed state. Retry Setup to finish recovery. $R1"
  ${EndIf}

  !insertmacro YomiLifecycleProgress "" "Adding shortcuts..." "${PRODUCTNAME}.lnk" 85
  ; Create start menu shortcut
  !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
    Call CreateOrUpdateStartMenuShortcut
    Call CreateDestinationShortcuts
  !insertmacro MUI_STARTMENU_WRITE_END

  ; Silent and passive installs retain their existing shortcut behavior.
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    Call CreateOrUpdateDesktopShortcut
  ${ElseIf} $YomiStockMode = 0
  ${AndIf} $YomiDesktopShortcut = 1
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}

  ; Auto close this page for passive mode
  ${If} $PassiveMode = 1
    SetAutoClose true
  ${EndIf}
  Call YomiSucceeded
SectionEnd

Function .onInstSuccess
  ; Check for `/R` flag only in silent and passive installers because
  ; GUI installer has a toggle for the user to (re)start the app
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetOptions} $CMDLINE "/R" $R0
    ${IfNot} ${Errors}
      ${GetOptions} $CMDLINE "/ARGS" $R0
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$R0"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInstFailed
  Call YomiFailed
FunctionEnd

Function un.onUninstFailed
  Call un.YomiFailed
FunctionEnd

Function un.onInit
  StrCpy $YomiUserAccepted 0
  StrCpy $YomiStockMode 0
  !if "${INSTALLMODE}" != "currentUser"
    StrCpy $YomiStockMode 1
  !endif
  !insertmacro SetContext

  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_UNINIT
  !endif

  !insertmacro MUI_UNGETLANGUAGE

  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}
  !insertmacro YomiAcquireSetupMutex
  ${GetOptions} $CMDLINE "/BROKER=" $R0
  ${If} ${Errors}
    !insertmacro YomiStopInInit "Use the verified uninstall controller from Windows Settings or the retained recovery command."
  ${EndIf}
  StrCpy $YomiRemoveCommand "$\"$LOCALAPPDATA\app.yomikura\lifecycle\uninstall-$R0.exe$\" run-uninstaller $\"$INSTDIR$\""
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    StrCpy $YomiStockMode 1
  ${EndIf}
FunctionEnd

Section Uninstall
  ${If} $YomiStockMode = 0
  ${AndIf} $YomiUserAccepted <> 1
    Call un.YomiFailed
    Abort "Setup could not confirm your uninstall choice."
  ${EndIf}
  !insertmacro YomiLifecycleProgress "un." "Checking active reading sessions..." "${MAINBINARYNAME}.exe" 8
  Call un.YomiExtractHelper
  ${If} $YomiLifecycleError != ""
    Call un.YomiFailed
    Abort "$YomiLifecycleError"
  ${EndIf}
  ; If registration is missing, the helper requires a pending, authorized
  ; uninstall for this exact directory before it allows recovery.
  ReadRegStr $R0 SHCTX "${UNINSTKEY}" "UninstallString"
  ${If} $R0 != ""
    ReadRegStr $R1 SHCTX "${UNINSTKEY}" "InstallLocation"
    ReadRegStr $R2 SHCTX "${UNINSTKEY}" "DisplayIcon"
    ${If} $R0 != $YomiRemoveCommand
    ${OrIf} $R1 != "$\"$INSTDIR$\""
    ${OrIf} $R2 != "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
      Call un.YomiFailed
      Abort "The Windows uninstall registration belongs to a different installation."
    ${EndIf}
  ${EndIf}

  !insertmacro YomiLifecycleProgress "un." "Removing Yomikura Desktop..." "${MAINBINARYNAME}.exe" 25
  nsExec::ExecToStack '"$PLUGINSDIR\yomikura-lifecycle.exe" uninstall "$INSTDIR" "${MAINBINARYNAME}.exe"'
  Pop $R0
  Pop $R1
  ${If} $R0 != "0"
    Call un.YomiFailed
    Abort "Yomikura could not be removed. $R1"
  ${EndIf}

  ; Remove only matching application values. Unexpected edits and nested
  ; registry keys remain in place.
  ReadRegStr $R7 SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open\command" ""
  ${If} $R7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"--open-backup=%1$\""
    !insertmacro YomiRemoveMatchingShellValue "Software\Classes\.tachibk\OpenWithProgids" "Yomikura.LibraryBackup" ""
    !insertmacro YomiRemoveMatchingShellValue "Software\Classes\Yomikura.LibraryBackup" "" "Yomikura library backup"
    !insertmacro YomiRemoveMatchingShellValue "Software\Classes\Yomikura.LibraryBackup\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
    DeleteRegValue SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open\command" ""
    DeleteRegKey /ifempty SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open\command"
    DeleteRegKey /ifempty SHCTX "Software\Classes\Yomikura.LibraryBackup\shell\open"
    DeleteRegKey /ifempty SHCTX "Software\Classes\Yomikura.LibraryBackup\shell"
    DeleteRegKey /ifempty SHCTX "Software\Classes\Yomikura.LibraryBackup\DefaultIcon"
    DeleteRegKey /ifempty SHCTX "Software\Classes\Yomikura.LibraryBackup"
  ${EndIf}
  ReadRegStr $R7 SHCTX "Software\Classes\yomikura\shell\open\command" ""
  ${If} $R7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    !insertmacro YomiRemoveMatchingShellValue "Software\Classes\yomikura" "" "URL:Yomikura"
    !insertmacro YomiRemoveMatchingShellValue "Software\Classes\yomikura" "URL Protocol" ""
    DeleteRegValue SHCTX "Software\Classes\yomikura\shell\open\command" ""
    DeleteRegKey /ifempty SHCTX "Software\Classes\yomikura\shell\open\command"
    DeleteRegKey /ifempty SHCTX "Software\Classes\yomikura\shell\open"
    DeleteRegKey /ifempty SHCTX "Software\Classes\yomikura\shell"
    DeleteRegKey /ifempty SHCTX "Software\Classes\yomikura"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  !insertmacro YomiLifecycleProgress "un." "Cleaning up shortcuts and registry..." "${PRODUCTNAME}.lnk" 65
  ; A shortcut can be changed after setup. Retain entries whose files lack a
  ; verified ownership record instead of removing files at guessed paths.
  DetailPrint "Existing shortcuts were kept because their ownership could not be verified."

  ; Withdraw the current uninstall command first so retries can distinguish
  ; a partially cleared registration. The helper keeps the verified uninstaller
  ; on disk until shell-registration cleanup is confirmed.
  ReadRegStr $R0 SHCTX "${UNINSTKEY}" "UninstallString"
  ReadRegStr $R1 SHCTX "${UNINSTKEY}" "InstallLocation"
  ReadRegStr $R2 SHCTX "${UNINSTKEY}" "DisplayIcon"
  ${If} $R0 != ""
    ${If} $R0 != $YomiRemoveCommand
    ${OrIf} $R1 != "$\"$INSTDIR$\""
    ${OrIf} $R2 != "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
      Call un.YomiFailed
      Abort "Yomikura was removed, but its changed Windows registration was kept."
    ${EndIf}
    DeleteRegValue SHCTX "${UNINSTKEY}" "UninstallString"
    ReadRegStr $R0 SHCTX "${UNINSTKEY}" "UninstallString"
    ${If} $R0 != ""
      Call un.YomiFailed
      Abort "Yomikura was removed, but Windows still points to the uninstaller. Run Uninstall again to finish."
    ${EndIf}
  ${EndIf}

  ${If} $R1 == "$\"$INSTDIR$\""
    ${If} $R2 != ""
    ${AndIf} $R2 != "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
      Call un.YomiFailed
      Abort "Yomikura was removed, but its changed Windows registration was kept."
    ${EndIf}
    DeleteRegValue SHCTX "${UNINSTKEY}" "MainBinaryName"
    DeleteRegValue SHCTX "${UNINSTKEY}" "DisplayName"
    DeleteRegValue SHCTX "${UNINSTKEY}" "DisplayIcon"
    DeleteRegValue SHCTX "${UNINSTKEY}" "DisplayVersion"
    DeleteRegValue SHCTX "${UNINSTKEY}" "Publisher"
    DeleteRegValue SHCTX "${UNINSTKEY}" "NoModify"
    DeleteRegValue SHCTX "${UNINSTKEY}" "NoRepair"
    DeleteRegValue SHCTX "${UNINSTKEY}" "EstimatedSize"
    DeleteRegValue SHCTX "${UNINSTKEY}" "URLInfoAbout"
    DeleteRegValue SHCTX "${UNINSTKEY}" "URLUpdateInfo"
    DeleteRegValue SHCTX "${UNINSTKEY}" "HelpLink"
    ReadRegStr $R0 SHCTX "${UNINSTKEY}" "DisplayName"
    ${If} $R0 != ""
      Call un.YomiFailed
      Abort "Yomikura was removed, but its Windows entry is still visible. Retry with the same uninstall controller: $YomiRemoveCommand."
    ${EndIf}
    DeleteRegValue SHCTX "${UNINSTKEY}" "InstallLocation"
    DeleteRegKey /ifempty SHCTX "${UNINSTKEY}"
  ${EndIf}

  nsExec::ExecToStack '"$PLUGINSDIR\yomikura-lifecycle.exe" finish-uninstall "$INSTDIR" "${MAINBINARYNAME}.exe"'
  Pop $R0
  Pop $R1
  ${If} $R0 != "0"
    Call un.YomiFailed
    Abort "The app was removed, but final cleanup needs attention. Retry with the same uninstall controller: $YomiRemoveCommand. $R1"
  ${EndIf}

  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    SetAutoClose true
  ${EndIf}
  Call un.YomiSucceeded
SectionEnd


Function YomiStockPage
  Call SkipIfPassive
  ${If} $YomiStockMode <> 1
    Abort
  ${EndIf}
FunctionEnd

Function un.YomiStockPage
  Call un.SkipIfPassive
  ${If} $YomiStockMode <> 1
    Abort
  ${EndIf}
FunctionEnd

Function YomiConfirmInstallLocation
  StrCpy $YomiUserAccepted 0
  Call YomiPreflight
  ${If} $YomiLifecycleError != ""
    MessageBox MB_ICONEXCLAMATION|MB_OK "$YomiLifecycleError"
    Abort
  ${EndIf}
  StrCpy $YomiUserAccepted 1
FunctionEnd

Function YomiPreflight
  StrCpy $YomiLifecycleError ""
  ${StrLoc} $R0 "$INSTDIR" "$\"" ">"
  ${If} $R0 != ""
    StrCpy $YomiLifecycleError "Choose an ordinary installation folder without quotation marks."
    Return
  ${EndIf}
  StrLen $R0 $INSTDIR
  StrLen $R1 $LOCALAPPDATA
  IntOp $R0 $R0 + $R1
  IntOp $R0 $R0 + 128
  ${If} $R0 >= ${NSIS_MAX_STRLEN}
    StrCpy $YomiLifecycleError "Choose a shorter installation folder so Windows can register Uninstall."
    Return
  ${EndIf}
  ${StrRep} $INSTDIR "$INSTDIR" "/" "\"
  StrCpy $R0 $INSTDIR 1
  ${StrCase} $R0 $R0 "U"
  StrCpy $R1 $INSTDIR "" 1
  StrCpy $INSTDIR "$R0$R1"
  yomi_trim_destination:
    StrCpy $R0 $INSTDIR 1 -1
    StrCmp $R0 "\" 0 yomi_destination_normalized
    StrCpy $INSTDIR $INSTDIR -1
    Goto yomi_trim_destination
  yomi_destination_normalized:
  ReadRegStr $R0 SHCTX "${UNINSTKEY}" "UninstallString"
  ${If} $R0 != ""
    ReadRegStr $R1 SHCTX "${MANUPRODUCTKEY}" ""
    ReadRegStr $R2 SHCTX "${UNINSTKEY}" "InstallLocation"
    ${If} $R1 == ""
    ${OrIf} $INSTDIR != $R1
    ${OrIf} $R2 != "$\"$R1$\""
      StrCpy $YomiLifecycleError "Choose the existing Yomikura installation folder to continue."
      Return
    ${EndIf}
    ; The native installer validates the prior uninstall command against its receipt.
    ReadRegStr $R0 SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $R0 == ""
      StrCpy $YomiLifecycleError "Setup could not read the existing Yomikura version."
      Return
    ${EndIf}
    nsis_tauri_utils::SemverCompare "${VERSION}" $R0
    Pop $R0
    ${If} $R0 == -1
      StrCpy $YomiLifecycleError "Use the installed Yomikura version or a newer installer."
      Return
    ${EndIf}
  ${EndIf}
  Call YomiExtractHelper
  ${If} $YomiLifecycleError != ""
    Return
  ${EndIf}
  IntOp $R0 ${ESTIMATEDSIZE} * 1024
  nsExec::ExecToStack '"$PLUGINSDIR\yomikura-lifecycle.exe" preflight "$INSTDIR" "${MAINBINARYNAME}.exe" "$R0"'
  Pop $R0
  Pop $R1
  ${If} $R0 != "0"
    StrCpy $YomiLifecycleError "Setup could not verify the installation folder. $R1"
  ${EndIf}
FunctionEnd

Function RestorePreviousInstallLocation
  ReadRegStr $4 SHCTX "${MANUPRODUCTKEY}" ""
  StrCmp $4 "" +2 0
    StrCpy $INSTDIR $4
FunctionEnd

Function Skip
  Abort
FunctionEnd

Function SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd
Function un.SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd

!macro YomiCreateShortcut TARGET ARGS
  ; CopyFileW with bFailIfExists preserves unknown files even if they appear
  ; while setup creates the new link in private staging.
  ${IfNot} ${FileExists} "${TARGET}"
    ClearErrors
    CreateShortcut "$PLUGINSDIR\yomikura-new.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "${ARGS}"
    ${IfNot} ${Errors}
      !insertmacro SetLnkAppUserModelId "$PLUGINSDIR\yomikura-new.lnk"
      System::Call 'kernel32::CopyFileW(w "$PLUGINSDIR\yomikura-new.lnk",w "${TARGET}",i 1)'
    ${EndIf}
  ${EndIf}
!macroend

Function CreateOrUpdateStartMenuShortcut
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}
  StrCpy $R1 "$SMPROGRAMS"
  !if "${STARTMENUFOLDER}" != ""
    StrCpy $R1 "$SMPROGRAMS\$AppStartMenuFolder"
    CreateDirectory "$R1"
  !endif
  !insertmacro YomiCreateShortcut "$R1\${PRODUCTNAME}.lnk" ""
FunctionEnd

Function CreateDestinationShortcuts
  ${If} $NoShortcutMode = 1
    Return
  ${EndIf}
  StrCpy $R1 "$SMPROGRAMS"
  !if "${STARTMENUFOLDER}" != ""
    StrCpy $R1 "$SMPROGRAMS\$AppStartMenuFolder"
  !endif
  !insertmacro IsShortcutTarget "$R1\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $0
  ${If} $0 <> 1
    Return
  ${EndIf}
  !insertmacro YomiCreateShortcut "$R1\${PRODUCTNAME} Updates.lnk" "--open=updates"
  !insertmacro YomiCreateShortcut "$R1\${PRODUCTNAME} Downloads.lnk" "--open=downloads"
FunctionEnd

Function CreateOrUpdateDesktopShortcut
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}
  !insertmacro YomiCreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" ""
FunctionEnd
