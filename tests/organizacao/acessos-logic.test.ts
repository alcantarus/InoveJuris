import { describe, expect, it } from 'vitest'
import {
  AREAS,
  CATALOGO_SLUGS,
  MINOR_SLUG,
  PRESETS,
  alvoParaLote,
  alvoSemCofre,
  aplicarAVarios,
  aplicarCadeado,
  aplicarNivel,
  aplicarValores,
  alvoDoPreset,
  cadeadosDe,
  compararPresets,
  acessoConfere,
  diffAcesso,
  divergenciaAcesso,
  fraseDivergenciaAcesso,
  distribuicaoPreset,
  efetivoDe,
  efetivoDoMembro,
  emailDuplicado,
  estadoInicialAcessos,
  excecoesExplicitas,
  filtrarHistorico,
  fraseConsequencia,
  fraseMudancas,
  ganhosSensiveis,
  menorLigadoHoje,
  nivelDaArea,
  perfilBancoDoPreset,
  perfilFoiAjustado,
  previaMenu,
  resumoAreas,
  resumoFrase,
  rotuloPerfil,
  slugsCofreDoCatalogo,
  slugsCofreFaltantes,
  slugsDoNivel,
  traduzirHistorico,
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
    expect(cadeadosDe(socio)).toEqual({
      valoresEstado: 'operate',
      valores: true,
      comissoesEstado: 'on',
      comissoes: true,
      menor: false,
      excluirEstado: 'on',
      excluirAlguma: true,
    })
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
  it('F1: valores tem 3 estados — só ver não é "ver e mexer" e desligar não zera o Só vê', () => {
    const advogado = alvoDoPreset(PRESETS.find((p) => p.id === 'advogado')!)
    // Advogado só VÊ valores: estado 'read', nunca 'operate'.
    expect(cadeadosDe(advogado).valoresEstado).toBe('read')
    expect(cadeadosDe(advogado).valores).toBe(true)
    const assistente = alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)
    expect(cadeadosDe(assistente).valoresEstado).toBe('none')
    expect(cadeadosDe(assistente).valores).toBe(false)
    // Ligar = mexer; desligar volta para Só vê (consulta preservada).
    const mexendo = aplicarCadeado(assistente, 'valores', true)
    expect(cadeadosDe(mexendo).valoresEstado).toBe('operate')
    const soVendo = aplicarCadeado(mexendo, 'valores', false)
    expect(cadeadosDe(soVendo).valoresEstado).toBe('read')
    expect(soVendo).toContain('receivables.read')
    expect(soVendo).toContain('cashflow.read')
    expect(soVendo).not.toContain('receivables.create')
    // Desligar de novo não zera quem só vê; zerar é escolha "Não vê" explícita.
    expect(cadeadosDe(aplicarCadeado(soVendo, 'valores', false)).valoresEstado).toBe('read')
    expect(cadeadosDe(aplicarValores(soVendo, 'none')).valoresEstado).toBe('none')
    expect(soVendo).not.toContain(MINOR_SLUG)
    expect(cadeadosDe([MINOR_SLUG]).menor).toBe(false)
  })

  it('F1: comissões e excluir parciais são indeterminados, não "ligados"', () => {
    expect(cadeadosDe(['indicators.read', 'indicators.create']).comissoesEstado).toBe('parcial')
    expect(cadeadosDe(['indicators.read', 'indicators.create']).comissoes).toBe(false)
    expect(cadeadosDe(['indicators.delete']).comissoesEstado).toBe('parcial')
    const ligadas = aplicarCadeado(['clients.read', 'indicators.read'], 'comissoes', true)
    expect(cadeadosDe(ligadas).comissoesEstado).toBe('on')
    // Ligar comissões não concede excluir comissão (cadeado separado).
    expect(ligadas).not.toContain('indicators.delete')
    expect(cadeadosDe(aplicarCadeado(ligadas, 'comissoes', false)).comissoesEstado).toBe('off')

    const parcial = [
      ...aplicarNivel([], area('contratos'), 'operate', true),
      ...aplicarNivel([], area('documentos'), 'operate', false),
    ]
    expect(cadeadosDe(parcial).excluirEstado).toBe('parcial')
    expect(cadeadosDe(aplicarCadeado(parcial, 'excluir', true)).excluirEstado).toBe('on')
    const desligado = aplicarCadeado(parcial, 'excluir', false)
    expect(cadeadosDe(desligado).excluirEstado).toBe('off')
    expect(desligado.some((s) => s.endsWith('.delete'))).toBe(false)
  })

  it('excluir só liga onde já pode mexer', () => {
    const base = alvoDoPreset(PRESETS.find((p) => p.id === 'leitura')!)
    const alvo = aplicarCadeado(base, 'excluir', true)
    expect(alvo.some((s) => s.endsWith('.delete'))).toBe(false)
  })

  it('F9: menor ligado hoje é detectado para o selo, e nunca entra no alvo', () => {
    expect(menorLigadoHoje(['clients.read', MINOR_SLUG])).toBe(true)
    expect(menorLigadoHoje(['clients.read'])).toBe(false)
    for (const preset of PRESETS) expect(alvoDoPreset(preset)).not.toContain(MINOR_SLUG)
  })
})

describe('F2: confirmação sempre que ganha sensível, de qualquer origem', () => {
  const assistente = () => alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)

  it('perfil pronto que concede valores/comissões/excluir/usuários é detectado', () => {
    const socio = alvoDoPreset(PRESETS.find((p) => p.id === 'socio')!)
    const ids = ganhosSensiveis(assistente(), socio).map((g) => g.id)
    expect(ids).toEqual(expect.arrayContaining(['valores', 'comissoes', 'excluir', 'usuarios']))
  })

  it('área: subir Financeiro para Só vê já é ganho de valores; Usuários idem', () => {
    const soVeValores = aplicarNivel(assistente(), area('financeiro'), 'read', false)
    expect(ganhosSensiveis(assistente(), soVeValores).map((g) => g.id)).toEqual(['valores'])
    const veUsuarios = aplicarNivel(assistente(), area('usuarios'), 'read', false)
    expect(ganhosSensiveis(assistente(), veUsuarios).map((g) => g.id)).toContain('usuarios')
  })

  it('cadeado e cofre: excluir e vault.* são ganhos sensíveis', () => {
    const comExcluir = aplicarCadeado(assistente(), 'excluir', true)
    expect(ganhosSensiveis(assistente(), comExcluir).map((g) => g.id)).toContain('excluir')
    const comCofre = [...assistente(), 'vault.previdenciario.read']
    expect(ganhosSensiveis(assistente(), comCofre).map((g) => g.id)).toEqual(['cofre'])
    const comComissoes = aplicarCadeado(assistente(), 'comissoes', true)
    expect(ganhosSensiveis(assistente(), comComissoes).map((g) => g.id)).toContain('comissoes')
  })

  it('sem ganho sensível não pede confirmação (rebaixar, área comum, já tinha)', () => {
    const leitura = alvoDoPreset(PRESETS.find((p) => p.id === 'leitura')!)
    expect(ganhosSensiveis(assistente(), leitura)).toEqual([])
    const socio = alvoDoPreset(PRESETS.find((p) => p.id === 'socio')!)
    expect(ganhosSensiveis(socio, socio)).toEqual([])
    const mexeProcessos = aplicarNivel(assistente(), area('processos'), 'operate', false)
    expect(ganhosSensiveis(assistente(), mexeProcessos)).toEqual([])
  })
})

describe('catálogo global de permissões (slug único)', () => {
  it('slug vault criado em production existe como catálogo para homologação', () => {
    // Linhas reais do banco: slug único global, origem production/org A.
    const catalogo = slugsCofreDoCatalogo([
      { slug: 'vault.previdenciario.read' },
      { slug: 'vault.previdenciario.update' },
      { slug: 'vault.previdenciario.read' },
      { slug: 'clients.read' },
      { slug: 'vault.quebrado' },
      { slug: null },
    ])
    expect(catalogo).toEqual([
      'vault.previdenciario.read',
      'vault.previdenciario.update',
    ])
    // Liberar em homologação (test, outra organização) não falta slug:
    // a existência é do catálogo; o escopo é da concessão.
    expect(
      slugsCofreFaltantes(
        ['clients.read', 'vault.previdenciario.read', 'vault.previdenciario.update'],
        catalogo
      )
    ).toEqual([])
  })

  it('só acusa faltante o slug que não existe em lugar nenhum do catálogo', () => {
    expect(
      slugsCofreFaltantes(
        ['vault.previdenciario.read', 'vault.nautico.read'],
        ['vault.previdenciario.read']
      )
    ).toEqual(['vault.nautico.read'])
  })

  it('exceções explícitas concedem/negam vault existente só no alvo da pessoa', () => {
    const existentes = slugsCofreDoCatalogo([{ slug: 'vault.previdenciario.read' }])
    const { allow, deny } = excecoesExplicitas(
      ['clients.read', 'vault.previdenciario.read'],
      existentes
    )
    expect(allow).toContain('vault.previdenciario.read')
    expect(deny).not.toContain('vault.previdenciario.read')
    // Sem o slug no alvo, ele vai como negar explícito — outra pessoa/
    // organização sem concessão continua sem cofre.
    const sem = excecoesExplicitas(['clients.read'], existentes)
    expect(sem.allow).not.toContain('vault.previdenciario.read')
    expect(sem.deny).toContain('vault.previdenciario.read')
  })
})

describe('conferência pós-gravação nomeia a divergência', () => {
  it('cadeado do cofre em homologação: alvo com vault confere com efetivo igual', () => {
    const existentes = slugsCofreDoCatalogo([
      { slug: 'vault.previdenciario.read' },
      { slug: 'vault.previdenciario.update' },
    ])
    const { allow } = excecoesExplicitas(
      ['clients.read', 'vault.previdenciario.read', 'vault.previdenciario.update'],
      existentes
    )
    // Efetivo relido igual ao alvo (ordem e duplicidade não divergem):
    const efetivo = [...allow].reverse().concat('clients.read')
    const d = divergenciaAcesso(allow, efetivo)
    expect(acessoConfere(d)).toBe(true)
    expect(d).toEqual({ faltando: [], sobrando: [] })
  })

  it('divergência real nomeia faltando e sobrando, sem esconder o slug', () => {
    const d = divergenciaAcesso(
      ['clients.read', 'vault.previdenciario.read'],
      ['clients.read', 'vault.criminal.read']
    )
    expect(acessoConfere(d)).toBe(false)
    expect(d.faltando).toEqual(['vault.previdenciario.read'])
    expect(d.sobrando).toEqual(['vault.criminal.read'])
    expect(fraseDivergenciaAcesso(d)).toContain('não gravou: vault.previdenciario.read')
    expect(fraseDivergenciaAcesso(d)).toContain('gravou a mais: vault.criminal.read')
  })

  it('cenário 16/12: financeiro + cofre 6 áreas por exceção confere (keys é só perfil)', () => {
    // app_unified_access: keys = role_permissions; overrides = exceções.
    // Conferir contra keys sozinho reprovava cashflow.create/update e
    // vault.* concedidos por exceção e restaurava o acesso anterior.
    const areas = ['bancario', 'criminal', 'familia', 'nautico', 'previdenciario', 'transito']
    const concedidos = [
      'cashflow.create', 'cashflow.update',
      ...areas.flatMap((a) => [`vault.${a}.read`, `vault.${a}.update`]),
    ]
    const membro = {
      keys: ['clients.read', 'cashflow.read'],
      overrides: concedidos.map((key) => ({ key, allow: true })),
    }
    const alvo = ['clients.read', 'cashflow.read', ...concedidos]
    const efetivo = efetivoDoMembro(membro)
    expect(acessoConfere(divergenciaAcesso(alvo, efetivo))).toBe(true)
    // Exceção negando slug do perfil também sai do efetivo:
    expect(efetivoDoMembro({
      keys: ['clients.read', 'cashflow.read'],
      overrides: [{ key: 'cashflow.read', allow: false }],
    })).toEqual(['clients.read'])
    expect(efetivoDoMembro(null)).toEqual([])
  })

  it('menor continua fora do alvo e da conferência', () => {
    const { allow, deny } = excecoesExplicitas(
      ['clients.read', MINOR_SLUG, 'vault.previdenciario.read'],
      ['vault.previdenciario.read']
    )
    expect(allow).not.toContain(MINOR_SLUG)
    expect(deny).not.toContain(MINOR_SLUG)
  })
})

describe('F3: cofre fora do aplicar-a-vários', () => {
  it('lote nunca concede cofre e preserva o cofre de hoje de cada pessoa', () => {
    const montado = [...alvoDoPreset(PRESETS.find((p) => p.id === 'socio')!), 'vault.previdenciario.update', 'vault.previdenciario.read']
    expect(alvoSemCofre(montado).some((s) => s.startsWith('vault.'))).toBe(false)
    const semCofreHoje = alvoParaLote(montado, ['clients.read'])
    expect(semCofreHoje.some((s) => s.startsWith('vault.'))).toBe(false)
    const comCofreHoje = alvoParaLote(montado, ['clients.read', 'vault.trabalhista.read'])
    expect(comCofreHoje).toContain('vault.trabalhista.read')
    expect(comCofreHoje).not.toContain('vault.previdenciario.read')
    expect(comCofreHoje).not.toContain(MINOR_SLUG)
  })

  it('conferência de vários em frases, sem contagem solta', () => {
    const atual = alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!)
    const alvo = alvoParaLote(alvoDoPreset(PRESETS.find((p) => p.id === 'financeiro')!), atual)
    const frase = fraseMudancas('Ana Souza', atual, alvo)
    expect(frase).toContain('Ana passa a poder')
    expect(frase).toContain('mexer em Financeiro')
    expect(frase).not.toMatch(/\d+ (ganha|perde)/)
    expect(fraseMudancas('Ana Souza', atual, atual)).toContain('mesmo acesso de hoje')
  })
})

describe('F4/F5: reset de escopo e perfil ajustado', () => {
  it('F4: estado inicial não carrega pessoa, alvo nem vários', () => {
    expect(estadoInicialAcessos()).toEqual({
      membroId: null, presetId: null, alvo: [], alvoBasePreset: [], varios: [], busca: '',
    })
    // Cada reset é um objeto novo: mutar um não contamina o próximo.
    const a = estadoInicialAcessos()
    a.varios.push(1)
    expect(estadoInicialAcessos().varios).toEqual([])
  })

  it('F5: ajuste manual vira "{perfil} (ajustado)"; sem ajuste, rótulo puro', () => {
    const preset = PRESETS.find((p) => p.id === 'advogado')!
    const base = alvoDoPreset(preset, ['slug.desconhecido'])
    expect(perfilFoiAjustado(base, base)).toBe(false)
    expect(rotuloPerfil(preset, false)).toBe('Advogado')
    const ajustado = aplicarNivel(base, area('relatorios'), 'operate', false)
    expect(perfilFoiAjustado(ajustado, base)).toBe(true)
    expect(rotuloPerfil(preset, true)).toBe('Advogado (ajustado)')
    // Voltar exatamente à base desfaz o "(ajustado)".
    expect(perfilFoiAjustado([...base].reverse(), base)).toBe(false)
  })
})

describe('mockup: frases, barrinha, comparar, resumo e histórico', () => {
  it('frase de consequência por área × nível traz o nome da pessoa', () => {
    expect(fraseConsequencia('financeiro', 'read', 'Ana Souza')).toContain('Ana vê os valores')
    expect(fraseConsequencia('financeiro', 'operate', 'Ana Souza')).toContain('vê e mexe')
    expect(fraseConsequencia('usuarios', 'operate', 'Ana Souza')).toContain('mudar o acesso de outras pessoas')
    expect(fraseConsequencia('parceiros', 'personalizado', 'Ana Souza')).toContain('mantido como está')
  })

  it('barrinha do perfil soma as 8 áreas', () => {
    for (const preset of PRESETS) {
      const d = distribuicaoPreset(preset)
      expect(d.mexe + d.ve + d.naoVe).toBe(d.total)
      expect(d.total).toBe(AREAS.length)
    }
    expect(distribuicaoPreset(PRESETS.find((p) => p.id === 'socio')!)).toEqual({ mexe: 8, ve: 0, naoVe: 0, total: 8 })
  })

  it('comparar 2 perfis destaca diferenças e inclui cadeados', () => {
    const linhas = compararPresets(
      PRESETS.find((p) => p.id === 'assistente')!,
      PRESETS.find((p) => p.id === 'financeiro')!
    )
    const valores = linhas.find((l) => l.id === 'cadeado-valores')!
    expect(valores).toMatchObject({ a: 'Não vê', b: 'Vê e mexe', diferente: true, cadeado: true })
    expect(linhas.find((l) => l.id === 'cadeado-menor')).toMatchObject({ a: 'Desligado', b: 'Desligado', diferente: false })
    expect(linhas.find((l) => l.id === 'cadeado-cofre')!.diferente).toBe(false)
    expect(linhas.filter((l) => l.diferente).length).toBeGreaterThan(0)
    const iguais = compararPresets(PRESETS[0], PRESETS[0])
    expect(iguais.every((l) => !l.diferente)).toBe(true)
  })

  it('resumo lateral agrupa áreas por Pode mexer / Só vê / Não vê', () => {
    const resumo = resumoAreas(alvoDoPreset(PRESETS.find((p) => p.id === 'assistente')!))
    expect(resumo.mexe).toContain('Parceiros')
    expect(resumo.ve).toContain('Processos')
    expect(resumo.naoVe).toContain('Financeiro')
    expect(resumo.mexe.length + resumo.ve.length + resumo.naoVe.length + resumo.personalizado.length).toBe(AREAS.length)
  })

  it('histórico traduzido e filtrado pela pessoa em foco', () => {
    const itens = [
      {
        action: 'access.apply', performed_by: 9, created_at: '2026-12-16T10:00:00Z',
        new_data: { user_id: 1, ganha: ['receivables.read', 'cashflow.read'], perde: ['processes.update'] },
      },
      {
        action: 'access.apply_failed', performed_by: 9, created_at: '2026-12-16T11:00:00Z',
        new_data: { user_id: 2, restaurado: true },
      },
    ]
    const nomeDe = (id: number) => ({ 1: 'Ana', 2: 'Bia', 9: 'Al' } as Record<number, string>)[id] || `Pessoa ${id}`
    const linha = traduzirHistorico(itens[0], nomeDe)
    expect(linha).toContain('Ana passou a poder')
    expect(linha).toContain('aplicado por Al')
    expect(linha).not.toContain('receivables.read')
    expect(linha).not.toMatch(/\+\d+ ganha/)
    expect(traduzirHistorico(itens[1], nomeDe)).toContain('restaurado e conferido')
    expect(filtrarHistorico(itens, 1)).toEqual([itens[0]])
    expect(filtrarHistorico(itens, null)).toEqual(itens)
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
