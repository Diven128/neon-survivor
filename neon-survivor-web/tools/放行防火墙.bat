@echo off
setlocal
set PORT=%~1
if "%PORT%"=="" set PORT=8787

REM ???????????????????? 8787?
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -ArgumentList '%PORT%' -Verb RunAs"
  exit /b
)

echo Adding Windows Firewall rule for NEON SURVIVOR LAN (TCP %PORT%)...
netsh advfirewall firewall delete rule name="NEON SURVIVOR LAN %PORT%" >nul 2>&1
netsh advfirewall firewall add rule name="NEON SURVIVOR LAN %PORT%" dir=in action=allow protocol=TCP localport=%PORT% profile=any

echo.
echo Done. Port %PORT% is now allowed for all network profiles.
echo.
pause
