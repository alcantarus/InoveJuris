import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  badges, cancelBlockReason, canLaunchExpense, commissionGenerated,
  generalEditLockBanner, installmentKind, installmentLabel, matchesFilter,
  receivableDespesa, receivableGps, receivableTotal, receivedDespesa,
  situacao, summarizeContracts, type ContractRow,
} from '@/lib/contratos-synapse'
import {
  buildLancarDespesaArgs, expenseDisplayStatus, expenseOpenBalance,
  parseDespesaRpc, pickExpenseCategory, validateExpense,
  type ExpenseInput,
} from '@/lib/despesas-financiadas'

const today = '2026-12-16'
const base = (p: Partial<ContractRow>): ContractRow => ({
  id: 1, status: 'Aberto', contractValue: 12000, contractSigned: true,
  proxySigned: true, clients: { name: 'Maria Silva' }, installments: [], ...p,
})
const honor = (amount: number, amountPaid: number, dueDate: string, n = 1) => ({
  id: n, installmentNumber: n, amount, amountPaid, dueDate,
  status: amountPaid >= amount ? 'Quitado' : 'Aberto', kind: 'honorarios',
})
// Parcela de despesa como grava no banco: kind gps_reembolso + expense_id.
const despesa = (amount: number, amountPaid = 0, dueDate = '2027-01-20') => ({
  id: 98, installmentNumber: 91, amount, amountPaid, dueDate,
  status: amountPaid >= amount ? 'Quitado' : 'Aberto', kind: 'gps_reembolso',
  expense_id: 7, expense_type: 'autenticacao',
  expense_description: 'Autenticação de documentos',
})
const gps = (amount: number, amountPaid = 0) => ({
  id: 99, installmentNumber: 90, amount, amountPaid, dueDate: '2027-01-20',
  status: amountPaid >= amount ? 'Quitado' : 'Aberto', kind: 'gps_reembolso',
  gps_competence: '01/2027',
})

describe('despesas financiadas — lógica pura', () => {
  it('parcela de despesa distingue de GPS pelo expense_id e não mistura números', () => {
    const c = base({ installments: [honor(1000, 0, '2027-01-16'), gps(200), despesa(150)] })
    expect(installmentKind(despesa(150))).toBe('despesa')
    expect(installmentKind(gps(200))).toBe('gps')
    expect(receivableGps(c)).toBe(200)
    expect(receivableDespesa(c)).toBe(150)
    expect(receivableTotal(c)).toBe(1350)
    expect(installmentLabel(c, despesa(150))).toContain('Reembolso de despesa')
    expect(installmentLabel(c, despesa(150))).toContain('autenticação')
    expect(badges(c)).toContain('Despesa financiada')
    expect(matchesFilter(c, 'despesas', today)).toBe(true)
    expect(matchesFilter(c, 'gps', today)).toBe(true)
  })

  it('despesa não gera comissão e recebido separa honorários/GPS/despesas', () => {
    const c = base({
      indicator_id: 7, base_comissao: 9000, commissionPercent: 10,
      installments: [
        honor(6000, 6000, '2026-11-16', 1), honor(6000, 0, '2027-01-16', 2),
        despesa(150, 150), gps(200, 200),
      ],
    })
    expect(commissionGenerated(c)).toBe(450)
    expect(receivedDespesa(c)).toBe(150)
    const s = summarizeContracts([c], today)
    expect(s.recebidoDespesa).toBe(150)
    expect(s.recebido).toBe(6350)
    expect(s.despesasAberto).toBe(0)
  })

  it('contrato quitado com despesa nova volta a ativo; lançar é permitido, cancelado não', () => {
    const quitado = base({ status: 'Quitado', installments: [honor(1000, 1000, '2026-11-16')] })
    expect(situacao(quitado, today)).toBe('quitado')
    expect(canLaunchExpense(quitado)).toBe(true)
    expect(generalEditLockBanner(quitado, today)).toContain('edição geral está travada')
    const comDespesa = base({
      status: 'Quitado',
      installments: [honor(1000, 1000, '2026-11-16'), despesa(150)],
    })
    expect(situacao(comDespesa, today)).toBe('ativo')
    const cancelado = base({ status: 'Cancelado', installments: [] })
    expect(canLaunchExpense(cancelado)).toBe(false)
    expect(generalEditLockBanner(cancelado, today)).toBeNull()
  })

  it('banner da edição travada com parcela recebida; sem paga, sem banner', () => {
    const comPaga = base({ installments: [honor(1000, 1000, '2026-11-16', 1), honor(1000, 0, '2027-01-16', 2)] })
    expect(generalEditLockBanner(comPaga, today)).toContain('Lançar despesa financiada')
    const semPaga = base({ installments: [honor(1000, 0, '2027-01-16')] })
    expect(generalEditLockBanner(semPaga, today)).toBeNull()
  })

  it('cancelar barrado com despesa aberta', () => {
    expect(cancelBlockReason(base({ installments: [despesa(150)] })))
      .toContain('despesa financiada aguardando reembolso')
    expect(cancelBlockReason(base({ installments: [despesa(150, 150)] })))
      .toContain('pagamentos')
  })

  it('validação da despesa: tipo, descrição, valor, datas e quem adiantou', () => {
    const ok: ExpenseInput = {
      contractId: 1, type: 'xerox', description: 'Cópias do processo',
      amount: 80, advancedDate: '2026-12-16', dueDate: '2027-01-16',
      advancedBy: 'escritorio',
    }
    expect(validateExpense(ok)).toBeNull()
    expect(validateExpense({ ...ok, description: ' ' })).toContain('Descreva')
    expect(validateExpense({ ...ok, amount: 0 })).toContain('valor')
    expect(validateExpense({ ...ok, dueDate: '2026-12-01' })).toContain('antes')
    expect(validateExpense({ ...ok, advancedBy: 'outro' })).toContain('nome')
    expect(validateExpense({ ...ok, advancedBy: 'outro', advancedByName: 'Correspondente' }))
      .toBeNull()
    expect(validateExpense({ ...ok, contractId: 0 })).toContain('contrato')
  })

  it('args da RPC escopados e parse honesto', () => {
    const args = buildLancarDespesaArgs({
      contractId: 5, type: 'combustivel', description: 'Ida ao fórum',
      amount: 120.5, advancedDate: '2026-12-16', dueDate: '2027-01-16',
      advancedBy: 'outro', advancedByName: 'Motorista',
      receiptFile: 'Comprovante.pdf', receiptFileId: 'abc',
      environment: 'test', organizationId: 'org-1', userId: 9,
      idempotencyKey: 'chave-1',
    })
    expect(args).toMatchObject({
      p_contract_id: 5, p_type: 'combustivel', p_amount: 120.5,
      p_advanced_by: 'outro', p_advanced_by_name: 'Motorista',
      p_environment: 'test', p_organization_id: 'org-1', p_user_id: 9,
      p_idempotency_key: 'chave-1',
    })
    const semOutro = buildLancarDespesaArgs({
      contractId: 5, type: 'gps', description: 'GPS', amount: 10,
      advancedDate: '2026-12-16', dueDate: '2026-12-16',
      advancedBy: 'escritorio', advancedByName: 'ignorado',
      environment: 'production', organizationId: 'org-1', idempotencyKey: 'k',
    })
    expect(semOutro.p_advanced_by_name).toBeNull()
    expect(parseDespesaRpc({ success: true, expense_id: 3 }, 'x'))
      .toEqual({ ok: true, result: { success: true, expense_id: 3, replayed: false } })
    expect(parseDespesaRpc({ success: false, error: 'não' }, 'x'))
      .toEqual({ ok: false, error: 'não' })
    expect(parseDespesaRpc(null, 'x').ok).toBe(false)
  })

  it('status/saldo da despesa e categoria própria', () => {
    const e = {
      amount: 150, reimbursed_amount: 50, status: 'aguardando_reembolso',
      due_date: '2026-12-01',
    }
    expect(expenseOpenBalance(e)).toBe(100)
    expect(expenseDisplayStatus(e, today)).toBe('vencida')
    expect(expenseDisplayStatus({ ...e, status: 'reembolsada' }, today)).toBe('reembolsada')
    expect(pickExpenseCategory([
      { id: 1, name: 'Honorários' }, { id: 2, name: 'Reembolso de despesas' },
    ])?.id).toBe(2)
    expect(pickExpenseCategory([{ id: 1, name: 'Honorários' }])).toBeNull()
  })
})

describe('despesas financiadas — SQL trio', () => {
  const read = (name: string) =>
    readFileSync(join(process.cwd(), 'docs', name), 'utf8')
  const forward = read('SQL-DESPESAS-FINANCIADAS-FORWARD-20261216.sql')
  const verify = read('SQL-DESPESAS-FINANCIADAS-VERIFY-20261216.sql')
  const rollback = read('SQL-DESPESAS-FINANCIADAS-ROLLBACK-20261216.sql')

  it('forward: tabela, expense_id, kind gps_reembolso e escopo', () => {
    expect(forward).toContain('create table if not exists public.contract_expenses')
    expect(forward).toContain('add column if not exists expense_id bigint')
    expect(forward).toContain("'gps_reembolso', null,")
    expect(forward).toContain("check (type in ('gps','autenticacao','xerox','deslocamento','combustivel','extrajudicial','outra'))")
    expect(forward).toContain('environment text not null')
    expect(forward).toContain('organization_id uuid not null')
  })

  it('forward: RPC idempotente, contracts.update, só insere, quitado reabre, financiado automático', () => {
    expect(forward).toContain('create or replace function public.app_lancar_despesa_financiada')
    expect(forward).toContain("_app_scope_error(p_environment, p_organization_id, 'contracts.update')")
    expect(forward).toContain("'lancar_despesa_financiada'")
    expect(forward).toContain('pg_advisory_xact_lock')
    expect(forward).toContain("status = case when status = 'Quitado' then 'Aberto' else status end")
    expect(forward).toContain('"isFinanced" = true')
    expect(forward).toContain("if v_contract.status = 'Cancelado' then")
    // Sem saída no Fluxo de Caixa e sem conta de cliente.
    expect(forward).not.toContain('insert into public.financial_transactions')
    expect(forward).not.toContain('client_account')
  })

  it('forward: triggers de trava/sync, grants mínimos, backup e autoteste com rollback', () => {
    expect(forward).toContain('trg_despesa_guard_installment')
    expect(forward).toContain('trg_despesa_sync_from_installment')
    expect(forward).toContain('parent_installment_id')
    expect(forward).toContain('revoke all on table public.contract_expenses from public, anon, authenticated')
    expect(forward).toContain('grant select on table public.contract_expenses to authenticated')
    expect(forward).toContain('contracts_bkp_despesas_20261216')
    expect(forward).toContain('despesas_selftest_rollback')
    expect(forward).toContain('enable row level security')
  })

  it('verify somente leitura e rollback com trava de dados', () => {
    expect(verify).toContain('SOMENTE LEITURA')
    expect(verify).not.toMatch(/^\s*(insert|update|delete|create|drop|alter|grant|revoke)\b/im)
    expect(rollback).toContain('Rollback abortado')
    expect(rollback).toContain('drop table if exists public.contract_expenses')
    expect(rollback).toContain('drop column if exists expense_id')
  })
})

describe('seção Despesas financiadas no passo 2 (edição e novo)', () => {
  const wizard = readFileSync(
    join(process.cwd(), 'components/contratos/ContratoWizard.tsx'), 'utf8')

  it('seção não é escondida na edição e botão lança em operação separada', () => {
    expect(wizard).not.toContain('{!editing && (\n              <>\n                <Subhead hint="cada despesa')
    expect(wizard).toContain('Despesas financiadas')
    expect(wizard).toContain('Lançar despesa financiada')
    expect(wizard).toContain('operação separada')
    expect(wizard).toContain('mesmo com parcela já')
    expect(wizard).toContain('<LancarDespesaModal isOpen={despesaOpen}')
    expect(wizard).toContain('fixedContract={editing}')
    // Existentes listadas na edição e na conferência do passo 3.
    expect(wizard).toContain('editing.expenses!.map')
    expect(wizard).toContain('já lançada(s), sem mudança nesta edição')
  })

  it('tipo extrajudicial aceito na validação e no SQL complementar', () => {
    const ok: ExpenseInput = {
      contractId: 1, type: 'extrajudicial', description: 'Notificação extrajudicial',
      amount: 150, advancedDate: '2026-12-10', dueDate: '2027-01-10',
      advancedBy: 'escritorio',
    }
    expect(validateExpense(ok)).toBeNull()
    const ler = (nome: string) =>
      readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
    const verify = ler('SQL-DESPESA-EXTRAJUDICIAL-VERIFY-20261216.sql')
    const fwd = ler('SQL-DESPESA-EXTRAJUDICIAL-FORWARD-20261216.sql')
    const rollback = ler('SQL-DESPESA-EXTRAJUDICIAL-ROLLBACK-20261216.sql')
    expect(verify).toContain('PRONTO_PARA_FORWARD')
    expect(verify).toContain('APLICADO_OK')
    expect(verify).not.toMatch(/^\s*(insert|update|delete|create|drop|alter|grant|revoke)\b/im)
    expect(fwd).toContain('contract_expenses_type_check')
    expect(fwd).toContain('_backup_despesa_extrajudicial_20261217')
    expect(fwd).toContain('revoke all on table public._backup_despesa_extrajudicial_20261217')
    expect(fwd).toContain("'extrajudicial'")
    expect(fwd).toContain('app_lancar_despesa_financiada')
    expect(rollback).toContain('_backup_despesa_extrajudicial_20261217')
    expect(rollback).toContain("type = 'extrajudicial'")
  })
})

// Postgres descartável: reproduz o estado vivo do 400 — RPC já aceita
// extrajudicial, constraint contract_expenses_type_check ainda não.
let PGliteCtor: any = null
try {
  ;({ PGlite: PGliteCtor } = await import('@electric-sql/pglite'))
} catch {
  PGliteCtor = null
}

describe.skipIf(!PGliteCtor)('correção extrajudicial — SQL trio (PGlite)', () => {
  let db: any
  const lerSql = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const decisao = async () => {
    const resultados = await db.exec(
      lerSql('SQL-DESPESA-EXTRAJUDICIAL-VERIFY-20261216.sql'))
    return resultados[resultados.length - 1].rows[0]
  }

  beforeAll(async () => {
    db = await PGliteCtor.create()
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create table public.contract_expenses (
        id bigint generated by default as identity primary key,
        type text not null
          constraint contract_expenses_type_check
          check (type in ('gps','autenticacao','xerox','deslocamento','combustivel','outra'))
      );
      create or replace function public.app_lancar_despesa_financiada(
        p_contract_id bigint, p_type text, p_description text, p_amount numeric,
        p_advanced_date date, p_due_date date, p_advanced_by text,
        p_advanced_by_name text, p_receipt_file text, p_receipt_file_id text,
        p_notes text, p_user_id bigint, p_idempotency_key text,
        p_environment text, p_organization_id uuid)
      returns jsonb language plpgsql as $fn$
      begin
        if p_type not in ('gps','autenticacao','xerox','deslocamento','combustivel','extrajudicial','outra') then
          return jsonb_build_object('success', false);
        end if;
        insert into public.contract_expenses (type) values (p_type);
        return jsonb_build_object('success', true);
      end;
      $fn$;
    `)
  })
  afterAll(async () => {
    await db?.close()
  })

  it('fixture reproduz 23514 e VERIFY diz PRONTO_PARA_FORWARD', async () => {
    await expect(db.query(
      `insert into public.contract_expenses (type) values ('extrajudicial')`
    )).rejects.toThrow(/contract_expenses_type_check/)
    const v = await decisao()
    expect(v.decisao).toBe('PRONTO_PARA_FORWARD')
    expect(v.constraint_aceita_extrajudicial).toBe(false)
    expect(v.rpc_aceita_extrajudicial).toBe(true)
  })

  it('FORWARD corrige, guarda backup revogado e é idempotente', async () => {
    await db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-FORWARD-20261216.sql'))
    expect((await decisao()).decisao).toBe('APLICADO_OK')
    await db.query(
      `insert into public.contract_expenses (type) values ('gps')`)
    const backup = (await db.query(
      `select constraint_def, function_def
         from public._backup_despesa_extrajudicial_20261217`)).rows
    expect(backup).toHaveLength(1)
    expect(backup[0].constraint_def).not.toContain('extrajudicial')
    expect(backup[0].function_def).toContain('extrajudicial')
    const grants = (await db.query(
      `select grantee, privilege_type
         from information_schema.role_table_grants
        where table_schema = 'public'
          and table_name = '_backup_despesa_extrajudicial_20261217'
          and grantee in ('anon', 'authenticated')`)).rows
    expect(grants).toEqual([])
    await db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-FORWARD-20261216.sql'))
    expect((await decisao()).decisao).toBe('APLICADO_OK')
  })

  it('ROLLBACK restaura o estado do backup e volta a PRONTO', async () => {
    await db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-ROLLBACK-20261216.sql'))
    const v = await decisao()
    expect(v.decisao).toBe('PRONTO_PARA_FORWARD')
    expect(v.constraint_aceita_extrajudicial).toBe(false)
    expect(v.rpc_aceita_extrajudicial).toBe(true)
    await db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-ROLLBACK-20261216.sql'))
    expect((await decisao()).decisao).toBe('PRONTO_PARA_FORWARD')
  })

  it('FORWARD de novo aceita extrajudicial; ROLLBACK aborta com dado lançado', async () => {
    await db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-FORWARD-20261216.sql'))
    await db.query(
      `insert into public.contract_expenses (type) values ('extrajudicial')`)
    await expect(
      db.exec(lerSql('SQL-DESPESA-EXTRAJUDICIAL-ROLLBACK-20261216.sql'))
    ).rejects.toThrow(/já há 1 despesa/)
    // O aborto encerra a transação no editor; no PGlite, fecha explicitamente.
    await db.exec('rollback')
    expect((await decisao()).decisao).toBe('APLICADO_OK')
  })
})

describe('despesa em contrato quitado — trava viva de status', () => {
  const ler = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const verify = ler('SQL-DESPESA-CONTRATO-QUITADO-VERIFY-20261217.sql')
  const fwd = ler('SQL-DESPESA-CONTRATO-QUITADO-FORWARD-20261217.sql')
  const rollback = ler('SQL-DESPESA-CONTRATO-QUITADO-ROLLBACK-20261217.sql')
  const forwardOriginal = ler('SQL-DESPESAS-FINANCIADAS-FORWARD-20261216.sql')

  it('trio com decisão única, backup revogado e marcador transacional estreito', () => {
    expect(verify).toContain('PRONTO_PARA_FORWARD')
    expect(verify).toContain('APLICADO_OK')
    expect(verify).toContain('contratos_quitados_por_ambiente')
    expect(verify).not.toMatch(/^\s*(insert|update|delete|create|drop|alter|grant|revoke)\b/im)
    expect(fwd).toContain('_backup_despesa_contrato_quitado_20261217')
    expect(fwd).toContain('revoke all on table public._backup_despesa_contrato_quitado_20261217')
    expect(fwd).toContain('app.despesa_financiada_reabertura')
    expect(fwd).toContain('reabertura_despesa_quitado')
    expect(fwd).toContain("e.status = ''aguardando_reembolso''")
    expect(fwd).toContain('coalesce(i."amountPaid", 0) = 0')
    expect(rollback).toContain('_backup_despesa_contrato_quitado_20261217')
    expect(rollback).toContain('reabertura_despesa_quitado')
    // Reaplicar o FORWARD original não pode regredir a RPC sem o marcador.
    expect(forwardOriginal).toContain('app.despesa_financiada_reabertura')
    expect(forwardOriginal).toContain('despesa-contrato-quitado-20261217')
    expect(forwardOriginal).toContain('reabertura_despesa_quitado')
  })
})

describe.skipIf(!PGliteCtor)('correção contrato quitado — SQL trio (PGlite)', () => {
  let db: any
  const org = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
  const lerSql = (nome: string) =>
    readFileSync(join(process.cwd(), 'docs', nome), 'utf8')
  const decisao = async () => {
    const resultados = await db.exec(
      lerSql('SQL-DESPESA-CONTRATO-QUITADO-VERIFY-20261217.sql'))
    return resultados[resultados.length - 1].rows[0]
  }
  const lancar = (contrato: number, chave: string) => db.query(
    `select public.app_lancar_despesa_financiada(
       $1, 'extrajudicial', 'Cartório de Notas', 48.54,
       date '2026-12-17', date '2026-12-17', 'escritorio',
       null, null, null, null, 2, $2, 'test', $3::uuid) as resultado`,
    [contrato, chave, org])

  beforeAll(async () => {
    db = await PGliteCtor.create()
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create table public.contracts (
        id bigint primary key,
        environment text not null,
        organization_id uuid not null,
        status text,
        "isFinanced" boolean not null default false,
        financed_by text,
        updated_at timestamptz,
        updated_by bigint
      );
      create table public.contract_expenses (
        id bigint generated by default as identity primary key,
        contract_id bigint not null,
        environment text not null,
        organization_id uuid not null,
        type text not null,
        description text not null,
        amount numeric not null,
        status text not null default 'aguardando_reembolso',
        installment_id bigint
      );
      create table public.installments (
        id bigint generated by default as identity primary key,
        contract_id bigint not null,
        "installmentNumber" int not null,
        amount numeric not null,
        "amountPaid" numeric not null default 0,
        status text not null,
        environment text not null,
        organization_id uuid not null,
        kind text,
        gps_guide_id bigint,
        expense_id bigint
      );
      create table public.contract_gps_events (
        id bigint generated by default as identity primary key,
        contract_id bigint not null,
        environment text not null,
        organization_id uuid not null,
        type text not null,
        metadata jsonb not null default '{}'::jsonb
      );
      create or replace function public.fn_protect_contracts_status()
      returns trigger language plpgsql as $fn$
      declare
        v_old text := lower(btrim(coalesce(old.status, '')));
        v_new text := lower(btrim(coalesce(new.status, '')));
      begin
        if v_new in ('cancelado', 'cancelada') then
          return new;
        end if;
        if v_old = 'quitado' and v_new <> 'quitado' then
          raise exception 'Não é possível reabrir um contrato quitado.';
        end if;
        if v_old in ('cancelado', 'cancelada')
           and v_new not in ('cancelado', 'cancelada') then
          raise exception 'Não é possível alterar um contrato cancelado.';
        end if;
        return new;
      end;
      $fn$;
      create trigger trg_protect_contracts_status
        before update of status on public.contracts
        for each row execute function public.fn_protect_contracts_status();
      create or replace function public.app_lancar_despesa_financiada(
        p_contract_id bigint, p_type text, p_description text, p_amount numeric,
        p_advanced_date date, p_due_date date, p_advanced_by text,
        p_advanced_by_name text, p_receipt_file text, p_receipt_file_id text,
        p_notes text, p_user_id bigint, p_idempotency_key text,
        p_environment text, p_organization_id uuid)
      returns jsonb language plpgsql security definer
      set search_path to 'public', 'extensions' as $fn$
      declare
        v_contract record;
        v_expense_id bigint;
        v_installment_id bigint;
        v_number int;
        v_financed_by text := 'Escritório — adianta despesas';
      begin
        select * into v_contract from public.contracts
         where id = p_contract_id and environment = p_environment
           and organization_id = p_organization_id for update;
        if not found then
          return jsonb_build_object('success', false);
        end if;
        if v_contract.status = 'Cancelado' then
          return jsonb_build_object('success', false);
        end if;
        insert into public.contract_expenses (
          contract_id, environment, organization_id, type, description,
          amount, status)
        values (p_contract_id, p_environment, p_organization_id, p_type,
          btrim(p_description), p_amount, 'aguardando_reembolso')
        returning id into v_expense_id;
        select coalesce(max("installmentNumber"), 0) + 1 into v_number
          from public.installments
         where contract_id = p_contract_id and environment = p_environment
           and organization_id = p_organization_id;
        insert into public.installments (
          contract_id, "installmentNumber", amount, "amountPaid", status,
          environment, organization_id, kind, gps_guide_id, expense_id)
        values (p_contract_id, v_number, p_amount, 0, 'Aberto',
          p_environment, p_organization_id, 'gps_reembolso', null,
          v_expense_id)
        returning id into v_installment_id;
        update public.contract_expenses
           set installment_id = v_installment_id
         where id = v_expense_id;
        update public.contracts set
          "isFinanced" = true,
          financed_by = coalesce(
            nullif(btrim(coalesce(financed_by, '')), ''), v_financed_by),
          status = case when status = 'Quitado' then 'Aberto' else status end
         where id = p_contract_id and environment = p_environment
           and organization_id = p_organization_id;
        insert into public.contract_gps_events (
          contract_id, environment, organization_id, type, metadata)
        values (p_contract_id, p_environment, p_organization_id,
          'despesa_financiada',
          jsonb_build_object('expense_id', v_expense_id,
            'installment_id', v_installment_id,
            'advanced_by', p_advanced_by));
        return jsonb_build_object('success', true,
          'expense_id', v_expense_id,
          'installment_id', v_installment_id);
      end;
      $fn$;
      insert into public.contracts
        (id, environment, organization_id, status)
      values
        (144, 'test', '${org}', 'Quitado'),
        (145, 'test', '${org}', 'Quitado'),
        (146, 'test', '${org}', 'Quitado');
      insert into public.installments (
        contract_id, "installmentNumber", amount, "amountPaid", status,
        environment, organization_id, kind)
      values
        (144, 1, 3000, 3000, 'Quitado', 'test', '${org}', 'honorarios'),
        (145, 1, 1000, 1000, 'Quitado', 'test', '${org}', 'honorarios'),
        (146, 1, 1000, 1000, 'Quitado', 'test', '${org}', 'honorarios');
    `)
  })
  afterAll(async () => {
    await db?.close()
  })

  it('fixture reproduz P0001 e VERIFY diz PRONTO_PARA_FORWARD', async () => {
    await expect(lancar(144, 'antes')).rejects.toThrow(
      /Não é possível reabrir um contrato quitado/)
    const v = await decisao()
    expect(v.decisao).toBe('PRONTO_PARA_FORWARD')
    expect(v.guardas_total).toBe(1)
    expect(v.rpc_corrigida).toBe(false)
    // A tentativa abortada não deixou despesa/parcela para trás.
    const restos = (await db.query(
      `select (select count(*)::int from public.contract_expenses) as despesas,
              (select count(*)::int from public.installments
                where expense_id is not null) as parcelas`)).rows[0]
    expect(restos).toEqual({ despesas: 0, parcelas: 0 })
  })

  it('FORWARD permite só a parcela de reembolso e não toca a paga', async () => {
    await db.exec(lerSql('SQL-DESPESA-CONTRATO-QUITADO-FORWARD-20261217.sql'))
    expect((await decisao()).decisao).toBe('APLICADO_OK')
    const backup = (await db.query(
      `select tipo, count(*)::int as qtd
         from public._backup_despesa_contrato_quitado_20261217
        group by tipo order by tipo`)).rows
    expect(backup).toEqual([
      { tipo: 'gatilho', qtd: 1 },
      { tipo: 'rpc', qtd: 1 },
      { tipo: 'trava', qtd: 1 },
    ])
    const grants = (await db.query(
      `select grantee, privilege_type
         from information_schema.role_table_grants
        where table_schema = 'public'
          and table_name = '_backup_despesa_contrato_quitado_20261217'
          and grantee in ('anon', 'authenticated')`)).rows
    expect(grants).toEqual([])

    const resultado = (await lancar(144, 'depois')).rows[0].resultado
    expect(resultado.success).toBe(true)
    const contrato = (await db.query(
      `select status, "isFinanced" as financiado, financed_by
         from public.contracts where id = 144`)).rows[0]
    expect(contrato.status).toBe('Aberto')
    expect(contrato.financiado).toBe(true)
    const parcelas = (await db.query(
      `select "installmentNumber" as numero, amount::float8 as valor,
              "amountPaid"::float8 as pago, status, kind, expense_id
         from public.installments
        where contract_id = 144
        order by "installmentNumber"`)).rows
    expect(parcelas).toHaveLength(2)
    expect(parcelas[0]).toMatchObject({
      numero: 1, valor: 3000, pago: 3000, status: 'Quitado',
      kind: 'honorarios', expense_id: null,
    })
    expect(parcelas[1]).toMatchObject({
      numero: 2, valor: 48.54, pago: 0, status: 'Aberto',
      kind: 'gps_reembolso',
    })
    expect(parcelas[1].expense_id).not.toBeNull()
    const evento = (await db.query(
      `select metadata ->> 'reabertura_despesa_quitado' as reabriu
         from public.contract_gps_events where contract_id = 144`)).rows[0]
    expect(evento.reabriu).toBe('true')

    // Idempotente: reaplicar não duplica marcador nem quebra a RPC.
    await db.exec(lerSql('SQL-DESPESA-CONTRATO-QUITADO-FORWARD-20261217.sql'))
    expect((await decisao()).decisao).toBe('APLICADO_OK')
  })

  it('reabrir direto ou com marcador forjado continua barrado', async () => {
    await expect(db.query(
      `update public.contracts set status = 'Aberto' where id = 145`
    )).rejects.toThrow(/Não é possível reabrir um contrato quitado/)
    await db.query(
      `select set_config('app.despesa_financiada_reabertura',
         'test|${org}|146|999999|999999', false)`)
    await expect(db.query(
      `update public.contracts
          set status = 'Aberto', "isFinanced" = true
        where id = 146`
    )).rejects.toThrow(/Não é possível reabrir um contrato quitado/)
    await db.query(
      `select set_config('app.despesa_financiada_reabertura', '', false)`)
  })

  it('ROLLBACK aborta depois do uso e restaura quando o uso é removido', async () => {
    await expect(
      db.exec(lerSql('SQL-DESPESA-CONTRATO-QUITADO-ROLLBACK-20261217.sql'))
    ).rejects.toThrow(/já foi usada 1 vez/)
    await db.exec('rollback')
    expect((await decisao()).decisao).toBe('APLICADO_OK')
    await db.query(`delete from public.contract_gps_events where contract_id = 144`)
    await db.exec(lerSql('SQL-DESPESA-CONTRATO-QUITADO-ROLLBACK-20261217.sql'))
    expect((await decisao()).decisao).toBe('PRONTO_PARA_FORWARD')
    await expect(db.query(
      `update public.contracts set status = 'Aberto' where id = 145`
    )).rejects.toThrow(/Não é possível reabrir um contrato quitado/)
    await db.exec(lerSql('SQL-DESPESA-CONTRATO-QUITADO-ROLLBACK-20261217.sql'))
    expect((await decisao()).decisao).toBe('PRONTO_PARA_FORWARD')
  })
})
