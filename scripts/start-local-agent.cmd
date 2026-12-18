@echo off
rem Sobe o agente local de backup do InoveJuris em segundo plano (sem janela
rem segurando o prompt) e volta na hora. Status/parar/logs: agente-backup.ps1
wscript.exe //B //NoLogo "%~dp0start-local-agent-hidden.vbs"
