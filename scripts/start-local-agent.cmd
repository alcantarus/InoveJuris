@echo off
rem Mantem o agente local de backup do InoveJuris rodando.
rem Usado pelo atalho manual e pela tarefa de logon do Windows.
cd /d "C:\InoveTecnologia\InoveJuris"
"C:\Program Files\nodejs\node.exe" local-agent.js >> "C:\Backups\agent.log" 2>&1
