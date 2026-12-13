@echo off
rem Change the play time of task "MorningAudio".
rem Usage: change_time.bat 07:30   (or double-click and type the time)
if "%~1"=="" (
  set /p T=New play time ^(HH:MM, e.g. 07:30^):
) else (
  set T=%~1
)
echo New time: %T%
schtasks /Create /F /TN "MorningAudio" /SC DAILY /ST %T% /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0morning_play.ps1\""
if %errorlevel% equ 0 (
  echo [OK] Done:
  schtasks /Query /TN "MorningAudio" /FO LIST
) else (
  echo [FAILED] Bad time format ^(use HH:MM like 07:30^)
)
pause
