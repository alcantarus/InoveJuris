import { describe, expect, it } from 'vitest'
import { MENU_PERMISSION } from '@/lib/permissions'
import {
  BTN_CHIP,
  BTN_DANGER,
  BTN_ICON,
  BTN_ICON_DANGER,
  BTN_OUTLINE,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_TILE,
} from '@/lib/button-styles'

describe('mapa de permissões do menu', () => {
  it('mapeia cada rota principal para uma chave CRUD', () => {
    expect(MENU_PERMISSION['/clientes']).toBe('clients.read')
    expect(MENU_PERMISSION['/processos']).toBe('processes.read')
    expect(MENU_PERMISSION['/organizacao']).toBe('users.read')
    expect(MENU_PERMISSION['/configuracoes']).toBe('settings.read')
    expect(MENU_PERMISSION['/']).toBe('dashboard.read')
  })

  it('não mantém a rota legada /usuarios', () => {
    expect(MENU_PERMISSION['/usuarios']).toBeUndefined()
  })
})

describe('família de botões', () => {
  it('só variantes de rodapé usam flex-1', () => {
    for (const variant of [BTN_ICON, BTN_ICON_DANGER, BTN_OUTLINE, BTN_CHIP, BTN_TILE]) {
      expect(variant).not.toMatch(/\bflex-1\b/)
    }
    expect(BTN_PRIMARY_FOOTER).toMatch(/\bflex-1\b/)
    expect(BTN_SECONDARY).toMatch(/\bflex-1\b/)
    expect(BTN_DANGER).toMatch(/\bflex-1\b/)
  })

  it('mantém a base da família (gradiente, raio e tipografia)', () => {
    expect(BTN_PRIMARY_FOOTER).toContain('from-blue-600')
    expect(BTN_PRIMARY_FOOTER).toContain('rounded-xl')
    expect(BTN_SECONDARY).toContain('bg-slate-100')
    expect(BTN_TILE).toContain('rounded-lg')
  })
})
