@echo off
setlocal
set HERE=%~dp0
set NODEEXE=

if exist "%HERE%node-path.txt" set /p NODEEXE=<"%HERE%node-path.txt"

if defined NODEEXE goto run

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install Node.js 18+ from https://nodejs.org/ , or write the full path of
  echo a Node-capable executable into tools\node-path.txt
  pause
  exit /b 1
)
set NODEEXE=node

:run
echo NEON SURVIVOR LAN server
echo.
echo This machine's IPv4 addresses:
ipconfig | findstr /c:"IPv4"
echo.
echo Keep this window open. Open the URL printed by the server on each device.
echo Ctrl+C stops the server.
echo.

set ELECTRON_RUN_AS_NODE=1
"%NODEEXE%" "%HERE%server.js"
