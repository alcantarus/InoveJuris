' Executa o watchdog do agente InoveJuris sem janela visivel.
Set sh = CreateObject("WScript.Shell")
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""C:\InoveTecnologia\InoveJuris\scripts\watchdog-agente-backup.ps1"" -RestartIfStale -StaleMinutes 10"
sh.Run cmd, 0, False
