' Inicia o agente local de backup do InoveJuris sem janela visivel.
' Usado pela tarefa de logon do Windows.
Set sh = CreateObject("WScript.Shell")
sh.Run """C:\InoveTecnologia\InoveJuris\scripts\start-local-agent.cmd""", 0, False
