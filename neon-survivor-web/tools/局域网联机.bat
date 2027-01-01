@echo off
setlocal
set HERE=%~dp0
set PORTFILE=%TEMP%\neon-survivor-lan-port.txt

REM Reuse only a server that speaks the current protocol; otherwise restart it.
if not exist "%PORTFILE%" goto startserver
set /p OLD=<"%PORTFILE%"
if "%OLD%"=="" goto startserver

set "PROTO="
for /f "delims=" %%a in ('curl -s --max-time 2 "http://127.0.0.1:%OLD%/__proto" 2^>nul') do set "PROTO=%%a"
if "%PROTO%"=="2" goto reuse

echo Restarting an outdated LAN server on port %OLD%...
curl -s -o NUL --max-time 2 "http://127.0.0.1:%OLD%/__stop" >nul 2>nul
timeout /t 2 >nul
goto startserver

:reuse
echo Reusing the LAN server already running on port %OLD%.
start "" "http://127.0.0.1:%OLD%/?lan=1&host=1"
exit /b 0

:startserver
del "%PORTFILE%" >nul 2>nul
start "NEON SURVIVOR LAN" /min "%HERE%serve.bat"

set /a tries=0
:waitport
if exist "%PORTFILE%" goto open
timeout /t 1 >nul
set /a tries+=1
if %tries% lss 20 goto waitport
echo.
echo The LAN server did not start. Check the NEON SURVIVOR LAN window for errors.
pause
exit /b 1

:open
set /p LANPORT=<"%PORTFILE%"
echo Opening http://127.0.0.1:%LANPORT%/?lan=1&host=1
start "" "http://127.0.0.1:%LANPORT%/?lan=1&host=1"
exit /b 0
