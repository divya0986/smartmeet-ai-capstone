@echo off
start "SmartMeet AI Engine" cmd /k "cd /d C:\capstone_project\meetai\ai-engine && python -m uvicorn main:app --reload --port 8000"
start "SmartMeet Web App" cmd /k "cd /d C:\capstone_project\meetai\web-app && npm run dev"
