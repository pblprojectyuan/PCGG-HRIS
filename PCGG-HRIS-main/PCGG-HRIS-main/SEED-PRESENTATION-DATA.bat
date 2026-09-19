@echo off
echo ========================================
echo PCGG HRIS - Seed Presentation Data
echo ========================================
echo.
echo This will populate the database with sample data for presentation.
echo.
pause

cd server
node seed-presentation-data.js

echo.
echo ========================================
echo Done!
echo ========================================
pause
