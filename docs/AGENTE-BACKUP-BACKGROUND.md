# Agente de backup em segundo plano (Windows)

O agente local (`local-agent.js`) roda **oculto, sem janela de PowerShell
segurando o prompt**, gerenciado por `scripts\agente-backup.ps1`.
Não precisa de administrador: as tarefas são do usuário atual.

## Instalar (uma vez)

```powershell
cd C:\InoveTecnologia\InoveJuris; powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-agente-backup.ps1
```

Isso cria duas tarefas agendadas do usuário atual e já sobe o agente:

- `InoveJuris-AgenteBackup` — sobe o agente oculto a cada logon no Windows.
- `InoveJuris-AgenteBackup-Watchdog` — a cada 5 minutos, ressuscita o agente
  se ele tiver caído (respeita parada manual, ver abaixo).

## Comandos do dia a dia

```powershell
cd C:\InoveTecnologia\InoveJuris
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Status
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Start
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Stop
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Restart
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Logs -Tail 80
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Logs -Follow
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Uninstall
```

- `Start` — sobe oculto e volta ao prompt na hora. Se já estiver rodando,
  só informa o PID (nunca sobe uma segunda instância).
- `Stop` — para o agente e grava a trava de parada manual
  (`.local-agent\parado-manualmente.flag`): o watchdog **não** ressuscita
  até o próximo `Start`/`Restart`.
- `Restart` — para e sobe de novo (use depois de atualizar o código).
- `Status` — rodando/parado, PID, desde quando, memória, tarefas e log.
- `Logs` — últimas linhas; `-Follow` acompanha ao vivo (Ctrl+C sai).
- `Uninstall` — remove as tarefas de autostart (o agente rodando continua
  até o `Stop`).

## Logs e estado

Tudo dentro da pasta do projeto, fora do git (`.gitignore`):

- `.local-agent\logs\agent.log` — saída do agente.
- `.local-agent\logs\agent.err.log` — erros do agente.
- `.local-agent\logs\manager.log` — ações do gerenciador/watchdog.
- `.local-agent\agent.pid.json` — PID e dados da última subida.

Log maior que 10 MB é rotacionado na subida (`agent.1.log` … `agent.3.log`).

## Observações

- O agente continua lendo o `.env.local` da pasta do projeto; o gerenciador
  não lê nem grava segredo nenhum.
- Parar o agente no meio de um backup interrompe aquele backup; prefira
  `Restart` fora do horário de backup.
- Os atalhos antigos (`start-local-agent.cmd`, VBS oculto,
  `watchdog-agente-backup.ps1`, `install-agente-backup.ps1`) delegam para o
  gerenciador.
