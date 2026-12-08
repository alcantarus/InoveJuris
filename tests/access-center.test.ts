import { describe, expect, it } from 'vitest'
import {
  csvEscape,
  envLabel,
  eventMeta,
  eventsToCsv,
  formatDateTimeBR,
  fromLegacySecurityData,
  initials,
  relativeTimeBR,
  severityClass,
  toCsv,
} from '@/lib/access-center'

describe('access-center helpers', () => {
  it('escapa CSV com aspas e quebras de linha', () => {
    expect(csvEscape('a"b')).toBe('"a""b"')
    expect(csvEscape('linha1\nlinha2')).toBe('"linha1 linha2"')
    expect(csvEscape(null)).toBe('""')
  })

  it('monta CSV com cabeçalho', () => {
    expect(toCsv(['A', 'B'], [[1, 'x'], [2, 'y']])).toBe('"A","B"\n"1","x"\n"2","y"')
  })

  it('traduz ambiente', () => {
    expect(envLabel('production')).toBe('Produção')
    expect(envLabel('test')).toBe('Homologação')
    expect(envLabel(null)).toBe('Todos os ambientes')
  })

  it('conhece os eventos e tem fallback para tipos novos', () => {
    expect(eventMeta('login').label).toBe('Login')
    expect(eventMeta('retention_purged').label).toBe('Expurgo de logs')
    expect(eventMeta('evento_novo').label).toBe('evento novo')
    expect(eventMeta('evento_novo').tone).toBe('slate')
  })

  it('classifica gravidade', () => {
    expect(severityClass('critical')).toContain('rose')
    expect(severityClass('warning')).toContain('amber')
    expect(severityClass('info')).toContain('slate')
  })

  it('formata data e tempo relativo', () => {
    expect(formatDateTimeBR(null)).toBe('—')
    expect(formatDateTimeBR('2026-12-08T15:18:49Z')).toMatch(/08\/12\/2026/)
    const now = Date.parse('2026-12-08T16:00:00Z')
    expect(relativeTimeBR('2026-12-08T15:35:00Z', now)).toBe('há 25 min')
    expect(relativeTimeBR('2026-12-08T14:00:00Z', now)).toBe('há 2 h')
    expect(relativeTimeBR('2026-12-07T12:00:00Z', now)).toBe('ontem')
  })

  it('gera iniciais', () => {
    expect(initials('Maria da Silva')).toBe('MS')
    expect(initials('Administrador')).toBe('AD')
    expect(initials('')).toBe('?')
  })

  it('converte o payload legado no formato v2', () => {
    const legacy = {
      sessions: [
        {
          id: '11111111-1111-1111-1111-111111111111',
          user_id: 23,
          user: { name: 'Demonstração', email: 'demo@inove.local' },
          environment: 'test',
          ip_address: '200.187.152.189',
          user_agent: 'Chrome no Windows',
          login_at: '2026-12-08T15:18:49Z',
          last_seen_at: new Date().toISOString(),
          logout_at: null,
        },
      ],
      failed: [
        {
          id: '22222222-2222-2222-2222-222222222222',
          email: 'x@y.com',
          ip_address: '1.2.3.4',
          user_agent: 'Firefox',
          reason: 'Senha inválida',
          attempted_at: '2026-12-08T14:00:00Z',
        },
      ],
      devices: [],
    }

    const converted = fromLegacySecurityData(legacy, 'test')
    expect(converted.sessions).toHaveLength(1)
    expect(converted.sessions[0].user_name).toBe('Demonstração')
    expect(converted.attempts).toHaveLength(1)
    expect(converted.events).toHaveLength(2)
    expect(converted.totals.failed).toBe(1)
    expect(converted.scope.all_environments).toBe(false)
  })

  it('exporta eventos com cabeçalho em português', () => {
    const csv = eventsToCsv([
      {
        id: 1,
        occurred_at: '2026-12-08T15:18:49Z',
        event_type: 'login',
        outcome: 'success',
        severity: 'info',
        user_id: 23,
        user_name: 'Demonstração',
        user_email: 'demo@inove.local',
        organization_id: null,
        organization_name: 'Demo',
        environment: 'test',
        session_id: 'abc',
        ip_address: '1.2.3.4',
        user_agent: 'Chrome',
        location: null,
        reason: null,
        metadata: {},
      },
    ])
    expect(csv.split('\n')[0]).toContain('"Data/Hora"')
    expect(csv).toContain('"Demonstração"')
    expect(csv).toContain('"Homologação"')
  })
})
