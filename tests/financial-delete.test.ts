import { describe, expect, it } from 'vitest'
import { checkFinancialDelete } from '../lib/financial-delete'

describe('checkFinancialDelete (Fase 2 item 0.2)', () => {
  it('confirma exclusão só com 1 linha excluída', () => {
    expect(checkFinancialDelete({ data: [{ id: 7 }], error: null }, 'a movimentação')).toEqual({ ok: true })
  })

  it('erro do banco mantém a linha e nomeia o motivo', () => {
    const check = checkFinancialDelete(
      { data: null, error: { message: 'permission denied' } },
      'a movimentação',
    )
    expect(check.ok).toBe(false)
    if (!check.ok) {
      expect(check.error).toContain('permission denied')
      expect(check.error).toContain('Nada foi alterado')
    }
  })

  it('0 linhas não é sucesso: registro fora do escopo mantém a linha', () => {
    const check = checkFinancialDelete({ data: [], error: null }, 'a conta')
    expect(check.ok).toBe(false)
    if (!check.ok) expect(check.error).toContain('não foi encontrado neste ambiente e organização')
  })

  it('data nula sem erro também não confirma exclusão', () => {
    expect(checkFinancialDelete({ data: null, error: null }, 'a categoria').ok).toBe(false)
  })
})
