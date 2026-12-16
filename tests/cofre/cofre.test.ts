import { describe, expect, it } from 'vitest'
import {
  avisosMudancaNivel, chaveDoCampo, chaveProibidaEmDocumento, codigoDaArea,
  mascarar, metadadosSegredo, modoAcessoEfetivo, podeVirarVariavel, secoesVisiveis,
  slugCofreMexer, slugCofreVer, variavelDoCampo,
} from '@/lib/cofre/logic'
import { aadDoSegredo, cifrarSegredo, cofreDisponivel, decifrarSegredo } from '@/lib/cofre/crypto'
import {
  aplicarCadeadoCofre, alvoDoPreset, estadoCadeadoCofre, excecoesExplicitas,
  PRESETS, traduzirSlug,
} from '@/lib/organizacao/acessos-logic'
import { normalizeBindingInputs, sanitizeManualValues, applyBindings } from '@/lib/documents/bindings'

const CHAVE_TESTE = Buffer.alloc(32, 7).toString('base64')
const env = { NODE_ENV: 'test', COFRE_CHAVE_MESTRA: CHAVE_TESTE } as NodeJS.ProcessEnv

describe('seções por área: sem permissão, a seção não existe', () => {
  const areas = [
    { id: 1, nome: 'Previdenciário', codigo: 'previdenciario' },
    { id: 2, nome: 'Criminal', codigo: 'criminal' },
    { id: 3, nome: 'Tributário', codigo: 'tributario' },
  ]
  it('selected: só áreas concedidas aparecem', () => {
    expect(secoesVisiveis(areas, 'selected', [2]).map((a) => a.codigo)).toEqual(['criminal'])
    expect(secoesVisiveis(areas, 'selected', [])).toEqual([])
  })
  it('all_enabled: todas as habilitadas', () => {
    expect(secoesVisiveis(areas, 'all_enabled', [])).toHaveLength(3)
  })
  it('administrador/superadmin vê todas as habilitadas sem backfill de grants', () => {
    expect(modoAcessoEfetivo({ isAdmin: true, accessMode: 'selected' })).toBe('all_enabled')
    expect(modoAcessoEfetivo({ isSuperadmin: true })).toBe('all_enabled')
    expect(modoAcessoEfetivo({ accessMode: 'selected' })).toBe('selected')
    expect(modoAcessoEfetivo({})).toBe('selected')
    expect(secoesVisiveis(areas, modoAcessoEfetivo({ isAdmin: true }), [])).toHaveLength(3)
  })
  it('código da área vem do catálogo ou do nome sem acento', () => {
    expect(codigoDaArea('Previdenciário', 'previdenciario')).toBe('previdenciario')
    expect(codigoDaArea('Família e Sucessões')).toBe('familia_e_sucessoes')
    expect(slugCofreVer('criminal')).toBe('vault.criminal.read')
    expect(slugCofreMexer('criminal')).toBe('vault.criminal.update')
  })
})

describe('campo personalizado por área/nível', () => {
  it('"Número do BO" em Criminal nasce como area.criminal.numero_do_bo', () => {
    expect(chaveDoCampo('Número do BO')).toBe('numero_do_bo')
    expect(variavelDoCampo('criminal', chaveDoCampo('Número do BO')))
      .toBe('area.criminal.numero_do_bo')
  })
  it('só Normal pode virar variável de documento', () => {
    expect(podeVirarVariavel('normal')).toBe(true)
    expect(podeVirarVariavel('sensivel')).toBe(false)
    expect(podeVirarVariavel('cofre')).toBe(false)
  })
  it('rebaixar campo variável ou com segredo avisa', () => {
    const avisos = avisosMudancaNivel(
      { nivel: 'normal', isDocumentVariable: true }, 'cofre')
    expect(avisos.join(' ')).toMatch(/variável de documento/)
    const avisos2 = avisosMudancaNivel(
      { nivel: 'cofre', isDocumentVariable: false, temValorGuardado: true }, 'normal')
    expect(avisos2.join(' ')).toMatch(/diminuindo a proteção/)
    expect(avisos2.join(' ')).toMatch(/continuam cifrados/)
    expect(avisosMudancaNivel({ nivel: 'normal', isDocumentVariable: false }, 'normal'))
      .toEqual([])
  })
})

describe('cofre bloqueado como variável e fora de documento/listagem', () => {
  it('binding para senha/cofre é recusado; variável de área normal é aceita', () => {
    expect(normalizeBindingInputs([
      { tag: 'senha', sourceKey: 'clients.inssPassword', kind: 'catalog' },
    ])).toBeNull()
    expect(normalizeBindingInputs([
      { tag: 'x', sourceKey: 'vault.criminal.read', kind: 'catalog' },
    ])).toBeNull()
    const ok = normalizeBindingInputs([
      { tag: 'bo', sourceKey: 'area.criminal.numero_do_bo', kind: 'catalog' },
    ])
    expect(ok?.[0].sourceKey).toBe('area.criminal.numero_do_bo')
  })
  it('valor manual disfarçado de senha não entra no documento', () => {
    const limpo = sanitizeManualValues({
      'clients.inssPassword': 'segredo', 'area.criminal.numero_do_bo': '123',
    })
    expect(limpo).toEqual({ 'area.criminal.numero_do_bo': '123' })
    const data = applyBindings({}, [], { 'clients.inssPassword': 'segredo' })
    expect(data).toEqual({})
    expect(chaveProibidaEmDocumento('clients.inssPassword')).toBe(true)
  })
  it('metadados de listagem nunca carregam o segredo', () => {
    const meta = metadadosSegredo({ temValor: true, consentAt: '2026-12-16' })
    expect(JSON.stringify(meta)).not.toMatch(/segredo/)
    expect(meta.mascara).toBe(mascarar('qualquer-coisa'))
    expect(mascarar('a')).toBe(mascarar('senha-bem-mais-longa'))
  })
})

describe('criptografia do cofre', () => {
  const aad = aadDoSegredo({
    organizationId: 'org-1', environment: 'test', clientId: 42, fieldKey: 'inss_password',
  })
  it('cifra e decifra; ciphertext não contém o segredo', () => {
    const cifrado = cifrarSegredo('minha-senha-inss', aad, env)
    expect(cifrado.ciphertext).not.toContain('minha-senha')
    expect(decifrarSegredo(cifrado, aad, env)).toBe('minha-senha-inss')
  })
  it('AAD amarra escopo: outro cliente/organização não decifra', () => {
    const cifrado = cifrarSegredo('x', aad, env)
    const outro = aadDoSegredo({
      organizationId: 'org-1', environment: 'test', clientId: 43, fieldKey: 'inss_password',
    })
    expect(() => decifrarSegredo(cifrado, outro, env)).toThrow()
  })
  it('sem chave, cofre indisponível (nunca texto puro)', () => {
    expect(cofreDisponivel({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(false)
    expect(() => cifrarSegredo('x', aad, { NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toThrow(/COFRE_CHAVE_MESTRA/)
    expect(cofreDisponivel(env)).toBe(true)
  })
})

describe('cadeados do cofre em Usuários & Organizações', () => {
  it('perfil pronto nunca concede cofre (nem Sócio)', () => {
    for (const preset of PRESETS) {
      const alvo = alvoDoPreset(preset)
      expect(alvo.some((s) => s.startsWith('vault.'))).toBe(false)
    }
  })
  it('quem vê Parceiros não ganha cofre automaticamente', () => {
    const alvo = ['clients.read', 'clients.update']
    expect(estadoCadeadoCofre(alvo, 'previdenciario')).toBe('off')
  })
  it('ligar/desligar cadeado mexe só naquela área', () => {
    let alvo = aplicarCadeadoCofre(['clients.read'], 'previdenciario', 'mexer')
    expect(alvo).toContain('vault.previdenciario.read')
    expect(alvo).toContain('vault.previdenciario.update')
    expect(estadoCadeadoCofre(alvo, 'criminal')).toBe('off')
    alvo = aplicarCadeadoCofre(alvo, 'previdenciario', 'revelar')
    expect(alvo).not.toContain('vault.previdenciario.update')
    alvo = aplicarCadeadoCofre(alvo, 'previdenciario', 'off')
    expect(alvo).toEqual(['clients.read'])
  })
  it('exceções explícitas incluem vault existente e negam o resto', () => {
    const { allow, deny } = excecoesExplicitas(
      ['clients.read', 'vault.criminal.read'],
      ['vault.criminal.read', 'vault.criminal.update']
    )
    expect(allow).toContain('vault.criminal.read')
    expect(deny).toContain('vault.criminal.update')
    // Antes do SQL (slug inexistente), vault fica fora: aplicar não quebra.
    const pre = excecoesExplicitas(['clients.read'], [])
    expect([...pre.allow, ...pre.deny].some((s) => s.startsWith('vault.'))).toBe(false)
  })
  it('slug do cofre traduz para linguagem de gente', () => {
    expect(traduzirSlug('vault.previdenciario.read')).toMatch(/Revelar segredo/)
  })
})

describe('revelar exige confirmação explícita', () => {
  it('sem confirm:true, servidor recusa antes de tocar no banco', async () => {
    const { revelarValor } = await import('@/lib/cofre/server')
    const ctx = {
      sessionId: 's', environment: 'test' as const, userId: 1,
      user: {}, organizationId: 'org-1',
    }
    await expect(revelarValor(ctx as any, 42, {
      areaCode: 'previdenciario', systemKey: 'inss_password', confirm: false,
    }, {} as any)).rejects.toThrow(/confirmação explícita/)
  })
})
