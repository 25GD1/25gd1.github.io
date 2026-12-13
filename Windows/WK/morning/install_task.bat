@echo off
schtasks /Create /F /TN "MorningAudio" /SC DAILY /ST 07:30 /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0morning_play.ps1\""
if %errorlevel% equ 0 (
  echo [OK] Task created: daily 07:30
  schtasks /Query /TN "MorningAudio" /FO LIST
) else (
  echo [FAILED]
)
pause
