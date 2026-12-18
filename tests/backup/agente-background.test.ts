import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const manager = readFileSync('scripts/agente-backup.ps1', 'utf8')
const install = readFileSync('scripts/install-agente-backup.ps1', 'utf8')
const watchdog = readFileSync('scripts/watchdog-agente-backup.ps1', 'utf8')
const startCmd = readFileSync('scripts/start-local-agent.cmd', 'utf8')
const startVbs = readFileSync('scripts/start-local-agent-hidden.vbs', 'utf8')
const watchdogVbs = readFileSync('scripts/run-watchdog-hidden.vbs', 'utf8')
const localAgent = readFileSync('local-agent.js', 'utf8')
const gitignore = readFileSync('.gitignore', 'utf8')

describe('agente de backup em segundo plano (Windows, sem admin)', () => {
  it('Start sobe o node oculto, sem segurar o prompt, com log redirecionado', () => {
    expect(manager).toContain('-WindowStyle Hidden')
    expect(manager).toContain('-RedirectStandardOutput $OutLog')
    expect(manager).toContain('-RedirectStandardError $ErrLog')
    expect(manager).toContain("-WorkingDirectory $ProjectDir")
    expect(manager).toContain('Agente ja esta rodando em segundo plano')
  })

  it('logs e estado ficam dentro da pasta do projeto, fora do git', () => {
    expect(manager).toContain("'.local-agent'")
    expect(manager).toContain("'agent.log'")
    expect(manager).toContain("'agent.err.log'")
    expect(manager).toContain("'agent.pid.json'")
    expect(manager).not.toContain('C:\\Backups\\agent.log')
    expect(gitignore).toContain('.local-agent/')
  })

  it('tem Start, Stop, Restart, Status e Logs', () => {
    for (const action of ['Start', 'Stop', 'Restart', 'Status', 'Logs', 'Watchdog', 'Install', 'Uninstall']) {
      expect(manager).toContain(`'${action}'`)
    }
    expect(manager).toContain('Get-Content @($OutLog, $ErrLog) -Tail $Tail -Wait')
  })

  it('Stop grava trava manual e o watchdog respeita a trava', () => {
    expect(manager).toContain("'parado-manualmente.flag'")
    expect(manager).toContain('if ($FromWatchdog -and (Test-Path $StopFlag))')
    expect(manager).toContain('Stop-Process -Id $id')
  })

  it('autostart e tarefa do usuario atual no logon, sem administrador', () => {
    expect(manager).toContain('New-ScheduledTaskTrigger -AtLogOn')
    expect(manager).toContain('-LogonType Interactive -RunLevel Limited')
    expect(manager).toContain('Register-ScheduledTask -TaskName $LogonTaskName')
    expect(manager).toContain('-RepetitionInterval (New-TimeSpan -Minutes 5)')
    expect(manager).toContain('Unregister-ScheduledTask')
    expect(manager).not.toContain('-RunLevel Highest')
  })

  it('rotaciona log grande antes de subir e confere se o agente ficou vivo', () => {
    expect(manager).toContain('function Rotate-Log')
    expect(manager).toContain('Start-Sleep -Seconds 4')
    expect(manager).toContain('encerrou logo apos subir')
  })

  it('atalhos antigos delegam para o gerenciador', () => {
    expect(install).toContain("agente-backup.ps1")
    expect(install).toContain("'Install', 'Start', 'Status'")
    expect(install).toContain('-File $manager $step')
    expect(watchdog).toContain('run-watchdog-hidden.vbs')
    expect(startCmd).toContain('start-local-agent-hidden.vbs')
    expect(startVbs).toContain('agente-backup.ps1"" Start')
    expect(startVbs).toContain('sh.Run cmd, 0, False')
    expect(watchdogVbs).toContain('sh.Run cmd, 0, False')
  })

  it('tarefas agendadas chamam wscript oculto, nunca powershell direto (sem piscar janela preta)', () => {
    expect(manager).toContain("Join-Path $env:SystemRoot 'System32\\wscript.exe'")
    expect(manager).toContain("'start-local-agent-hidden.vbs'")
    expect(manager).toContain("'run-watchdog-hidden.vbs'")
    expect(manager).toContain('//B //NoLogo')
    expect(manager).toContain('-Execute $wscriptExe')
    expect(manager).not.toContain('-Execute $powershellExe')
    expect(install).toContain('-WindowStyle Hidden -File $manager $step')
  })

  it('processos filhos do agente nascem ocultos (windowsHide)', () => {
    const ocorrencias = localAgent.match(/windowsHide: true/g) ?? []
    // pg_dump com progresso + executarBinario + verificacao de ZIP
    expect(ocorrencias.length).toBeGreaterThanOrEqual(3)
  })
})
