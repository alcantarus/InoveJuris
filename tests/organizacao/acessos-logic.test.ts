import { describe, expect, it } from 'vitest'
import {
  AREAS,
  CATALOGO_SLUGS,
  MINOR_SLUG,
  PRESETS,
  aplicarAVarios,
  aplicarCadeado,
  aplicarNivel,
  alvoDoPreset,
  cadeadosDe,
  diffAcesso,
  efetivoDe,
  emailDuplicado,
  excecoesExplicitas,
  nivelDaArea,
  perfilBancoDoPreset,
  previaMenu,
  resumoFrase,
  slugsDoNivel,
  validadeConviteValida,
} from '@/lib/organizacao/acessos-logic'

const area = (id: string) => AREAS.find((a) => a.id === id)!

describe('mapeamento nível ↔ slugs existentes', () => {
  it('Não vê / Só vê / Pode mexer de Parceiros usam clients.* e indicators.read', () => {
    expect(slugsDoNivel(area('parceiros'), 'none')).toEqual([])
    expect(slugsDoNivel(area('parceiros'), 'read')).toEqual(['clients.read', 'indicators.read'])
    expect(slugsDoNivel(area('parceiros'), 'operate')).toEqual([
      'clients.create',
      'clients.read',
      'clients.update',
      'indicators.read',
    ])
  })

  it('Pode mexer nunca inclui excluir; Documentos inclui gerar', () => {
    for (const a of AREAS) {
      expect(slugsDoNivel(a, 'operate').some((s) => s.endsWith('.delete'))).toBe(false)
    }
    expect(slugsDoNivel(area('documentos'), 'operate')).toContain('doc_generation.create')
    expect(slugsDoNivel(area('documentos'), 'read')).not.toContain('doc_generation.create')
  })

  it('ida e volta: nível aplicado é o nível derivado, em todas as áreas', () => {
    for (const a of AREAS) {
      for (const nivel of ['none', 'read', 'operate'] as const) {
        const alvo = aplicarNivel([], a, nivel, false)
        expect(nivelDaArea(alvo, a).nivel, `${a.id}/${nivel}`).toBe(nivel)
      }
    }
  })

  it('presets derivam os níveis prometidos e nunca concedem menor', () => {
    for (const preset of PRESETS) {
      const alvo = alvoDoPreset(preset)
      expect(alvo).not.toContain(MINOR_SLUG)
      for (const a of AREAS) {
        expect(nivelDaArea(alvo, a).nivel, `${preset.id}/${a.id}`).toBe(preset.niveis[a.id])
      }
    }
  })

  it('Sócio tem excluir e comissões; Advogado/Assistente não escrevem comissão', () => {
    const socio = alvoDoPreset(PRESETS.find((p) => p.id === 'socio')!)
    expect(cadeadosDe(socio)).toEqual({ valores: true, comissoes: true, menor: false, excluirAlguma: true })
    for (const id of ['advogado', 'assistente', 'leitura']) {
      const alvo = alvoDoPreset(PRESETS.find((p) => p.id === id)!)
      expect(cadeadosDe(alvo).comissoes).toBe(false)
      expect(alvo.some((s) => s.endsWith('.delete'))).toBe(false)
    }
    expect(cadeadosDe(alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)).valores).toBe(false)
    expect(cadeadosDe(alvoDoPreset(PRESETS.find((p) => p.id === 'financeiro')!)).comissoes).toBe(true)
  })
})

describe('equivalência do acesso efetivo (ninguém perde/ganha em silêncio)', () => {
  it('ajustar uma área preserva todo o resto slug a slug', () => {
    const atual = [
      'dashboard.read', 'clients.read', 'clients.update', 'lawyers.read',
      'processes.read', 'receivables.read', 'slug.desconhecido',
    ]
    const alvo = aplicarNivel(atual, area('processos'), 'operate', false)
    const diff = diffAcesso(atual, alvo)
    expect(diff.perde).toEqual([])
    expect(diff.ganha).toEqual(['processes.create', 'processes.update', 'publicacoes.create', 'publicacoes.read', 'publicacoes.update'])
    expect(alvo).toContain('slug.desconhecido')
    expect(alvo).toContain('receivables.read')
  })

  it('rebaixar uma área só perde slugs daquela área', () => {
    const atual = alvoDoPreset(PRESETS.find((p) => p.id === 'advogado')!)
    const alvo = aplicarNivel(atual, area('financeiro'), 'none', false)
    const diff = diffAcesso(atual, alvo)
    expect(diff.ganha).toEqual([])
    expect(diff.perde).toEqual(['cashflow.read', 'receivables.read'])
  })

  it('perfil + exceções permitir/negar = efetivo; exceções explícitas reproduzem o alvo', () => {
    const perfil = ['clients.read', 'clients.create', 'processes.read']
    const efetivo = efetivoDe(perfil, [
      { key: 'clients.create', allow: false },
      { key: 'documents.read', allow: true },
    ])
    expect(efetivo).toEqual(['clients.read', 'documents.read', 'processes.read'])
    const { allow, deny } = excecoesExplicitas(efetivo)
    // Aplicar allow/deny sobre QUALQUER perfil base reproduz o mesmo efetivo
    // nos slugs gerenciados.
    const reproduzido = efetivoDe(
      CATALOGO_SLUGS,
      [...allow.map((key) => ({ key, allow: true })), ...deny.map((key) => ({ key, allow: false }))]
    )
    expect(reproduzido).toEqual(efetivo)
    expect(allow).not.toContain(MINOR_SLUG)
  })

  it('estado não representável é personalizado, sem achatar', () => {
    // Edita clientes sem ver, e exclui sem criar: não cabe em nível nenhum.
    const estranho = ['clients.update', 'clients.delete', 'indicators.read']
    expect(nivelDaArea(estranho, area('parceiros')).nivel).toBe('personalizado')
    // Só excluir documentos também é personalizado.
    expect(nivelDaArea(['documents.delete'], area('documentos')).nivel).toBe('personalizado')
    // Pode mexer + excluir é representável com o cadeado ligado.
    const comExcluir = aplicarNivel([], area('contratos'), 'operate', true)
    const info = nivelDaArea(comExcluir, area('contratos'))
    expect(info.nivel).toBe('operate')
    expect(info.excluir).toBe(true)
  })

  it('cadeado de comissões sobrevive a ajuste de nível em Parceiros', () => {
    const atual = ['clients.read', 'indicators.read', 'indicators.create', 'indicators.update']
    const alvo = aplicarNivel(atual, area('parceiros'), 'operate', false)
    expect(alvo).toContain('indicators.create')
    expect(cadeadosDe(alvo).comissoes).toBe(true)
    const semArea = aplicarNivel(atual, area('parceiros'), 'none', false)
    expect(semArea).toEqual([])
  })
})

describe('cadeados sensíveis', () => {
  it('valores liga/desliga o Financeiro inteiro; menor nunca entra', () => {
    const base = alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)
    const comValores = aplicarCadeado(base, 'valores', true)
    expect(nivelDaArea(comValores, area('financeiro')).nivel).toBe('operate')
    const semValores = aplicarCadeado(comValores, 'valores', false)
    expect(nivelDaArea(semValores, area('financeiro')).nivel).toBe('none')
    expect(semValores).not.toContain(MINOR_SLUG)
    expect(cadeadosDe([MINOR_SLUG]).menor).toBe(false)
  })

  it('excluir só liga onde já pode mexer', () => {
    const base = alvoDoPreset(PRESETS.find((p) => p.id === 'leitura')!)
    const alvo = aplicarCadeado(base, 'excluir', true)
    expect(alvo.some((s) => s.endsWith('.delete'))).toBe(false)
  })
})

describe('resumo, menu e perfil do banco', () => {
  it('frase e prévia do menu acompanham o alvo', () => {
    const alvo = alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)
    expect(resumoFrase(alvo)).toContain('pode mexer em Parceiros')
    expect(previaMenu(alvo)).toContain('Parceiros')
    expect(previaMenu(alvo)).not.toContain('Fluxo de Caixa')
    expect(previaMenu(alvo)).not.toContain('Usuários & Organizações')
  })

  it('perfil pronto casa com perfil do banco no ambiente certo', () => {
    const perfis = [
      { name: 'Advogado', environment: 'test' },
      { name: 'Advogado', environment: 'production' },
      { name: 'Administrador', environment: 'production' },
    ]
    const advogado = PRESETS.find((p) => p.id === 'advogado')!
    expect(perfilBancoDoPreset(advogado, perfis, 'production')).toBe(perfis[1])
    expect(perfilBancoDoPreset(advogado, perfis, 'test')).toBe(perfis[0])
    const financeiro = PRESETS.find((p) => p.id === 'financeiro')!
    expect(perfilBancoDoPreset(financeiro, perfis, 'production')).toBeNull()
  })
})

describe('convite e e-mail duplicado', () => {
  it('validade do convite só aceita as opções da tela', () => {
    expect(validadeConviteValida(7)).toBe(true)
    expect(validadeConviteValida(30)).toBe(true)
    expect(validadeConviteValida(3)).toBe(false)
    expect(validadeConviteValida('x')).toBe(false)
  })

  it('e-mail duplicado ignora caixa e a própria pessoa', () => {
    const pessoas = [{ id: 1, email: 'Ana@Escritorio.com' }, { id: 2, email: 'bia@escritorio.com' }]
    expect(emailDuplicado('ana@escritorio.com', pessoas)?.id).toBe(1)
    expect(emailDuplicado('ana@escritorio.com', pessoas, 1)).toBeNull()
    expect(emailDuplicado('nova@escritorio.com', pessoas)).toBeNull()
  })
})

describe('aplicar a vários: tudo-ou-nada por pessoa + relatório', () => {
  it('falha numa pessoa não para as outras e o relatório diz quem restaurou', async () => {
    const alvo = alvoDoPreset(PRESETS.find((p) => p.id === 'leitura')!)
    const pessoas = [
      { userId: 1, atual: [] as string[] },
      { userId: 2, atual: ['clients.read'] },
      { userId: 3, atual: [] as string[] },
    ]
    const resultados = await aplicarAVarios(pessoas, alvo, async (pessoa) => {
      if (pessoa.userId === 2) {
        const erro = new Error('Não foi possível gravar.') as Error & { restaurado?: boolean }
        erro.restaurado = true
        throw erro
      }
    })
    expect(resultados.map((r) => r.ok)).toEqual([true, false, true])
    expect(resultados[1].restaurado).toBe(true)
    expect(resultados[1].erro).toContain('gravar')
    expect(resultados[0].ganha).toBe(alvo.length)
  })
})
