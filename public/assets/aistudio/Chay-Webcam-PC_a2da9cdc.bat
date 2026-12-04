@echo off
rem FocusChangeAI - mo app theo doi webcam tren may tinh (khong can dien thoai)
cd /d "%~dp0"
netstat -ano | findstr /c:":8731 " >nul 2>&1
if errorlevel 1 (
  start "FocusChangeAI server" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
  timeout /t 3 /nobreak >nul
)
start "" "http://localhost:8731/"
