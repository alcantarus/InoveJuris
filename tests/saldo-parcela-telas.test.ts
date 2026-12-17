import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Árvore residual restaurada (1 -> 1.1 -> 1.1.1) + correção do print:
 * em todas as telas de parcela existe UM botão Prorrogar (o fluxo com
 * motivo/histórico), nenhum rótulo de ajuste de previsão e nenhum
 * botão Prorrogar duplicado. Mãe desdobrada mostra Desdobrada/saldo
 * na folha, Desfazer desdobramento quando aplicável, e o extrato é
 * escopado por environment + organization da sessão.
 */
const RAIZ = path.resolve(__dirname, '..')
const ler = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')

const TELAS = [
  'app/contas-a-receber/page.tsx',
  'components/contas-a-receber/ReceivablesSynapse.tsx',
  'components/contas-a-receber/ReverseInstallmentModal.tsx',
  'components/contas-a-receber/ReceiveInstallmentModal.tsx',
  'components/contas-a-receber/ContractStatementModal.tsx',
  'components/contratos/ContratoDrawer.tsx',
  'components/contratos/ContratosSynapse.tsx',
]

function fontes(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir)).flatMap((name) => {
    const full = path.join(RAIZ, dir, name)
    if (statSync(full).isDirectory()) return fontes(path.join(dir, name))
    return /\.(ts|tsx)$/.test(full) ? [full] : []
  })
}

describe('árvore residual + Prorrogar único — telas', () => {
  it('nenhum rótulo visível de ajuste de previsão resta em app/components', () => {
    for (const dir of ['app', 'components']) {
      for (const file of fontes(dir)) {
        const src = readFileSync(file, 'utf8')
        expect(src, file).not.toMatch(/ajustar previs/i)
        expect(src, file).not.toMatch(/previsão ajustada/i)
        expect(src, file).not.toMatch(/ajuste de previsão/i)
      }
    }
  })

  it('página de Contas a Receber: um Prorrogar por linha, sem modal duplicado', () => {
    const src = ler('app/contas-a-receber/page.tsx')
    // Desktop + mobile + detalhe = 3 botões, um por superfície.
    expect(src.match(/> Prorrogar|>Prorrogar/g)).toHaveLength(3)
    // Um único modal de prorrogação (o fluxo com motivo/histórico).
    expect(src.match(/title="Prorrogar parcela"/g)).toHaveLength(1)
    expect(src).toContain('Motivo da prorrogação')
    expect(src).toContain('due_date_reason: reason')
    expect(src).not.toContain('openAdjustModal')
    expect(src).not.toContain('adjustModalOpen')
    expect(src).toContain('Desdobrada · saldo na')
    expect(src).toContain('Desfazer desdobramento')
    expect(src).toContain('sortInstallmentTree')
    expect(src).toContain('canReceiveInstallment(installments, i)')
    expect(src).toContain('canProrrogarInstallment(installments, i)')
  })

  it('Synapse e gaveta do contrato: Prorrogar único, folha recebe/prorroga', () => {
    const synapse = ler('components/contas-a-receber/ReceivablesSynapse.tsx')
    expect(synapse).toContain('title="Prorrogar parcela"')
    expect(synapse).toContain('<CalendarClock size={14} /> Prorrogar')
    expect(synapse).toContain('Desdobrada · saldo na')
    expect(synapse).toContain('Desfazer desdobramento')
    // Consulta não esconde mais a filha residual.
    expect(synapse).not.toContain('parent_installment_id.is.null')
    expect(synapse).not.toContain('installment_path.not.like')

    const drawer = ler('components/contratos/ContratoDrawer.tsx')
    // Linha da parcela + linha da despesa = 2 botões Prorrogar.
    expect(drawer.match(/^\s+Prorrogar$/gm)).toHaveLength(2)
    expect(drawer).toContain('title="Prorrogar parcela"')
    expect(drawer).toContain('Desdobrada')
    expect(drawer).toContain('saldo na')
    expect(drawer).toContain('Desfazer desdobramento')
    expect(drawer).toContain('collapse: desfazer')
    expect(drawer).toContain('sortInstallmentTree(visibleInstallments(c))')
  })

  it('estorno/desfazer e recebimento parcial explicam a árvore', () => {
    const reverse = ler('components/contas-a-receber/ReverseInstallmentModal.tsx')
    expect(reverse).toContain("title={desfazer ? 'Desfazer desdobramento' : 'Estornar Parcela'}")
    expect(reverse).toContain('collapse: desfazer')
    expect(reverse).toContain('um nível por vez')
    const receive = ler('components/contas-a-receber/ReceiveInstallmentModal.tsx')
    expect(receive).toContain('fecha como <b>Desdobrada</b>')
    expect(receive).toContain('childInstallmentPath')
  })

  it('extrato do contrato é escopado pela sessão nas duas consultas', () => {
    const src = ler('components/contas-a-receber/ContractStatementModal.tsx')
    expect(src).toContain('await awaitSessionReady()')
    expect(src).toContain('getAppEnv()')
    expect(src).toContain('getSessionOrganizationId()')
    expect(src).toContain(".eq('environment', environment)")
    expect(src).toContain(".eq('organization_id', organizationId)")
    expect(src).toContain('buildContractStatement')
    expect(src).toContain('Parcelas Pagas')
    expect(src).toContain('installmentPathLabel')
  })

  it('nenhuma tela volta ao modelo saldo-na-mãe', () => {
    for (const tela of TELAS) {
      const src = ler(tela)
      expect(src, tela).not.toContain('saldo na própria parcela')
      expect(src, tela).not.toContain('sem filha residual')
      expect(src, tela).not.toContain('residual legada ativa')
    }
  })
})
