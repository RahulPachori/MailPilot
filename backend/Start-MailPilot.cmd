@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 LTS and reopen this file. & pause & exit /b 1)
if not exist node_modules\sanitize-html\package.json goto install
if not exist node_modules\.mailpilot-installed goto install
goto configured
:install
 call npm.cmd ci || goto failed
 echo installed>node_modules\.mailpilot-installed
:configured
if not exist .env (
 node setup.js || goto failed
 echo Set MONGO_URI to your MongoDB connection string. Save and close Notepad.
 start /wait notepad.exe .env
)
call npm.cmd start
:failed
pause

