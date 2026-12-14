import { describe, expect, it } from 'vitest'
import {
  CATALOGO_CODIGO_RE,
  isAuthorizedSuperadmin,
  mapearErroRpc,
  normalizarCodigo,
  validarIdsAreas,
} from '@/lib/multiarea'

describe('isAuthorizedSuperadmin', () => {
  it('aceita somente superadmin com id estavel 1 ou 2', () => {
    expect(isAuthorizedSuperadmin({ id: 1, is_superadmin: true })).toBe(true)
    expect(isAuthorizedSuperadmin({ id: 2, is_superadmin: true })).toBe(true)
  })

  it('nega superadmin fora da lista mesmo com is_superadmin=true', () => {
    expect(isAuthorizedSuperadmin({ id: 3, is_superadmin: true })).toBe(false)
    expect(isAuthorizedSuperadmin({ id: 99, is_superadmin: true })).toBe(false)
  })

  it('nega nao-superadmin e entradas vazias', () => {
    expect(isAuthorizedSuperadmin({ id: 1, is_superadmin: false })).toBe(false)
    expect(isAuthorizedSuperadmin({ id: 2 })).toBe(false)
    expect(isAuthorizedSuperadmin(null)).toBe(false)
    expect(isAuthorizedSuperadmin(undefined)).toBe(false)
  })

  it('nao compara nome ou e-mail', () => {
    expect(isAuthorizedSuperadmin({ id: 2, is_superadmin: true, name: 'qualquer', email: 'x@y' } as any)).toBe(true)
  })
})

describe('normalizacao e validacao', () => {
  it('normaliza codigo para minusculas e sem espacos', () => {
    expect(normalizarCodigo('  Direito_Trabalho ')).toBe('direito_trabalho')
    expect(normalizarCodigo(null)).toBe('')
  })

  it('formato de codigo do catalogo', () => {
    expect(CATALOGO_CODIGO_RE.test('trabalho')).toBe(true)
    expect(CATALOGO_CODIGO_RE.test('ab')).toBe(false)
    expect(CATALOGO_CODIGO_RE.test('Maiusculo')).toBe(false)
    expect(CATALOGO_CODIGO_RE.test('com espaço')).toBe(false)
    expect(CATALOGO_CODIGO_RE.test('1comeca_com_numero')).toBe(false)
  })

  it('valida ids de areas: deduplica, rejeita invalidos e excesso', () => {
    expect(validarIdsAreas([3, 3, 4])).toEqual([3, 4])
    expect(validarIdsAreas([])).toEqual([])
    expect(validarIdsAreas([0])).toBeNull()
    expect(validarIdsAreas([-1])).toBeNull()
    expect(validarIdsAreas(['x'])).toBeNull()
    expect(validarIdsAreas(null)).toBeNull()
    expect(validarIdsAreas(Array.from({ length: 101 }, (_, i) => i + 1))).toBeNull()
  })
})

describe('mapearErroRpc', () => {
  it('traduz os codigos esperados', () => {
    expect(mapearErroRpc({ code: '28000' })).toEqual({ status: 401, message: 'Sessão inválida.' })
    expect(mapearErroRpc({ code: '42501' }).status).toBe(403)
    expect(mapearErroRpc({ code: '22023', message: 'Nome inválido.' })).toEqual({ status: 400, message: 'Nome inválido.' })
    expect(mapearErroRpc({ code: 'P0002' }).status).toBe(404)
    expect(mapearErroRpc({ code: '23505' }).status).toBe(409)
    expect(mapearErroRpc({ code: 'XX000' }).status).toBe(500)
    expect(mapearErroRpc(null).status).toBe(500)
  })

  it('nao repassa mensagem de constraint', () => {
    const r = mapearErroRpc({ code: '23505', message: 'duplicate key value violates unique constraint "lac_code_uq"' })
    expect(r.message).not.toContain('lac_code_uq')
  })
})
