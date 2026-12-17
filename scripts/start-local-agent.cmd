@echo off
rem Sobe o agente local de backup do InoveJuris em segundo plano (sem janela
rem segurando o prompt) e volta na hora. Status/parar/logs: agente-backup.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0agente-backup.ps1" Start
