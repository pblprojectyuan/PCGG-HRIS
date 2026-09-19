@echo off
title PCGG HRIS Server
echo ========================================
echo   PCGG HRIS - Starting Server
echo ========================================
echo.

REM Navigate to the project root
cd /d "%~dp0"

REM Build the frontend
echo [1/3] Building frontend...
call npm run build
if errorlevel 1 (
    echo ERROR: Frontend build failed.
    pause
    exit /b 1
)

REM Install server dependencies if needed
echo [2/3] Checking server dependencies...
cd server
call npm install --silent
cd ..

REM Start the server
echo [3/3] Starting server...
echo.
cd server
node index.js
