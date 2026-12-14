!ifndef YOMI_LIFECYCLE_UI
!define YOMI_LIFECYCLE_UI
!define YOMI_LIFECYCLE_SOURCE "${__FILEDIR__}"

!include nsDialogs.nsh

!define MUI_CUSTOMFUNCTION_ABORT YomiHandleSystemClose
!define MUI_CUSTOMFUNCTION_UNABORT un.YomiHandleSystemClose

!define YOMI_INK 181411
!define YOMI_PAPER F6E7D2
!define YOMI_MUTED CAB6A0
!define YOMI_ACCENT B9432A

!macro YomiLifecycleVariables
  Var YomiDesktopShortcut
  Var YomiOpenWhenFinished
  Var YomiLifecycleDone
  Var YomiPanel
  Var YomiDpi
  Var YomiWidth
  Var YomiHeight
  Var YomiArtwork
  Var YomiArtworkBase
  Var YomiArtworkControl
  Var YomiArtworkHeight
  Var YomiArtworkShade
  Var YomiPhase
  Var YomiProgramIcon
  Var YomiTitleFont
  Var YomiTextFont
  Var YomiSmallFont
  Var YomiCaptionFont
  Var YomiPathInput
  Var YomiShortcutInput
  Var YomiLaunchInput
  Var YomiSizeLabel
  Var YomiProgressMeter
  Var YomiProgressLabel
  Var YomiProgressFile
  Var YomiProgressNumber
  Var YomiClose
  Var YomiWindowStyle
  Var YomiOriginalBounds
  Var YomiReadyButton
  Var YomiNativeProgressPage
  Var YomiNativeProgressBounds
!macroend

; Keep artwork and controls in the same coordinate system on high-DPI displays.
!macro YomiControl TYPE X Y WIDTH HEIGHT TEXT HANDLE
  System::Call 'kernel32::MulDiv(i ${X}, i $YomiDpi, i 96)i .r0'
  System::Call 'kernel32::MulDiv(i ${Y}, i $YomiDpi, i 96)i .r1'
  System::Call 'kernel32::MulDiv(i ${WIDTH}, i $YomiDpi, i 96)i .r2'
  System::Call 'kernel32::MulDiv(i ${HEIGHT}, i $YomiDpi, i 96)i .r3'
  ${NSD_Create${TYPE}} $0 $1 $2 $3 "${TEXT}"
  Pop ${HANDLE}
!macroend

!macro YomiLabel X Y WIDTH HEIGHT TEXT FONT INK BACKGROUND HANDLE
  !insertmacro YomiControl Label ${X} ${Y} ${WIDTH} ${HEIGHT} "${TEXT}" ${HANDLE}
  SetCtlColors ${HANDLE} ${INK} ${BACKGROUND}
  SendMessage ${HANDLE} ${WM_SETFONT} ${FONT} 1
!macroend

!macro YomiButton X Y WIDTH HEIGHT TEXT INK BACKGROUND HANDLE CALLBACK
  !insertmacro YomiControl Button ${X} ${Y} ${WIDTH} ${HEIGHT} "${TEXT}" ${HANDLE}
  System::Call 'uxtheme::SetWindowTheme(p ${HANDLE}, w "", w "")'
  SetCtlColors ${HANDLE} ${INK} ${BACKGROUND}
  SendMessage ${HANDLE} ${WM_SETFONT} $YomiTextFont 1
  ${NSD_OnClick} ${HANDLE} ${CALLBACK}
  Push ${HANDLE}
  Push ${WIDTH}
  Push ${HEIGHT}
  Push "${TEXT}"
  !if "${BACKGROUND}" == "${YOMI_ACCENT}"
    Push 0x002A43B9
  !else if "${INK}" == "${YOMI_MUTED}"
    Push 0x001A1E23
  !else
    Push 0x001C2128
  !endif
  Call ${YOMI_UI_PREFIX}YomiPaintButton
!macroend

!macro YomiCheckbox X Y WIDTH TEXT STATE HANDLE
  !insertmacro YomiControl Checkbox ${X} ${Y} ${WIDTH} 28 "${TEXT}" ${HANDLE}
  System::Call 'uxtheme::SetWindowTheme(p ${HANDLE}, w "", w "")'
  SetCtlColors ${HANDLE} ${YOMI_PAPER} ${YOMI_INK}
  SendMessage ${HANDLE} ${WM_SETFONT} $YomiTextFont 1
  ${NSD_SetState} ${HANDLE} ${STATE}
!macroend

!macro YomiCreateFont SIZE WEIGHT ITALIC FACE HANDLE
  System::Call 'kernel32::MulDiv(i ${SIZE}, i $YomiDpi, i 96)i .r0'
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0,i 0,i 0,i 0,i ${WEIGHT},i ${ITALIC},i 0,i 0,i 1,i 0,i 0,i 5,i 0,w "${FACE}")p.s'
  Pop ${HANDLE}
!macroend

!macro YomiLifecycleProgress PREFIX STEP FILE PERCENT
  Push "${STEP}"
  Push "${FILE}"
  Push "${PERCENT}"
  Call ${PREFIX}YomiUpdateProgress
!macroend

!macro YomiLifecycleFunctions PREFIX MODE ART ICON
!define YOMI_UI_PREFIX ${PREFIX}


Function ${PREFIX}YomiHideNativeControls
  Push $R8
  Push $R9
  StrCpy $R8 0
    yomi_hide_next:
      System::Call 'user32::FindWindowExW(p $HWNDPARENT,p $R8,p 0,p 0)p.s'
      Pop $R8
      ${If} $R8 != 0
        ${If} $R8 != $YomiPanel
          System::Call 'user32::GetWindowLongW(p $R8,i -16)i.s'
          Pop $R9
          IntOp $R9 $R9 & 0x10000000
          ${If} $R9 != 0
            System::Call 'user32::SetPropW(p $R8,w "YomikuraLifecycleHidden",p 1)'
            ShowWindow $R8 ${SW_HIDE}
          ${EndIf}
        ${EndIf}
        Goto yomi_hide_next
      ${EndIf}
  Pop $R9
  Pop $R8
FunctionEnd

Function ${PREFIX}YomiShowNativeControls
  Push $R8
  Push $R9
  StrCpy $R8 0
  yomi_show_next:
    System::Call 'user32::FindWindowExW(p $HWNDPARENT,p $R8,p 0,p 0)p.s'
    Pop $R8
    ${If} $R8 != 0
      System::Call 'user32::RemovePropW(p $R8,w "YomikuraLifecycleHidden")p.s'
      Pop $R9
      ${If} $R9 != 0
        ShowWindow $R8 ${SW_SHOW}
      ${EndIf}
      Goto yomi_show_next
    ${EndIf}
  Pop $R9
  Pop $R8
FunctionEnd

Function ${PREFIX}YomiOpenWindow
  System::Call 'user32::GetDpiForWindow(p $HWNDPARENT)i.s'
  Pop $YomiDpi
  ${If} $YomiDpi == 0
    StrCpy $YomiDpi 96
  ${EndIf}
  System::Call 'kernel32::MulDiv(i 680, i $YomiDpi, i 96)i.s'
  Pop $YomiWidth
  StrCpy $R0 490
  ${If} $YomiPhase == "running"
    StrCpy $R0 430
  ${ElseIf} $YomiPhase == "complete"
    StrCpy $R0 452
  ${EndIf}
  System::Call 'kernel32::MulDiv(i $R0, i $YomiDpi, i 96)i.s'
  Pop $YomiHeight

  ${If} $YomiWindowStyle == ""
    System::Alloc 16
    Pop $YomiOriginalBounds
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p $YomiOriginalBounds)'
    System::Call 'user32::GetWindowLongW(p $HWNDPARENT, i -16)i.s'
    Pop $YomiWindowStyle
    IntOp $R1 $YomiWindowStyle & 0xFF3BFFFF
    System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i rR1)'
    System::Call '*$YomiOriginalBounds(i .r0,i .r1,i .r2,i .r3)'
    IntOp $0 $0 + $2
    IntOp $0 $0 - $YomiWidth
    IntOp $0 $0 / 2
    IntOp $1 $1 + $3
    IntOp $1 $1 - $YomiHeight
    IntOp $1 $1 / 2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT,p 0,i r0,i r1,i $YomiWidth,i $YomiHeight,i 0x34)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT,i 33,*i 2,i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT,i 34,*i 0x00382E27,i 4)'
    Call ${PREFIX}YomiSetWindowIcons
  ${Else}
    System::Call 'user32::SetWindowPos(p $HWNDPARENT,p 0,i 0,i 0,i $YomiWidth,i $YomiHeight,i 0x12)'
  ${EndIf}

  Call ${PREFIX}YomiHideNativeControls
  System::Call 'user32::MoveWindow(p $YomiPanel,i 0,i 0,i $YomiWidth,i $YomiHeight,i 1)'
  System::Call 'user32::SetWindowPos(p $YomiPanel,p 0,i 0,i 0,i 0,i 0,i 0x13)'
  SetCtlColors $YomiPanel ${YOMI_PAPER} ${YOMI_INK}
FunctionEnd

Function ${PREFIX}YomiSetWindowIcons
  ; NSIS embeds both MUI icon variants in its main icon group (103).
  ; Set the window icons explicitly after removing the native frame.
  System::Call 'kernel32::GetModuleHandleW(p 0)p.r0'
  System::Call 'user32::LoadImageW(p r0,p 103,i 1,i 0,i 0,i 0x8040)p.r1'
  ${If} $1 != 0
    SendMessage $HWNDPARENT 0x0080 1 $1
  ${EndIf}
  System::Call 'user32::GetSystemMetricsForDpi(i 49,i $YomiDpi)i.r1'
  System::Call 'user32::LoadImageW(p r0,p 103,i 1,i r1,i r1,i 0x8000)p.r2'
  ${If} $2 != 0
    SendMessage $HWNDPARENT 0x0080 0 $2
  ${EndIf}
FunctionEnd

Function ${PREFIX}YomiRestoreWindow
  ${If} $YomiWindowStyle == ""
    Return
  ${EndIf}
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i $YomiWindowStyle)'
  System::Call '*$YomiOriginalBounds(i .r0,i .r1,i .r2,i .r3)'
  IntOp $2 $2 - $0
  IntOp $3 $3 - $1
  System::Call 'user32::SetWindowPos(p $HWNDPARENT,p 0,i r0,i r1,i r2,i r3,i 0x34)'
  System::Free $YomiOriginalBounds
  StrCpy $YomiWindowStyle ""
  Call ${PREFIX}YomiShowNativeControls
FunctionEnd

Function ${PREFIX}YomiScene
  !insertmacro YomiCreateFont 34 700 0 "Georgia" $YomiTitleFont
  !insertmacro YomiCreateFont 14 600 0 "Segoe UI" $YomiTextFont
  !insertmacro YomiCreateFont 13 400 0 "Segoe UI" $YomiSmallFont
  !insertmacro YomiCreateFont 17 400 1 "Georgia" $YomiCaptionFont

  !insertmacro YomiLabel 83 15 460 19 "Yomikura Desktop  ·  v${VERSION}" $YomiSmallFont ${YOMI_MUTED} ${YOMI_INK} $R7
  !insertmacro YomiLabel 82 32 475 43 "${MODE}" $YomiTitleFont ${YOMI_PAPER} ${YOMI_INK} $R7

  InitPluginsDir
  Push $OUTDIR
  SetOutPath "$PLUGINSDIR"
  !if "${ART}" != ""
    File /oname=yomi-lifecycle.bmp "${ART}"
  !endif
  !if "${ICON}" != ""
    File /oname=yomi-lifecycle.ico "${ICON}"
  !endif
  Pop $R1
  SetOutPath "$R1"

  !if "${ICON}" != ""
    !insertmacro YomiControl Icon 25 17 44 44 "" $R7
    System::Call 'kernel32::MulDiv(i 44, i $YomiDpi, i 96)i .r0'
    System::Call 'user32::LoadImageW(p 0,w "$PLUGINSDIR\yomi-lifecycle.ico",i 1,i r0,i r0,i 0x10)p.s'
    Pop $YomiProgramIcon
    SendMessage $R7 ${STM_SETIMAGE} ${IMAGE_ICON} $YomiProgramIcon
    System::Call 'kernel32::MulDiv(i 15,i $YomiDpi,i 96)i.r1'
    System::Call 'gdi32::CreateRoundRectRgn(i 0,i 0,i r0,i r0,i r1,i r1)p.r2'
    System::Call 'user32::SetWindowRgn(p $R7,p r2,i 1)i.r1'
    ${If} $1 == 0
      System::Call 'gdi32::DeleteObject(p r2)'
    ${EndIf}
  !endif

  !insertmacro YomiControl Bitmap 0 80 680 290 "" $YomiArtworkControl
  !if "${ART}" != ""
    System::Call 'kernel32::MulDiv(i 290, i $YomiDpi, i 96)i.s'
    Pop $YomiArtworkHeight
    System::Call 'user32::LoadImageW(p 0,w "$PLUGINSDIR\yomi-lifecycle.bmp",i 0,i $YomiWidth,i $YomiArtworkHeight,i 0x2010)p.s'
    Pop $YomiArtworkBase
    System::Call 'user32::CopyImage(p $YomiArtworkBase,i 0,i 0,i 0,i 0x2000)p.s'
    Pop $YomiArtwork
    Call ${PREFIX}YomiRenderArtwork
    SendMessage $YomiArtworkControl ${STM_SETIMAGE} ${IMAGE_BITMAP} $YomiArtwork
  !endif

  !insertmacro YomiButton 578 23 36 34 "–" ${YOMI_MUTED} ${YOMI_INK} $R7 ${PREFIX}YomiMinimize
  ${NSD_SetText} $R7 "Minimize"
  !insertmacro YomiButton 620 23 36 34 "×" ${YOMI_MUTED} ${YOMI_INK} $YomiClose ${PREFIX}YomiCancel
  ${NSD_SetText} $YomiClose "Close"
FunctionEnd


Function ${PREFIX}YomiPaintButton
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  System::Call 'kernel32::MulDiv(i $R2,i $YomiDpi,i 96)i.r2'
  System::Call 'kernel32::MulDiv(i $R3,i $YomiDpi,i 96)i.r3'
  System::Call 'user32::GetDC(p $R1)p.r0'
  System::Call 'gdi32::CreateCompatibleDC(p r0)p.r1'
  IntOp $2 $2 - 4
  IntOp $3 $3 - 4
  System::Call 'gdi32::CreateCompatibleBitmap(p r0,i r2,i r3)p.r4'
  System::Call 'user32::ReleaseDC(p $R1,p r0)'
  ${If} $4 == 0
    System::Call 'gdi32::DeleteDC(p r1)'
    Return
  ${EndIf}
  System::Call 'gdi32::SelectObject(p r1,p r4)p.r5'
  System::Alloc 16
  Pop $0
  System::Call '*$0(i 0,i 0,i r2,i r3)'
  System::Call 'gdi32::CreateSolidBrush(i 0x00111418)p.r6'
  System::Call 'user32::FillRect(p r1,p r0,p r6)'
  System::Call 'gdi32::DeleteObject(p r6)'
  System::Call 'gdi32::CreateSolidBrush(i $R5)p.r6'
  System::Call 'gdi32::SelectObject(p r1,p r6)p.r7'
  System::Call 'gdi32::CreatePen(i 0,i 1,i 0x00382E27)p.r8'
  System::Call 'gdi32::SelectObject(p r1,p r8)p.r9'
  System::Call 'gdi32::RoundRect(p r1,i 0,i 0,i r2,i r3,i 12,i 12)'
  System::Call 'gdi32::SelectObject(p r1,p r9)'
  System::Call 'gdi32::DeleteObject(p r8)'
  System::Call 'gdi32::SelectObject(p r1,p r7)'
  System::Call 'gdi32::DeleteObject(p r6)'
  System::Call 'gdi32::SelectObject(p r1,p $YomiTextFont)p.r6'
  System::Call 'gdi32::SetBkMode(p r1,i 1)'
  System::Call 'gdi32::SetTextColor(p r1,i 0x00D2E7F6)'
  System::Call 'user32::DrawTextW(p r1,w "$R4",i -1,p r0,i 0x825)'
  System::Call 'gdi32::SelectObject(p r1,p r6)'
  System::Free $0
  System::Call 'gdi32::SelectObject(p r1,p r5)'
  System::Call 'gdi32::DeleteDC(p r1)'
  System::Call 'user32::GetWindowLongW(p $R1,i -16)i.r0'
  IntOp $0 $0 | 0x8080
  System::Call 'user32::SetWindowLongW(p $R1,i -16,i r0)'
  SendMessage $R1 0x00F7 0 $4 $0
  ${If} $0 != 0
    System::Call 'gdi32::DeleteObject(p r0)'
  ${EndIf}
  ; Clip the classic button bevel and expose the palette surface with rounded corners.
  System::Call 'kernel32::MulDiv(i 11,i $YomiDpi,i 96)i.r1'
  System::Call 'gdi32::CreateRoundRectRgn(i 4,i 4,i r2,i r3,i r1,i r1)p.r0'
  System::Call 'user32::SetWindowRgn(p $R1,p r0,i 1)i.r1'
  ${If} $1 == 0
    System::Call 'gdi32::DeleteObject(p r0)'
  ${EndIf}
FunctionEnd


Function ${PREFIX}YomiRenderArtwork
  ${If} $YomiArtworkBase == 0
  ${OrIf} $YomiArtwork == 0
    Return
  ${EndIf}
  System::Store S
  System::Call 'gdi32::CreateCompatibleDC(p 0)p.r0'
  System::Call 'gdi32::CreateCompatibleDC(p 0)p.r1'
  System::Call 'gdi32::SelectObject(p r0,p $YomiArtwork)p.r2'
  System::Call 'gdi32::SelectObject(p r1,p $YomiArtworkBase)p.r3'
  System::Call 'gdi32::BitBlt(p r0,i 0,i 0,i $YomiWidth,i $YomiArtworkHeight,p r1,i 0,i 0,i 0x00CC0020)'
  System::Call 'gdi32::SelectObject(p r1,p r3)'
  ${If} $YomiArtworkShade != 0
    System::Call 'gdi32::CreateCompatibleBitmap(p r0,i 1,i 1)p.r4'
    System::Call 'gdi32::SelectObject(p r1,p r4)p.r5'
    System::Call 'gdi32::SetPixelV(p r1,i 0,i 0,i 0)'
    IntOp $6 $YomiArtworkShade << 16
    System::Call 'msimg32::AlphaBlend(p r0,i 0,i 0,i $YomiWidth,i $YomiArtworkHeight,p r1,i 0,i 0,i 1,i 1,i r6)'
    System::Call 'gdi32::SelectObject(p r1,p r5)'
    System::Call 'gdi32::DeleteObject(p r4)'
  ${EndIf}
  System::Call 'gdi32::SelectObject(p r0,p r2)'
  System::Call 'gdi32::DeleteDC(p r0)'
  System::Call 'gdi32::DeleteDC(p r1)'
  Call ${PREFIX}YomiCaption
  System::Call 'user32::InvalidateRect(p $YomiArtworkControl,p 0,i 0)'
  System::Store L
FunctionEnd

Function ${PREFIX}YomiCaption
  ${If} $YomiArtwork == 0
    Return
  ${EndIf}
  System::Call 'gdi32::CreateCompatibleDC(p 0)p .r4'
  System::Call 'gdi32::SelectObject(p r4,p $YomiArtwork)p .r5'
  System::Call 'gdi32::SetBkMode(p r4, i 1)'
  System::Call 'gdi32::SetTextColor(p r4, i 0x00A0B6CA)'
  System::Call 'gdi32::SelectObject(p r4,p $YomiSmallFont)p .r6'
  System::Alloc 16
  Pop $7
  System::Call 'kernel32::MulDiv(i 244, i $YomiDpi, i 96)i .r0'
  System::Call 'kernel32::MulDiv(i 656, i $YomiDpi, i 96)i .r1'
  System::Call 'kernel32::MulDiv(i 264, i $YomiDpi, i 96)i .r2'
  System::Call '*$7(i 0,i r0,i r1,i r2)'
  System::Call 'user32::DrawTextW(p r4,w "Y O M I K U R A",i -1,p r7,i 0x822)'
  System::Call 'gdi32::SetTextColor(p r4,i 0x00D2E7F6)'
  System::Call 'gdi32::SelectObject(p r4,p $YomiCaptionFont)'
  System::Call 'kernel32::MulDiv(i 263, i $YomiDpi, i 96)i .r0'
  System::Call 'kernel32::MulDiv(i 286, i $YomiDpi, i 96)i .r2'
  System::Call '*$7(i 0,i r0,i r1,i r2)'
  !if "${MODE}" == "Install"
    System::Call 'user32::DrawTextW(p r4,w "Stories feel brighter here.",i -1,p r7,i 0x822)'
  !else
    System::Call 'user32::DrawTextW(p r4,w "Your stories will wait for you.",i -1,p r7,i 0x822)'
  !endif
  System::Free $7
  System::Call 'gdi32::SelectObject(p r4,p r6)'
  System::Call 'gdi32::SelectObject(p r4,p r5)'
  System::Call 'gdi32::DeleteDC(p r4)'
FunctionEnd

Function ${PREFIX}YomiFreeScene
  System::Call 'user32::IsWindow(p $YomiPanel)i .r0'
  ${If} $0 != 0
    StrCpy $R8 0
    yomi_next_button:
      System::Call 'user32::FindWindowExW(p $YomiPanel,p $R8,w "Button",p 0)p.s'
      Pop $R8
      ${If} $R8 != 0
        SendMessage $R8 0x00F6 0 0 $R9
        ${If} $R9 != 0
          SendMessage $R8 0x00F7 0 0
          System::Call 'gdi32::DeleteObject(p $R9)'
        ${EndIf}
        Goto yomi_next_button
      ${EndIf}
    System::Call 'user32::DestroyWindow(p $YomiPanel)'
  ${EndIf}
  StrCpy $YomiPanel 0
  System::Call 'gdi32::DeleteObject(p $YomiArtwork)'
  System::Call 'gdi32::DeleteObject(p $YomiArtworkBase)'
  StrCpy $YomiArtworkBase 0
  System::Call 'user32::DestroyIcon(p $YomiProgramIcon)'
  System::Call 'gdi32::DeleteObject(p $YomiTitleFont)'
  System::Call 'gdi32::DeleteObject(p $YomiTextFont)'
  System::Call 'gdi32::DeleteObject(p $YomiSmallFont)'
  System::Call 'gdi32::DeleteObject(p $YomiCaptionFont)'
  StrCpy $YomiArtwork 0
  StrCpy $YomiProgramIcon 0
FunctionEnd

Function ${PREFIX}YomiMinimize
  Pop $R0
  ShowWindow $HWNDPARENT ${SW_MINIMIZE}
FunctionEnd

Function ${PREFIX}YomiCancel
  Pop $R0
  ${If} $YomiPhase == "complete"
    ; Complete must take the successful Finish path without invoking Launch.
    System::Call 'user32::PostMessageW(p $HWNDPARENT,i ${WM_COMMAND},p 1,p 0)'
  ${ElseIf} $YomiPhase == "ready"
    System::Call 'user32::PostMessageW(p $HWNDPARENT,i ${WM_COMMAND},p 2,p 0)'
  ${EndIf}
FunctionEnd

; Route system close through the same successful exit as the completion button.
Function ${PREFIX}YomiHandleSystemClose
  ${If} $YomiPhase == "complete"
    System::Call 'user32::PostMessageW(p $HWNDPARENT,i ${WM_COMMAND},p 1,p 0)'
    Abort
  ${EndIf}
FunctionEnd

Function ${PREFIX}YomiNext
  Pop $R0
  System::Call 'user32::PostMessageW(p $HWNDPARENT,i ${WM_COMMAND},p 1,p 0)'
FunctionEnd

!if "${MODE}" == "Install"
Function YomiShowAppSize
  ; Advisory volume information only. The lifecycle helper still validates
  ; the exact destination, permissions and staging headroom before install.
  Push $0
  Push $1
  Push $2
  IntOp $0 ${ESTIMATEDSIZE} + 1023
  IntOp $0 $0 / 1024
  StrCpy $0 "App estimate: $0 MiB"
  StrCpy $1 $INSTDIR 2 1
  StrCmp $1 ":\" 0 size_done
  StrCpy $1 $INSTDIR 3
  System::Call 'kernel32::GetDriveTypeW(w r1)i.r2'
  StrCmp $2 3 0 size_done
  System::Call 'kernel32::GetDiskFreeSpaceExW(w r1,*l .r1,p 0,p 0)i.r2'
  StrCmp $2 0 size_done
  System::Int64Op $1 / 1048576
  Pop $1
  StrCpy $2 $INSTDIR 2
  StrCpy $0 "$0  ·  $1 MiB free on $2"
  size_done:
  ${NSD_SetText} $YomiSizeLabel "$0"
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

Function ${PREFIX}YomiBrowse
  Pop $R0
  nsDialogs::SelectFolderDialog "Choose an installation folder for Yomikura" "$INSTDIR"
  Pop $R0
  ${If} $R0 != "error"
    StrCpy $INSTDIR $R0
    ${NSD_SetText} $YomiPathInput "$INSTDIR"
    Call YomiShowAppSize
  ${EndIf}
FunctionEnd
!endif

Function ${PREFIX}YomiReady
  Call ${PREFIX}SkipIfPassive
  ${If} $YomiStockMode == 1
    Abort
  ${EndIf}
  nsDialogs::Create 1018
  Pop $YomiPanel
  ${If} $YomiPanel == error
    Abort
  ${EndIf}
  StrCpy $YomiLifecycleDone 0
  StrCpy $YomiPhase "ready"
  !if "${MODE}" == "Install"
    StrCpy $YomiArtworkShade 28
  !else
    StrCpy $YomiArtworkShade 0
  !endif
  Call ${PREFIX}YomiOpenWindow
  Call ${PREFIX}YomiScene

  !if "${MODE}" == "Install"
    ${If} $YomiDesktopShortcut == ""
      StrCpy $YomiDesktopShortcut 1
      StrCpy $YomiOpenWhenFinished 1
    ${EndIf}
    !insertmacro YomiLabel 24 378 220 20 "Application folder" $YomiTextFont ${YOMI_PAPER} ${YOMI_INK} $R7
    !insertmacro YomiLabel 294 379 362 20 "" $YomiSmallFont ${YOMI_MUTED} ${YOMI_INK} $YomiSizeLabel
    Call YomiShowAppSize
    !insertmacro YomiLabel 24 397 526 24 "$INSTDIR" $YomiSmallFont ${YOMI_PAPER} ${YOMI_INK} $YomiPathInput
    System::Call 'user32::GetWindowLongW(p $YomiPathInput,i -16)i.r0'
    IntOp $0 $0 | 0x8200
    System::Call 'user32::SetWindowLongW(p $YomiPathInput,i -16,i r0)'
    !insertmacro YomiLabel 24 425 632 18 "Choose your library folder separately when you first open Yomikura." $YomiSmallFont ${YOMI_MUTED} ${YOMI_INK} $R7
    !insertmacro YomiButton 562 393 94 30 "Change…" ${YOMI_PAPER} ${YOMI_INK} $R7 ${PREFIX}YomiBrowse
    !insertmacro YomiCheckbox 23 451 169 "Desktop shortcut" $YomiDesktopShortcut $YomiShortcutInput
    !insertmacro YomiCheckbox 198 451 226 "Open when finished" $YomiOpenWhenFinished $YomiLaunchInput
    !insertmacro YomiButton 477 447 179 36 "Install Yomikura  →" ${YOMI_PAPER} ${YOMI_ACCENT} $YomiReadyButton ${PREFIX}YomiNext
  !else
    !insertmacro YomiLabel 24 403 394 24 "Remove only Yomikura Desktop" $YomiTextFont ${YOMI_PAPER} ${YOMI_INK} $R7
    !insertmacro YomiLabel 24 430 394 46 "Your library, settings and reading engine will stay.$\r$\nOffline chapters will also be kept." $YomiSmallFont ${YOMI_MUTED} ${YOMI_INK} $YomiSizeLabel
    !insertmacro YomiButton 418 416 94 40 "Cancel" ${YOMI_PAPER} ${YOMI_INK} $R7 ${PREFIX}YomiCancel
    !insertmacro YomiButton 524 416 132 40 "Remove app" ${YOMI_PAPER} ${YOMI_ACCENT} $YomiReadyButton ${PREFIX}YomiNext
  !endif
  ${NSD_SetFocus} $YomiReadyButton
  nsDialogs::Show
  Call ${PREFIX}YomiFreeScene
FunctionEnd

Function ${PREFIX}YomiCommit
  !if "${MODE}" == "Install"
    ${NSD_GetState} $YomiShortcutInput $YomiDesktopShortcut
    ${NSD_GetState} $YomiLaunchInput $YomiOpenWhenFinished
    Call YomiConfirmInstallLocation
  !else
    StrCpy $YomiUserAccepted 1
  !endif
FunctionEnd

Function ${PREFIX}YomiRunning
  ${If} $YomiStockMode == 1
    Return
  ${EndIf}
  ${If} $PassiveMode == 1
    Return
  ${EndIf}
  FindWindow $YomiNativeProgressPage "#32770" "" $HWNDPARENT
  ; InstFiles still owns the worker and its page. Restore its outer dialog procedure
  ; after creating the visual child so our next custom page can register normally.
  System::Call 'user32::GetWindowLongW(p $HWNDPARENT,i 4)i.s'
  nsDialogs::Create 1018
  Pop $YomiPanel
  Pop $R0
  System::Call 'user32::SetWindowLongW(p $HWNDPARENT,i 4,i $R0)'
  ${If} $YomiPanel == error
    Call ${PREFIX}YomiRestoreWindow
    Return
  ${EndIf}
  System::Alloc 16
  Pop $YomiNativeProgressBounds
  System::Call 'user32::GetWindowRect(p $YomiNativeProgressPage,p $YomiNativeProgressBounds)'
  System::Call 'user32::MapWindowPoints(p 0,p $HWNDPARENT,p $YomiNativeProgressBounds,i 2)'
  StrCpy $YomiPhase "running"
  Call ${PREFIX}YomiOpenWindow
  ; NSIS shows the original progress child after this callback returns. Keep it
  ; outside the client rect while it continues to receive worker notifications.
  System::Call 'user32::SetWindowPos(p $YomiNativeProgressPage,p 1,i $YomiWidth,i 0,i 0,i 0,i 0x11)'
  Call ${PREFIX}YomiScene
  EnableWindow $YomiClose 0
  !insertmacro YomiControl ProgressBar 0 370 680 60 "" $YomiProgressMeter
  System::Call 'uxtheme::SetWindowTheme(p $YomiProgressMeter,w "",w "")'
  SendMessage $YomiProgressMeter 0x0409 0 0x002A43B9
  SendMessage $YomiProgressMeter 0x2001 0 0x00151A21
  SendMessage $YomiProgressMeter 0x0406 0 100
  !insertmacro YomiLabel 23 380 484 24 "" $YomiTextFont ${YOMI_PAPER} transparent $YomiProgressLabel
  !insertmacro YomiLabel 23 404 484 20 "" $YomiSmallFont ${YOMI_MUTED} transparent $YomiProgressFile
  !insertmacro YomiLabel 606 391 51 26 "" $YomiTextFont ${YOMI_PAPER} transparent $YomiProgressNumber
  ; Put the progress background below the label windows for reliable transparent text.
  System::Call 'user32::SetWindowPos(p $YomiProgressMeter,p 1,i 0,i 0,i 0,i 0,i 0x13)'

  ShowWindow $YomiPanel ${SW_SHOW}
  !if "${MODE}" == "Install"
    !insertmacro YomiLifecycleProgress "${PREFIX}" "Preparing your reading room…" "" 0
  !else
    !insertmacro YomiLifecycleProgress "${PREFIX}" "Closing the reading room…" "" 0
  !endif
  SetAutoClose true
FunctionEnd

Function ${PREFIX}YomiUpdateProgress
  Exch $R0
  Exch 1
  Exch $R1
  Exch 2
  Exch $R2
  ${If} $YomiProgressMeter != ""
  ${AndIf} $YomiProgressMeter != 0
    !if "${MODE}" == "Install"
      IntOp $YomiArtworkShade 100 - $R0
      IntOp $YomiArtworkShade $YomiArtworkShade * 28
    !else
      IntOp $YomiArtworkShade $R0 * 38
    !endif
    IntOp $YomiArtworkShade $YomiArtworkShade / 100
    Call ${PREFIX}YomiRenderArtwork
    SendMessage $YomiProgressMeter 0x0402 $R0 0
    ${NSD_SetText} $YomiProgressLabel "$R2"
    ${NSD_SetText} $YomiProgressFile "$R1"
    ${NSD_SetText} $YomiProgressNumber "$R0%"
    System::Call 'user32::RedrawWindow(p $YomiPanel,p 0,p 0,i 0x185)'
  ${EndIf}
  Pop $R2
  Pop $R0
  Pop $R1
FunctionEnd

Function ${PREFIX}YomiSucceeded
  StrCpy $YomiLifecycleDone 1
  !if "${MODE}" == "Install"
    !insertmacro YomiLifecycleProgress "${PREFIX}" "Yomikura Desktop is installed." "" 100
  !else
    !insertmacro YomiLifecycleProgress "${PREFIX}" "Yomikura was removed." "" 100
  !endif
FunctionEnd

Function ${PREFIX}YomiFailed
  SetErrorLevel 2
  ${If} $PassiveMode == 1
  ${OrIf} $UpdateMode == 1
    Quit
  ${EndIf}
  ${If} $YomiProgressMeter == ""
  ${OrIf} $YomiProgressMeter == 0
    Return
  ${EndIf}
  StrCpy $YomiProgressMeter 0
  Call ${PREFIX}YomiFreeScene
  Call ${PREFIX}YomiRestoreWindow
  ${If} $YomiNativeProgressBounds != 0
    System::Call '*$YomiNativeProgressBounds(i .r0,i .r1,i,i)'
    System::Call 'user32::SetWindowPos(p $YomiNativeProgressPage,p 0,i r0,i r1,i 0,i 0,i 0x15)'
    System::Free $YomiNativeProgressBounds
    StrCpy $YomiNativeProgressBounds 0
  ${EndIf}
  ShowWindow $YomiNativeProgressPage ${SW_SHOW}
  SetAutoClose false
FunctionEnd

!if "${MODE}" == "Install"
Function ${PREFIX}YomiCompleteAction
  Pop $R0
  Call RunMainBinary
  System::Call 'user32::PostMessageW(p $HWNDPARENT,i ${WM_COMMAND},p 1,p 0)'
FunctionEnd
!endif

Function ${PREFIX}YomiComplete
  Call ${PREFIX}SkipIfPassive
  ${If} $YomiStockMode == 1
  ${OrIf} $YomiLifecycleDone != 1
    Abort
  ${EndIf}
  ${If} $YomiNativeProgressBounds != 0
    System::Free $YomiNativeProgressBounds
    StrCpy $YomiNativeProgressBounds 0
  ${EndIf}
  Call ${PREFIX}YomiFreeScene
  StrCpy $YomiProgressMeter 0
  nsDialogs::Create 1018
  Pop $YomiPanel
  ${If} $YomiPanel == error
    Call ${PREFIX}YomiRestoreWindow
    Abort
  ${EndIf}
  StrCpy $YomiPhase "complete"
  Call ${PREFIX}YomiOpenWindow
  Call ${PREFIX}YomiScene
  ; Re-enable system close only after a successful operation. MUI routes it
  ; through YomiHandleSystemClose instead of reporting a cancelled operation.
  GetDlgItem $R0 $HWNDPARENT 2
  EnableWindow $R0 1
  System::Call 'user32::GetSystemMenu(p $HWNDPARENT,i 0)p.r0'
  System::Call 'user32::EnableMenuItem(p r0,i 0xF060,i 0)'
  !if "${MODE}" == "Install"
    !insertmacro YomiLabel 24 401 22 24 "✓" $YomiTextFont ${YOMI_MUTED} transparent $R7
    !insertmacro YomiLabel 48 401 413 24 "Yomikura Desktop is installed." $YomiTextFont ${YOMI_PAPER} transparent $R7
    ${If} $YomiOpenWhenFinished == 1
      !insertmacro YomiButton 473 392 183 40 "Launch Yomikura  →" ${YOMI_PAPER} ${YOMI_ACCENT} $YomiReadyButton ${PREFIX}YomiCompleteAction
    ${Else}
      !insertmacro YomiButton 556 392 100 40 "Finish" ${YOMI_PAPER} ${YOMI_ACCENT} $YomiReadyButton ${PREFIX}YomiNext
    ${EndIf}
  !else
    !insertmacro YomiLabel 24 391 22 22 "✓" $YomiTextFont ${YOMI_MUTED} transparent $R7
    !insertmacro YomiLabel 48 391 455 22 "Yomikura Desktop was removed." $YomiTextFont ${YOMI_PAPER} transparent $R7
    !insertmacro YomiLabel 48 414 462 34 "Your library and offline chapters were kept. Shortcuts may remain." $YomiSmallFont ${YOMI_MUTED} transparent $R7
    !insertmacro YomiButton 556 392 100 40 "Finish" ${YOMI_PAPER} ${YOMI_ACCENT} $YomiReadyButton ${PREFIX}YomiNext
  !endif
  ${NSD_SetFocus} $YomiReadyButton
  nsDialogs::Show
  Call ${PREFIX}YomiFreeScene
FunctionEnd

!undef YOMI_UI_PREFIX
!macroend

!endif
