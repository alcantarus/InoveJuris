// A4 da auditoria de segurança (16/12/2026): o SQL complementar de
// Contratos/GPS endurece as RPCs já aplicadas sem mudar assinatura.
// Este teste é estrutural: lê os três arquivos do pacote e prova os
// padrões que fecham a brecha — allowlist sem mass assignment, estado
// financeiro forçado, FK no escopo environment+organization, ator da
// sessão, teto da guia, idempotência, grants mínimos e search_path fixo.
// Não executa SQL (banco vivo é do Al, com VERIFY antes/depois).

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const docs = path.resolve(__dirname, '..', 'docs')
const read = (f: string) => readFileSync(path.join(docs, f), 'utf8')

const forward = read('SQL-SEGURANCA-CONTRATOS-GPS-FORWARD-20261216.sql')
const verify = read('SQL-SEGURANCA-CONTRATOS-GPS-VERIFY-20261216.sql')
const rollback = read('SQL-SEGURANCA-CONTRATOS-GPS-ROLLBACK-20261216.sql')
const original = read('SQL-CONTRATOS-SYNAPSE-GPS-FORWARD-20261216.sql')

const stripComments = (sql: string) =>
  sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n')
const fwd = stripComments(forward)

const RPCS = [
  'app_lancar_gps_v1', 'app_pagar_guia_gps_v1', 'app_registrar_deferimento_v1',
  'app_registrar_assinatura_v1', 'app_prorrogar_parcela_v1',
  'app_salvar_contrato_v2', 'app_cancelar_contrato_v2', 'app_receber_parcela_v2',
]

const signatures = (sql: string) =>
  [...sql.matchAll(/create or replace function public\.(\w+)\(([^)]*)\)/g)]
    .map((m) => `${m[1]}(${m[2].replace(/\s+/g, ' ').trim()})`)
    .sort()

const fnBody = (sql: string, name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const rest = sql.slice(start)
  const end = rest.search(/\nend \$fn\$;|\n\$function\$;/)
  return rest.slice(0, end)
}

describe('segurança contratos/GPS (A4) — FORWARD complementar', () => {
  it('mantém as assinaturas das 8 RPCs (sem deploy de tela) e só soma o helper', () => {
    const before = signatures(original)
    const after = signatures(forward)
    for (const sig of before) expect(after).toContain(sig)
    expect(after.filter((s) => !before.includes(s)))
      .toEqual(['_seg_contratos_gps_actor(p_user_id bigint, p_environment text, p_organization_id uuid)'])
  })

  it('sem mass assignment: nada de popular a linha a partir do JSON', () => {
    // A única ocorrência é o verify embutido que procura o padrão.
    expect(fwd.match(/jsonb_populate_record/g)).toHaveLength(1)
    expect(fwd).toContain("ilike '%jsonb_populate_record%'")
    expect(fwd).not.toMatch(/insert into public\.\w+ values \(v_\w+\.\*\)/)
    const salvar = fnBody(fwd, 'app_salvar_contrato_v2')
    // Allowlist campo a campo do contrato e das parcelas.
    for (const field of ['client_id', 'product_id', 'indicator_id', 'lawyer_id',
      'contractValue', 'base_comissao', 'commissionPercent',
      'commission_override_value', 'inss_deferment_status', 'isProBono',
      'contractSigned', 'proxySigned', 'observations']) {
      expect(salvar).toContain(`p_contract->>'${field}'`)
    }
    expect(salvar).toMatch(/insert into public\.contracts \(\s*\n?\s*client_id, product_id/)
    expect(salvar).toMatch(/insert into public\.installments \(\s*\n?\s*contract_id, "installmentNumber"/)
  })

  it('força amountPaid/status/kind/is_excess e comissão no banco', () => {
    const salvar = fnBody(fwd, 'app_salvar_contrato_v2')
    // Parcela nova nasce aberta, sem pagamento, honorários, sem guia/excedente.
    expect(salvar).toContain("'Aberto', p_environment, p_organization_id, 'honorarios', null,")
    expect(salvar).toContain('null, false, false,')
    expect(salvar).toMatch(/\(v_inst->>'amount'\)::numeric, 0,/)
    // Parcela nova de GPS/excedente não nasce salvando.
    expect(salvar).toContain("if v_kind <> 'honorarios' or v_guide_id is not null then")
    // Contrato novo nasce sem comissão paga; comissão é calculada no banco.
    expect(salvar).toContain('"commissionPaid"')
    expect(salvar).toMatch(/v_commission_value := case/)
    expect(salvar).not.toContain("p_contract->>'commissionPaid'")
    expect(salvar).not.toContain("p_contract->>'amountReceived'")
    expect(salvar).not.toContain("p_contract->>'commissionValue'")
    // created_by/updated_by são o ator da sessão, nunca o payload.
    expect(salvar).toContain('p_environment, p_organization_id, v_actor, v_actor)')
    expect(salvar).toContain('updated_by = v_actor')
    // Cancelar salvando / editar cancelado é barrado.
    expect(salvar).toContain("if v_status = 'Cancelado' then")
    expect(salvar).toContain("if v_existing_contract_status = 'Cancelado' then")
  })

  it('parcela paga/GPS/excedente é imutável e honorário aberto não muda estado', () => {
    const salvar = fnBody(fwd, 'app_salvar_contrato_v2')
    // Regressão 55000: escalares inicializados, nunca record sem linha.
    expect(salvar).not.toContain('v_existing_inst')
    expect(salvar).not.toContain('v_existing_contract record')
    expect(salvar).toContain("coalesce(v_existing_kind,'honorarios') in ('gps_reembolso','excedente')")
    expect(salvar).toContain('v_guide_id is distinct from v_existing_guide_id')
    expect(salvar).toContain('v_existing_kind := null; v_existing_amount_paid := null;')
    expect(salvar).toContain('select status into v_existing_contract_status from public.contracts')
    expect(forward).toContain('correcao-parcela-duplicada-record-20261216')
    expect(salvar).toContain('Parcela paga, de reembolso GPS ou excedente é imutável')
    // Update de honorário aberto não toca amountPaid/status/kind/guia/excedente.
    const update = salvar.slice(salvar.indexOf('update public.installments i set'))
    const setClause = update.slice(0, update.indexOf('where i.id'))
    for (const col of ['"amountPaid"', 'status =', 'kind =', 'gps_guide_id =', 'is_excess =']) {
      expect(setClause).not.toContain(col)
    }
  })

  it('valida toda FK no escopo environment + organization_id', () => {
    const salvar = fnBody(fwd, 'app_salvar_contrato_v2')
    for (const table of ['clients', 'indicators', 'lawyers', 'products', 'diseases']) {
      const i = salvar.indexOf(`from public.${table}`)
      expect(i, table).toBeGreaterThanOrEqual(0)
      const trecho = salvar.slice(i, i + 320)
      expect(trecho, table).toContain('environment = p_environment')
      expect(trecho, table).toContain('organization_id = p_organization_id')
    }
    // Guia de GPS conferida no contrato e no escopo (salvar e receber).
    for (const name of ['app_salvar_contrato_v2', 'app_receber_parcela_v2']) {
      const body = fnBody(fwd, name)
      expect(body).toContain('from public.contract_gps_guides')
      expect(body).toContain('contract_id = ')
      expect(body).toContain('organization_id = p_organization_id')
    }
    // Doença global (ambos nulos) aceita; escopo parcial recusado.
    expect(salvar).toContain('or (environment is null and organization_id is null)')
  })

  it('deriva o usuário da sessão e confere p_user_id em todas as RPCs', () => {
    const helper = fnBody(fwd, '_seg_contratos_gps_actor')
    expect(helper).toContain("current_setting('request.jwt.claims', true)")
    expect(helper).toContain("v_claims->>'sub'")
    expect(helper).toContain('p_user_id <> v_session')
    expect(helper).toContain('from public.user_organizations')
    expect(helper).toContain('is_superadmin')
    expect(helper).toContain('uo.organization_id = p_organization_id')
    for (const name of RPCS) {
      const body = fnBody(fwd, name)
      expect(body, name).toContain('_seg_contratos_gps_actor(')
      expect(body, name).toContain('v_actor is null')
      // p_user_id só aparece na assinatura e na chamada do helper.
      const semAssinatura = body.replace(/p_user_id bigint/g, '')
      expect(semAssinatura.match(/p_user_id/g) ?? [], name).toHaveLength(
        name === 'app_salvar_contrato_v2' ? 0 : 1)
    }
  })

  it('pagamento de guia maior que zero e com teto no valor da guia', () => {
    const lancar = fnBody(fwd, 'app_lancar_gps_v1')
    expect(lancar).toContain('coalesce(p_paid_amount, p_amount) <= 0')
    expect(lancar).toContain('coalesce(p_paid_amount, p_amount) > p_amount + 0.005')
    expect(lancar).toContain('p_paid_amount is not null and p_paid_date is null')
    const pagar = fnBody(fwd, 'app_pagar_guia_gps_v1')
    expect(pagar).toContain('coalesce(p_paid_amount,0) <= 0')
    expect(pagar).toContain('p_paid_amount > v_guide.amount + 0.005')
  })

  it('idempotência: chave onde já havia, natural em deferimento/assinatura/prorrogação/cancelamento', () => {
    for (const name of ['app_lancar_gps_v1', 'app_pagar_guia_gps_v1',
      'app_salvar_contrato_v2', 'app_receber_parcela_v2']) {
      const body = fnBody(fwd, name)
      expect(body, name).toContain('app_idempotency_keys')
      expect(body, name).toContain('pg_advisory_xact_lock')
      expect(body, name).toContain("'replayed', true")
    }
    // Hash cobre o ator (e, no salvar, o contrato alvo + pacote inteiro).
    expect(fnBody(fwd, 'app_salvar_contrato_v2'))
      .toContain("md5(concat_ws('|', v_actor, coalesce(p_contract_id, 0),")
    for (const name of ['app_registrar_deferimento_v1', 'app_registrar_assinatura_v1',
      'app_prorrogar_parcela_v1', 'app_cancelar_contrato_v2']) {
      expect(fnBody(fwd, name), name).toContain("'replayed', true")
    }
    expect(fnBody(fwd, 'app_prorrogar_parcela_v1'))
      .toContain("v_inst.status = 'Prorrogada' and v_inst.\"dueDate\"::date = p_new_due_date")
    expect(fnBody(fwd, 'app_cancelar_contrato_v2'))
      .toContain("if v_contract.status = 'Cancelado' then")
  })

  it('revoke all de public/anon/authenticated antes dos grants mínimos', () => {
    const firstGrant = fwd.indexOf('grant execute on function')
    expect(firstGrant).toBeGreaterThan(0)
    for (const name of [...RPCS, '_seg_contratos_gps_actor', '_gps_sync_guide_from_installment']) {
      const revoke = fwd.indexOf(`revoke all on function public.${name}(`)
      expect(revoke, name).toBeGreaterThanOrEqual(0)
      expect(revoke, name).toBeLessThan(firstGrant)
    }
    expect(fwd).toMatch(/revoke all on function public\.app_salvar_contrato_v2\([^)]*\) from public, anon, authenticated;/)
    // Grant de EXECUTE só para authenticated; helper/trigger sem grant.
    for (const m of fwd.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to (\w+);/g)) {
      expect(m[2]).toBe('authenticated')
      expect(RPCS).toContain(m[1])
    }
    // Tabelas de GPS: revoke antes do SELECT; escrita direta negada.
    for (const table of ['contract_gps_guides', 'contract_gps_movements',
      'contract_gps_events', 'app_idempotency_keys',
      '_seg_contratos_gps_backup_20261216']) {
      expect(fwd).toContain(`revoke all on table public.${table} from public, anon, authenticated;`)
    }
    expect(fwd).not.toMatch(/grant (insert|update|delete)[^;]*to authenticated/)
    expect(fwd).not.toMatch(/grant [^;]*to (anon|public);/)
  })

  it('search_path fixo e SECURITY DEFINER em toda função criada', () => {
    const creates = fwd.match(/create or replace function/g) ?? []
    const paths = fwd.match(/set search_path to 'public', 'extensions'/g) ?? []
    const definers = fwd.match(/security definer/g) ?? []
    expect(creates).toHaveLength(10)
    expect(paths).toHaveLength(creates.length)
    expect(definers.length).toBeGreaterThanOrEqual(creates.length)
  })

  it('backup das definições antes de substituir, guardas e verify embutido', () => {
    const backup = fwd.indexOf('create table if not exists public._seg_contratos_gps_backup_20261216')
    const firstReplace = fwd.indexOf('create or replace function public.app_')
    expect(backup).toBeGreaterThanOrEqual(0)
    expect(backup).toBeLessThan(firstReplace)
    expect(fwd).toContain('pg_get_functiondef(to_regprocedure(')
    expect(fwd).toContain('on conflict (objeto) do nothing')
    expect(fwd).toContain('Abortado: Contratos/GPS não aplicado')
    expect(fwd).toContain("raise exception 'Verify falhou:")
    expect(fwd.trimEnd().endsWith('commit;')).toBe(true)
    expect(fwd.trimStart().startsWith('begin;')).toBe(true)
  })

  it('trigger de sincronização confere escopo e contrato da guia', () => {
    const trigger = fnBody(fwd, '_gps_sync_guide_from_installment')
    expect(trigger).toContain('v_guide.environment is distinct from v_link.environment')
    expect(trigger).toContain('v_guide.organization_id is distinct from v_link.organization_id')
    expect(trigger).toContain('v_guide.contract_id is distinct from v_link.contract_id')
    expect(fwd).toContain('after insert or update of "amountPaid", status, kind, gps_guide_id')
  })
})

describe('segurança contratos/GPS (A4) — VERIFY e ROLLBACK', () => {
  it('VERIFY é somente leitura e cobre antes/depois', () => {
    const sql = stripComments(verify).toLowerCase()
    for (const verb of ['insert ', 'update ', 'delete ', 'create ', 'drop ',
      'alter ', 'grant ', 'revoke ', 'truncate ']) {
      expect(sql, verb).not.toContain(verb)
    }
    expect(verify).toContain('mass_assignment')
    expect(verify).toContain('search_path_fixo')
    expect(verify).toContain('anon_executa')
    expect(verify).toContain('cliente_fora_escopo')
    expect(verify).toContain('paga_acima_da_guia')
    expect(verify).toContain('environment')
    expect(verify).toContain('organization_id')
  })

  it('ROLLBACK restaura do backup, remove o helper e aborta sem backup', () => {
    const sql = stripComments(rollback)
    expect(sql).toContain('Rollback abortado: backup das definições ausente')
    expect(sql).toContain('from public._seg_contratos_gps_backup_20261216')
    expect(sql).toContain('execute r.definicao;')
    expect(sql).toContain('drop function if exists public._seg_contratos_gps_actor(bigint, text, uuid);')
    expect(sql).toMatch(/revoke all on function public\.app_salvar_contrato_v2\([^)]*\) from public, anon, authenticated;/)
    expect(sql.indexOf('revoke all on function'))
      .toBeLessThan(sql.indexOf('grant execute on function'))
    // Rollback não apaga dado de negócio.
    expect(sql.toLowerCase()).not.toContain('delete from public.contracts')
    expect(sql.toLowerCase()).not.toContain('drop table')
  })
})
