import { describe, expect, it } from 'vitest'
import { montarNavTabs } from '@/lib/settings-nav'

const disponiveis = [
  { id: 'general', name: 'Geral' },
  { id: 'areas', name: 'Áreas de Atuação' },
  { id: 'data', name: 'Gestão de Dados & Backup' },
]

describe('montarNavTabs', () => {
  it('mantem a lista filtrada quando a ativa esta visivel', () => {
    const filtradas = disponiveis.slice(0, 2)
    expect(montarNavTabs(disponiveis, filtradas, 'areas').map((t) => t.id)).toEqual(['general', 'areas'])
  })

  it('reinsere a secao ativa no topo quando a busca a esconde', () => {
    const filtradas = [disponiveis[2]]
    expect(montarNavTabs(disponiveis, filtradas, 'areas').map((t) => t.id)).toEqual(['areas', 'data'])
  })

  it('nao inventa secao ativa inexistente na lista disponivel', () => {
    const filtradas = [disponiveis[0]]
    expect(montarNavTabs(disponiveis, filtradas, 'inexistente').map((t) => t.id)).toEqual(['general'])
  })

  it('nao duplica a ativa quando ela ja esta na lista filtrada', () => {
    const resultado = montarNavTabs(disponiveis, disponiveis, 'general')
    expect(resultado.map((t) => t.id)).toEqual(['general', 'areas', 'data'])
  })

  it('devolve lista vazia quando nada foi filtrado e nao ha ativa valida', () => {
    expect(montarNavTabs(disponiveis, [], 'inexistente')).toEqual([])
  })

  it('nao muta as listas recebidas', () => {
    const filtradas = [disponiveis[2]]
    const copia = [...filtradas]
    montarNavTabs(disponiveis, filtradas, 'areas')
    expect(filtradas).toEqual(copia)
  })
})
