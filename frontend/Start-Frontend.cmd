@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 LTS and reopen this file. & pause & exit /b 1)
if not exist node_modules\.bin\vite.cmd (
  call npm.cmd ci --cache .npm-cache || goto failed
)
echo MailPilot frontend: http://localhost:5173
echo Sample inbox: http://localhost:5173/inbox?demo=1
call npm.cmd run dev
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
