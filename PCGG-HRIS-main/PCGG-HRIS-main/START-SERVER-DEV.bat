@echo off
title PCGG HRIS - Dev Mode
echo ========================================
echo   PCGG HRIS - Development Mode
echo   (Vite dev server + Express backend)
echo ========================================
echo.

cd /d "%~dp0"

REM Start backend in a new window
start "PCGG HRIS Backend" cmd /k "cd server && node --watch index.js"

REM Wait a moment then start frontend
timeout /t 2 /nobreak >nul
start "PCGG HRIS Frontend" cmd /k "npm run dev"

echo Both servers started in separate windows.
echo Backend:  http://localhost:3000
echo Frontend: http://localhost:5173
echo.
pause
