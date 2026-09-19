@echo off
title PCGG HRIS - Export Database
echo ========================================
echo   PCGG HRIS - Database Export
echo ========================================
echo.

for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd"') do set TODAY=%%I
set BACKUP_FILE=%~dp0pcgg_hris_backup_%TODAY%.dump
echo Exporting to: %BACKUP_FILE%
echo.
echo Enter your PostgreSQL password when prompted.
echo.

pg_dump -U postgres -d pcgg_hris -F c -f "%BACKUP_FILE%"

if errorlevel 1 (
    echo.
    echo ERROR: Export failed. Make sure PostgreSQL is running and pg_dump is in PATH.
    echo Typical path: C:\Program Files\PostgreSQL\16\bin\
) else (
    echo.
    echo SUCCESS: Database exported to:
    echo %BACKUP_FILE%
    echo.
    echo Copy this file to the Windows Server and run IMPORT-DATABASE.bat
)

pause
