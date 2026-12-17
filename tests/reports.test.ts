import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OPEN_INSTALLMENT_STATUSES, idFilterArg, installmentTypeLabel,
  parseReportPage, reportErrorMessage, reportRowKey,
} from '@/lib/reports'

describe('relatórios agregados (Fase 2 item 3.2)', () => {
  it('total e linhas da mesma fonte, com totais numéricos', () => {
    const page = parseReportPage({
      success: true, total_count: 1500,
      totals: { total_amount: '12345.67', total_pendente: 900 },
      rows: [{ id: 1 }, { id: 2 }],
    })
    expect(page?.totalCount).toBe(1500)
    expect(page?.rows).toHaveLength(2)
    expect(page?.totals.total_amount).toBeCloseTo(12345.67)
    expect(page?.totals.total_pendente).toBe(900)
  })

  it('id de conta UUID vai como veio, sem Number() virar NaN', () => {
    const uuid = '11111111-2222-4333-8444-555555555555'
    expect(idFilterArg(uuid)).toBe(uuid)
    expect(idFilterArg('all')).toBeNull()
    expect(idFilterArg('')).toBeNull()
    expect(idFilterArg(null)).toBeNull()
  })

  it('recusa ou resposta inesperada vira null, nunca total inventado', () => {
    expect(parseReportPage(null)).toBeNull()
    expect(parseReportPage({ success: false, error: 'sem permissão' })).toBeNull()
  })
})

describe('helpers da correção dos relatórios', () => {
  it('status abertos reais completos, masculino e feminino', () => {
    expect([...OPEN_INSTALLMENT_STATUSES]).toEqual([
      'Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Prorrogado',
      'Estornado', 'Estornada', 'Antecipado', 'Antecipada',
    ])
  })

  it('rótulo do tipo: despesa vence kind, sem parcela é avulso', () => {
    expect(installmentTypeLabel('honorarios', null)).toBe('Honorários')
    expect(installmentTypeLabel('gps_reembolso', null)).toBe('Reembolso GPS')
    expect(installmentTypeLabel('gps_reembolso', 42)).toBe('Despesa financiada')
    expect(installmentTypeLabel('honorarios', '7')).toBe('Despesa financiada')
    expect(installmentTypeLabel('excedente', null)).toBe('Excedente')
    expect(installmentTypeLabel(null, null)).toBe('Avulso')
    expect(installmentTypeLabel(undefined)).toBe('Avulso')
    expect(installmentTypeLabel('', 0)).toBe('Avulso')
  })

  it('chave de linha única por relatório+fonte+id+índice', () => {
    const guia = { id: 10, source: 'guia' }
    const despesa = { id: 10, source: 'despesa' }
    const legado = { id: 10, source: 'legado' }
    const keys = [
      reportRowKey('gps', guia, 0),
      reportRowKey('gps', despesa, 0),
      reportRowKey('gps', legado, 0),
      reportRowKey('gps', guia, 1),
      reportRowKey('recebimentos', guia, 0),
      reportRowKey('gps', null, 5),
      reportRowKey('gps', {}, 6),
    ]
    expect(new Set(keys).size).toBe(keys.length)
    expect(reportRowKey('gps', guia, 0)).toBe('gps:guia:10:0')
    expect(reportRowKey('a-receber', { id: 3, type_label: 'Reembolso GPS' }, 2))
      .toBe('a-receber:Reembolso GPS:3:2')
  })

  it('erro vira mensagem legível sem detalhe técnico', () => {
    expect(reportErrorMessage(new Error('Sem permissão para relatórios.')))
      .toContain('não tem permissão')
    expect(reportErrorMessage({ code: '42501', message: 'permission denied for function app_report_gps' }))
      .toContain('não tem permissão')
    expect(reportErrorMessage(new Error('Escopo divergente da sessão.')))
      .toContain('sessão não confere')
    expect(reportErrorMessage({ code: 'PGRST202', message: 'Could not find the function public.app_report_gps in the schema cache' }))
      .toContain('ainda não foi atualizado no banco')
    expect(reportErrorMessage(new TypeError('Failed to fetch')))
      .toContain('conexão')
    const generica = reportErrorMessage(new Error('relation "contract_gps_guides" does not exist at character 42'))
    expect(generica).not.toContain('contract_gps_guides')
    expect(generica).not.toContain('character')
    expect(reportErrorMessage(null)).toContain('Não foi possível carregar o relatório')
    expect(reportErrorMessage(undefined)).toContain('Não foi possível carregar o relatório')
  })
})

describe('SQL trio da correção dos relatórios', () => {
  const docs = join(process.cwd(), 'docs')
  const forward = readFileSync(join(docs, 'SQL-RELATORIOS-CORRECAO-FORWARD-20261216.sql'), 'utf8')
  const verify = readFileSync(join(docs, 'SQL-RELATORIOS-CORRECAO-VERIFY-20261216.sql'), 'utf8')
  const rollback = readFileSync(join(docs, 'SQL-RELATORIOS-CORRECAO-ROLLBACK-20261216.sql'), 'utf8')

  it('forward: backup revogado, assinaturas mantidas e marcadores', () => {
    expect(forward).toContain('_backup_report_functions_20261216')
    expect(forward).toContain('on conflict (function_name, identity_arguments) do nothing')
    expect(forward).toContain('app_report_recebimentos(\n  p_environment text, p_organization_id uuid,\n  p_start date, p_end date, p_account_id bigint')
    for (const status of OPEN_INSTALLMENT_STATUSES) expect(forward).toContain(`'${status}'`)
    for (const marker of ['type_label', 'subtotal_honorarios', 'subtotal_gps',
      'subtotal_despesas', 'subtotal_excedente', 'subtotal_avulso',
      'contract_gps_guides', 'contract_expenses', 'despesas_pendente',
      'despesa_extrajudicial_pendente', 'pending_reimbursement', "'guia'::text as source", "'despesa'::text"]) {
      expect(forward).toContain(marker)
    }
    expect(forward).toContain("payments.account_id é % (esperado bigint)")
    expect(forward).toContain("bank_accounts.id é % (esperado bigint)")
    expect(forward).not.toContain("payments.account_id é % (esperado uuid)")
    expect(forward).toContain("drop function if exists public.app_report_recebimentos(text, uuid, date, date, uuid, text, int, int)")
    expect(forward).toContain("to_regprocedure('public.app_report_recebimentos(text,uuid,date,date,bigint,text,int,int)')")
    expect(forward).toContain("grant execute on function public.app_report_gps(text, uuid, text, int, int) to authenticated")
    expect(forward).toContain('from public, anon')
  })

  it('verify somente leitura, última consulta decisiva com marcadores', () => {
    const semComentarios = verify.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
    expect(semComentarios).not.toMatch(/\b(insert|update|delete|drop|create|alter|grant|revoke)\b/i)
    expect(verify).toContain('pg_get_functiondef(p.oid) ilike')
    expect(verify).toContain('funcao app_report_recebimentos(bigint)')
    expect(verify).toContain('coluna payments.account_id bigint')
    expect(verify).not.toContain('app_report_recebimentos(uuid)')
    for (const marker of ['type_label', 'Prorrogado', 'contract_gps_guides', 'contract_expenses']) {
      expect(verify).toContain(marker)
    }
    expect(verify.trimEnd().endsWith('order by item;')).toBe(true)
  })

  it('rollback restaura do backup e aborta legível sem backup', () => {
    expect(rollback).toContain('_backup_report_functions_20261216')
    expect(rollback).toContain('backup _backup_report_functions_20261216 não existe')
    expect(rollback).toContain('execute r.definition')
    expect(rollback).not.toMatch(/drop table/i)
  })
})
