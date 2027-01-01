@echo off
setlocal
set EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
set ROOT=file:///C:/Users/admin/Documents/deepseek-harness/default-workspace
set OUT=C:\Users\admin\Documents\deepseek-harness\default-workspace\neon-survivor-web\tools\shots
REM browser profile goes to TEMP so the repo stays clean
set PROF=%TEMP%\neon-shotprof

if not exist "%OUT%" mkdir "%OUT%"

call :shot menu   "%ROOT%/neon-survivor-web/index.html" 2000
call :shot codex  "%ROOT%/neon-survivor-web/tools/shot.html?scene=codex" 2500
call :shot play   "%ROOT%/neon-survivor-web/tools/shot.html?scene=play" 4000
call :shot boss   "%ROOT%/neon-survivor-web/tools/shot.html?scene=boss" 5000
call :shot talents "%ROOT%/neon-survivor-web/tools/shot.html?scene=talents" 3000
call :shot coop   "%ROOT%/neon-survivor-web/tools/shot.html?scene=coop" 4000
call :shot versus "%ROOT%/neon-survivor-web/tools/shot.html?scene=versus" 4000
call :shot over   "%ROOT%/neon-survivor-web/tools/shot.html?scene=over" 3000
goto :eof

:shot
"%EDGE%" --headless=new --no-sandbox --disable-gpu --hide-scrollbars ^
  --force-device-scale-factor=1 --window-size=1440,810 ^
  --user-data-dir="%PROF%" --run-all-compositor-stages-before-draw ^
  --virtual-time-budget=%~3 --screenshot="%OUT%\%~1.png" "%~2" >nul 2>nul
echo %~1 EXIT=%ERRORLEVEL%
goto :eof
