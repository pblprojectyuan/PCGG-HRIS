@echo off
title PCGG HRIS - Import Database
echo ========================================
echo   PCGG HRIS - Database Import
echo ========================================
echo.

REM Find the most recent .dump file in this folder
set BACKUP_FILE=
for %%f in ("%~dp0*.dump") do set BACKUP_FILE=%%f

if "%BACKUP_FILE%"=="" (
    echo ERROR: No .dump file found in this folder.
    echo Place the pcgg_hris_backup_*.dump file next to this script.
    pause
    exit /b 1
)

echo Found backup: %BACKUP_FILE%
echo.
echo This will CREATE the pcgg_hris database and restore all data.
echo Enter your PostgreSQL password when prompted.
echo.
set /p CONFIRM=Continue? (Y/N): 
if /i not "%CONFIRM%"=="Y" exit /b 0

echo.
echo [1/2] Creating database...
createdb -U postgres pcgg_hris

echo [2/2] Restoring data...
pg_restore -U postgres -d pcgg_hris --no-owner --role=postgres "%BACKUP_FILE%"

if errorlevel 1 (
    echo.
    echo WARNING: Some errors may have occurred during restore.
    echo This is often normal (duplicate objects). Check if the app works.
) else (
    echo.
    echo SUCCESS: Database restored from %BACKUP_FILE%
)

echo.
echo Next step: Run START-SERVER.bat to start the application.
pause
