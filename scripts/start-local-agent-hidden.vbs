' Sobe o agente local de backup do InoveJuris em segundo plano, sem janela.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & scriptDir & "\agente-backup.ps1"" Start"
sh.Run cmd, 0, False
