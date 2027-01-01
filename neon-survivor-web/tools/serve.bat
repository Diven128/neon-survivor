@echo off
setlocal
set HERE=%~dp0
set NODEEXE=

REM 1) optional tools\node-path.txt; ignore it if the path no longer exists
if exist "%HERE%node-path.txt" (
  for /f "usebackq delims=" %%a in ("%HERE%node-path.txt") do (
    if not defined NODEEXE set "NODEEXE=%%a"
  )
)
if defined NODEEXE (
  if exist "%NODEEXE%" goto run
  if exist "%HERE%%NODEEXE%" (
    set "NODEEXE=%HERE%%NODEEXE%"
    goto run
  )
  set "NODEEXE="
)

REM 2) portable Node placed in tools\node (optional, not downloaded)
if exist "%HERE%node\node.exe" (
  set "NODEEXE=%HERE%node\node.exe"
  goto run
)

REM 3) common install locations
if exist "%ProgramFiles%\nodejs\node.exe" (
  set "NODEEXE=%ProgramFiles%\nodejs\node.exe"
  goto run
)
if exist "%ProgramFiles(x86)%\nodejs\node.exe" (
  set "NODEEXE=%ProgramFiles(x86)%\nodejs\node.exe"
  goto run
)
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "NODEEXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
  goto run
)

REM 4) node on PATH
where node >nul 2>nul
if not errorlevel 1 (
  set "NODEEXE=node"
  goto run
)

echo.
echo Node.js was not found on this computer.
echo Install Node.js 18+ once (it works offline afterwards), or put the path
echo of a portable node.exe into tools\node-path.txt, or place it in tools\node\.
echo.
pause
exit /b 1

:run
set ELECTRON_RUN_AS_NODE=1
echo NEON SURVIVOR LAN server
echo.
echo Node: %NODEEXE%
echo.
echo This machine's IPv4 addresses:
ipconfig | findstr /c:"IPv4"
echo.
echo Keep this window open. Open the URL printed by the server on each device.
echo Ctrl+C stops the server.
echo.
"%NODEEXE%" "%HERE%server.js"
