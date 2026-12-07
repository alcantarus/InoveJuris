import { describe, expect, it } from 'vitest'
import {
  SESSION_TIMEOUT_MAX_SECONDS,
  SESSION_TIMEOUT_MIN_SECONDS,
  clampTimeoutSeconds,
  formatSessionDuration,
  normalizeSessionTimeout,
  toStoredSessionTimeout,
} from '@/lib/session-timeout'

describe('session-timeout', () => {
  it('limita entre 30 segundos e 60 minutos', () => {
    expect(SESSION_TIMEOUT_MIN_SECONDS).toBe(30)
    expect(SESSION_TIMEOUT_MAX_SECONDS).toBe(3600)
    expect(clampTimeoutSeconds(10)).toBe(30)
    expect(clampTimeoutSeconds(60 * 60)).toBe(3600)
    expect(clampTimeoutSeconds(90 * 60)).toBe(3600)
  })

  it('normaliza minutos legados para segundos', () => {
    expect(normalizeSessionTimeout({ enabled: true, minutes: 60 }).seconds).toBe(3600)
    expect(normalizeSessionTimeout({ enabled: true, minutes: 15 }).seconds).toBe(900)
  })

  it('mantém o aviso menor que o tempo limite', () => {
    const config = normalizeSessionTimeout({ enabled: true, seconds: 1800, warning_seconds: 2000 })
    expect(config.warningSeconds).toBeLessThan(config.seconds)
  })

  it('grava os dois formatos (segundos e minutos)', () => {
    const stored = toStoredSessionTimeout({ enabled: true, seconds: 3600, warningSeconds: 900 })
    expect(stored.seconds).toBe(3600)
    expect(stored.minutes).toBe(60)
    expect(stored.warning_minutes).toBe(15)
  })

  it('formata a duração para exibição', () => {
    expect(formatSessionDuration(45)).toBe('45 s')
    expect(formatSessionDuration(600)).toBe('10 min')
    expect(formatSessionDuration(3700)).toBe('61 min 40 s')
  })
})
