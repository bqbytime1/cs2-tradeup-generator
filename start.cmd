@echo off
rem Builds the site with fresh prices and opens a local copy at http://localhost:4173.
rem The public site updates itself on GitHub; this is only for trying changes locally.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install || exit /b 1
)
call npm run site || exit /b 1
call npm run preview -- --open
