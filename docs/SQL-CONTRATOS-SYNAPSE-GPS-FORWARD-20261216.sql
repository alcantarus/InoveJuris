-- ============================================================================
-- CONTRATOS SYNAPSE + GPS PLUS — FORWARD (16/12/2026)
-- Mockup aprovado por Al (ipis literis). Decisões padrão registradas:
--   * pró-bono pode coexistir com GPS adiantada, sem honorários;
--   * editar o caso não toca parcela paga (imutável, trava do Lote 4 mantida);
--   * cancelar barrado com pagamento OU GPS adiantada em aberto (trava forte
--     existente preservada e ampliada, nunca afrouxada);
--   * excedente de GPS sem comissão; comissão só sobre honorários, base
--     digitada podendo ficar abaixo do contrato, override opcional;
--   * SEM conta/saldo de cliente e SEM integração de saída com o Fluxo de
--     Caixa (a saída da GPS é lançamento manual); o reembolso recebido entra
--     pela parcela de reembolso GPS, em categoria própria quando existir.
-- Pré-requisitos: Fase 2 Lotes 2, 2B e 4 (app_idempotency_keys,
-- app_receber_parcela_v2, app_estornar_pagamento_v2, app_salvar_contrato_v2,
-- app_cancelar_contrato_v2, _app_scope_error). Guardas abortam se faltar.
-- Transação única. Backup das tabelas tocadas em *_bkp_contratos_gps_20261216
-- (criado só na primeira execução, para o rollback não apagar o original).
-- Não concede acesso a ninguém além de authenticated via RLS/RPC escopada.
-- ============================================================================
begin;

do $$
declare v_faltando text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null then
    raise exception 'Abortado: helper _tenant_claim_organization_id ausente.'; end if;
  if to_regprocedure('public._rls_environment()') is null then
    raise exception 'Abortado: helper _rls_environment ausente.'; end if;
  if to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper user_can(text) ausente.'; end if;
  if to_regprocedure('public._app_scope_error(text,uuid,text)') is null then
    raise exception 'Abortado: _app_scope_error ausente — rode a Fase 2 Lote 4 antes.'; end if;
  if to_regclass('public.app_idempotency_keys') is null then
    raise exception 'Abortado: app_idempotency_keys ausente — rode a Fase 2 Lote 2 antes.'; end if;
  if exists (select 1 from unnest(array['contracts.read','contracts.create','contracts.update','receivables.update']) s
              where not exists (select 1 from public.permissions p where p.slug = s)) then
    raise exception 'Abortado: slug de Contratos/Recebíveis ausente em permissions.'; end if;
  select string_agg(tabela || '.' || coluna, ', ') into v_faltando
    from (values
      ('contracts','id'),('contracts','environment'),('contracts','organization_id'),
      ('contracts','contractSigned'),('contracts','proxySigned'),
      ('contracts','inssDeferred'),('contracts','base_comissao'),
      ('installments','id'),('installments','contract_id'),('installments','kind'),
      ('payments','installment_id'),('payments','amount')
    ) as req(tabela, coluna)
   where not exists (select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna)
     and not (req.tabela = 'installments' and req.coluna = 'kind');
  if v_faltando is not null then
    raise exception 'Abortado: colunas ausentes: %', v_faltando; end if;
end $$;

-- Backup (só na primeira vez) ---------------------------------------------
do $$
begin
  if to_regclass('public.contracts_bkp_contratos_gps_20261216') is null then
    create table public.contracts_bkp_contratos_gps_20261216 as
      select * from public.contracts;
    revoke all on table public.contracts_bkp_contratos_gps_20261216 from anon, authenticated;
  end if;
  if to_regclass('public.installments_bkp_contratos_gps_20261216') is null then
    create table public.installments_bkp_contratos_gps_20261216 as
      select * from public.installments;
    revoke all on table public.installments_bkp_contratos_gps_20261216 from anon, authenticated;
  end if;
end $$;

-- Colunas novas ------------------------------------------------------------
alter table public.contracts
  add column if not exists contract_signed_at date,
  add column if not exists contract_signed_file text,
  add column if not exists proxy_signed_at date,
  add column if not exists proxy_signed_file text,
  add column if not exists inss_deferment_status text,
  add column if not exists inss_deferment_date date,
  add column if not exists financed_by text,
  add column if not exists commission_override_value numeric,
  add column if not exists gps_entity text;

alter table public.installments
  add column if not exists kind text not null default 'honorarios',
  add column if not exists gps_guide_id bigint,
  add column if not exists gps_competence text,
  add column if not exists awaiting_benefit boolean not null default false,
  add column if not exists original_due_date date;

-- Backfill honesto: excedente conhecido vira kind próprio; deferimento
-- legado (inssDeferred) vira status; o resto fica como está.
update public.installments set kind = 'excedente'
 where coalesce(is_excess, false) and kind = 'honorarios';
update public.contracts
   set inss_deferment_status = case when coalesce("inssDeferred", false)
                                    then 'deferido' else 'aguardando' end
 where inss_deferment_status is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contracts_deferment_status_chk') then
    alter table public.contracts add constraint contracts_deferment_status_chk
      check (inss_deferment_status is null or inss_deferment_status in
             ('aguardando','deferido','indeferido','nao_se_aplica'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'installments_kind_chk') then
    alter table public.installments add constraint installments_kind_chk
      check (kind in ('honorarios','gps_reembolso','excedente'));
  end if;
end $$;

-- Tabelas da carteira de GPS ----------------------------------------------
create table if not exists public.contract_gps_guides (
  id bigint generated by default as identity primary key,
  contract_id bigint not null references public.contracts(id),
  environment text not null,
  organization_id uuid not null,
  competence text not null,
  due_date date not null,
  amount numeric not null check (amount > 0),
  paid_amount numeric,
  paid_date date,
  paid_by text check (paid_by is null or paid_by in ('escritorio','cliente')),
  status text not null default 'a_pagar'
    check (status in ('a_pagar','paga_escritorio','aguardando_beneficio',
                      'reembolsada','paga_cliente','cancelada')),
  guide_file text,
  receipt_file text,
  installment_id bigint references public.installments(id),
  reimbursed_amount numeric not null default 0,
  notes text,
  created_by bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contract_gps_guides_scope_idx
  on public.contract_gps_guides (environment, organization_id, contract_id, due_date);

create table if not exists public.contract_gps_movements (
  id bigint generated by default as identity primary key,
  guide_id bigint references public.contract_gps_guides(id),
  contract_id bigint not null references public.contracts(id),
  environment text not null,
  organization_id uuid not null,
  type text not null,
  amount numeric not null default 0,
  event_date date,
  description text,
  installment_id bigint,
  payment_id bigint,
  created_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists contract_gps_movements_scope_idx
  on public.contract_gps_movements (environment, organization_id, contract_id, created_at);

create table if not exists public.contract_gps_events (
  id bigint generated by default as identity primary key,
  contract_id bigint not null references public.contracts(id),
  environment text not null,
  organization_id uuid not null,
  type text not null,
  description text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_by bigint,
  created_at timestamptz not null default now()
);
create index if not exists contract_gps_events_scope_idx
  on public.contract_gps_events (environment, organization_id, contract_id, created_at);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'installments_gps_guide_fk') then
    alter table public.installments add constraint installments_gps_guide_fk
      foreign key (gps_guide_id) references public.contract_gps_guides(id);
  end if;
end $$;

-- RLS escopada (environment + organization + permissão de Contratos) -------
alter table public.contract_gps_guides enable row level security;
alter table public.contract_gps_movements enable row level security;
alter table public.contract_gps_events enable row level security;

do $$
declare t text;
begin
  foreach t in array array['contract_gps_guides','contract_gps_movements','contract_gps_events'] loop
    execute format('drop policy if exists "contratos gps %s select" on public.%I', t, t);
    execute format($p$create policy "contratos gps %s select" on public.%I
      for select to authenticated
      using (organization_id = public._tenant_claim_organization_id()
             and environment = public._rls_environment()
             and public.user_can('contracts.read'))$p$, t, t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

-- Sincroniza a guia quando a parcela de reembolso recebe/estorna ----------
-- (cobre app_receber_parcela_v2 e app_estornar_pagamento_v2 sem reescrevê-los
--  além do indispensável; excedente nunca conta como reembolso.)
create or replace function public._gps_sync_guide_from_installment()
returns trigger language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_guide record; v_reimbursed numeric;
begin
  if new.gps_guide_id is null or coalesce(new.kind,'honorarios') <> 'gps_reembolso' then
    return new;
  end if;
  select * into v_guide from public.contract_gps_guides
   where id = new.gps_guide_id
     and environment = new.environment and organization_id = new.organization_id
   for update;
  if not found then return new; end if;
  select coalesce(sum(least(coalesce("amountPaid",0), coalesce(amount,0))),0)
    into v_reimbursed
    from public.installments
   where gps_guide_id = v_guide.id and kind = 'gps_reembolso'
     and environment = new.environment and organization_id = new.organization_id
     and status not in ('Reabsorvida','Cancelada');
  update public.contract_gps_guides set
    reimbursed_amount = v_reimbursed,
    status = case
      when v_reimbursed >= coalesce(paid_amount, amount) - 0.005 then 'reembolsada'
      when status = 'reembolsada' then 'paga_escritorio'
      else status end,
    updated_at = now()
   where id = v_guide.id;
  return new;
end $fn$;
revoke all on function public._gps_sync_guide_from_installment() from public, anon, authenticated;

drop trigger if exists trg_gps_sync_guide on public.installments;
create trigger trg_gps_sync_guide
  after insert or update of "amountPaid", status on public.installments
  for each row execute function public._gps_sync_guide_from_installment();

-- Lançar GPS: guia + (parcela de reembolso, se escritório adiantou) +
-- movimento + evento, numa gravação só, idempotente. SEM saída no Fluxo
-- de Caixa (lançamento manual de Al) e sem conta/saldo de cliente.
create or replace function public.app_lancar_gps_v1(
  p_contract_id bigint, p_competence text, p_due_date date, p_amount numeric,
  p_paid_by text, p_paid_date date, p_paid_amount numeric,
  p_guide_file text, p_receipt_file text, p_notes text,
  p_awaiting_benefit boolean, p_user_id bigint, p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_hash text; v_existing record; v_contract record;
  v_guide_id bigint; v_installment_id bigint; v_status text; v_result jsonb;
  v_paid numeric;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key,'') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if coalesce(p_competence,'') !~ '^(0[1-9]|1[0-2])/[0-9]{4}$' then
    return jsonb_build_object('success', false, 'error', 'Informe a competência no formato MM/AAAA.'); end if;
  if p_due_date is null or coalesce(p_amount,0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe vencimento e valor da guia.'); end if;
  if p_paid_by not in ('escritorio','cliente') then
    return jsonb_build_object('success', false, 'error', 'Informe quem pagou a guia.'); end if;

  v_hash := md5(concat_ws('|', p_contract_id, p_competence, p_due_date, p_amount,
                          p_paid_by, p_paid_date, p_paid_amount));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|lancar_gps|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment and organization_id = p_organization_id
     and operation = 'lancar_gps' and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;
  if v_contract.status = 'Cancelado' then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não recebe GPS.'); end if;

  v_paid := case when p_paid_date is null then null else coalesce(p_paid_amount, p_amount) end;
  v_status := case
    when p_paid_date is null then 'a_pagar'
    when p_paid_by = 'cliente' then 'paga_cliente'
    when coalesce(p_awaiting_benefit,false) then 'aguardando_beneficio'
    else 'paga_escritorio' end;

  insert into public.contract_gps_guides (
    contract_id, environment, organization_id, competence, due_date, amount,
    paid_amount, paid_date, paid_by, status, guide_file, receipt_file, notes, created_by)
  values (
    p_contract_id, p_environment, p_organization_id, p_competence, p_due_date,
    p_amount, v_paid, p_paid_date, case when p_paid_date is null then null else p_paid_by end,
    v_status, nullif(btrim(coalesce(p_guide_file,'')),''),
    nullif(btrim(coalesce(p_receipt_file,'')),''), nullif(btrim(coalesce(p_notes,'')),''), p_user_id)
  returning id into v_guide_id;

  -- Escritório adiantou: nasce a parcela de reembolso GPS (sem comissão).
  if p_paid_date is not null and p_paid_by = 'escritorio' then
    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", original_due_date, amount,
      "amountPaid", status, environment, organization_id, kind, gps_guide_id,
      gps_competence, awaiting_benefit, type)
    values (
      p_contract_id,
      (select coalesce(max("installmentNumber"),0) + 1 from public.installments
        where contract_id = p_contract_id and environment = p_environment
          and organization_id = p_organization_id),
      p_due_date, p_due_date, v_paid, 0, 'Aberto', p_environment, p_organization_id,
      'gps_reembolso', v_guide_id, p_competence, coalesce(p_awaiting_benefit,false), 'income')
    returning id into v_installment_id;
    update public.contract_gps_guides set installment_id = v_installment_id, updated_at = now()
     where id = v_guide_id;
    -- Financiado pelo escritório passa a ser verdade do caso.
    update public.contracts set "isFinanced" = true,
      financed_by = coalesce(financed_by, 'Escritório — adianta a GPS')
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id;
  end if;

  insert into public.contract_gps_movements (
    guide_id, contract_id, environment, organization_id, type, amount,
    event_date, description, installment_id, created_by)
  values (v_guide_id, p_contract_id, p_environment, p_organization_id,
    case when v_status = 'a_pagar' then 'guia_cadastrada'
         when p_paid_by = 'cliente' then 'guia_paga_cliente'
         else 'gps_adiantada' end,
    coalesce(v_paid, p_amount), coalesce(p_paid_date, p_due_date),
    'GPS competência ' || p_competence || ' — ' || v_status,
    v_installment_id, p_user_id);

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'gps',
    case when v_installment_id is not null
         then 'GPS adiantada pelo escritório (competência ' || p_competence ||
              '): nasceu a parcela de reembolso GPS.'
         else 'Guia de GPS registrada (competência ' || p_competence || ').' end,
    jsonb_build_object('guide_id', v_guide_id, 'installment_id', v_installment_id,
                       'competence', p_competence, 'status', v_status),
    p_user_id);

  v_result := jsonb_build_object('success', true, 'guide_id', v_guide_id,
    'installment_id', v_installment_id, 'status', v_status, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'lancar_gps',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Pagar guia a pagar: escritório adianta (nasce reembolso) ou cliente paga.
create or replace function public.app_pagar_guia_gps_v1(
  p_guide_id bigint, p_paid_by text, p_paid_date date, p_paid_amount numeric,
  p_receipt_file text, p_user_id bigint, p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_hash text; v_existing record; v_guide record;
  v_installment_id bigint; v_status text; v_result jsonb; v_awaiting boolean;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key,'') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_paid_by not in ('escritorio','cliente') or p_paid_date is null
     or coalesce(p_paid_amount,0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe quem pagou, data e valor.'); end if;

  v_hash := md5(concat_ws('|', p_guide_id, p_paid_by, p_paid_date, p_paid_amount));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|pagar_guia_gps|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment and organization_id = p_organization_id
     and operation = 'pagar_guia_gps' and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  select * into v_guide from public.contract_gps_guides
   where id = p_guide_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Guia não encontrada neste ambiente/organização.'); end if;
  if v_guide.status <> 'a_pagar' then
    return jsonb_build_object('success', false, 'error', 'Esta guia já foi baixada.'); end if;
  if exists (select 1 from public.contracts where id = v_guide.contract_id
              and environment = p_environment and organization_id = p_organization_id
              and status = 'Cancelado') then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não recebe GPS.'); end if;

  select coalesce(inss_deferment_status,'aguardando') = 'aguardando' into v_awaiting
    from public.contracts where id = v_guide.contract_id
     and environment = p_environment and organization_id = p_organization_id;
  v_status := case when p_paid_by = 'cliente' then 'paga_cliente'
                   when coalesce(v_awaiting,false) then 'aguardando_beneficio'
                   else 'paga_escritorio' end;

  if p_paid_by = 'escritorio' then
    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", original_due_date, amount,
      "amountPaid", status, environment, organization_id, kind, gps_guide_id,
      gps_competence, awaiting_benefit, type)
    values (
      v_guide.contract_id,
      (select coalesce(max("installmentNumber"),0) + 1 from public.installments
        where contract_id = v_guide.contract_id and environment = p_environment
          and organization_id = p_organization_id),
      v_guide.due_date, v_guide.due_date, p_paid_amount, 0, 'Aberto',
      p_environment, p_organization_id, 'gps_reembolso', v_guide.id,
      v_guide.competence, coalesce(v_awaiting,false), 'income')
    returning id into v_installment_id;
  end if;

  update public.contract_gps_guides set
    status = v_status, paid_by = p_paid_by, paid_date = p_paid_date,
    paid_amount = p_paid_amount, installment_id = v_installment_id,
    receipt_file = coalesce(nullif(btrim(coalesce(p_receipt_file,'')),''), receipt_file),
    updated_at = now()
   where id = v_guide.id;

  insert into public.contract_gps_movements (
    guide_id, contract_id, environment, organization_id, type, amount,
    event_date, description, installment_id, created_by)
  values (v_guide.id, v_guide.contract_id, p_environment, p_organization_id,
    case when p_paid_by = 'cliente' then 'guia_paga_cliente' else 'gps_adiantada' end,
    p_paid_amount, p_paid_date,
    'Guia competência ' || v_guide.competence || ' paga por ' || p_paid_by,
    v_installment_id, p_user_id);

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (v_guide.contract_id, p_environment, p_organization_id, 'gps',
    case when v_installment_id is not null
         then 'Guia de GPS paga pelo escritório (competência ' || v_guide.competence ||
              '): nasceu a parcela de reembolso GPS.'
         else 'Guia de GPS paga pelo cliente (competência ' || v_guide.competence || ').' end,
    jsonb_build_object('guide_id', v_guide.id, 'installment_id', v_installment_id),
    p_user_id);

  v_result := jsonb_build_object('success', true, 'guide_id', v_guide.id,
    'installment_id', v_installment_id, 'status', v_status, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'pagar_guia_gps',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Deferimento: registra status/data/NB/requerimento e libera de uma vez as
-- parcelas de reembolso GPS que aguardavam o benefício.
create or replace function public.app_registrar_deferimento_v1(
  p_contract_id bigint, p_status text, p_date date, p_nb text, p_protocol text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_liberadas int := 0;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if p_status not in ('aguardando','deferido','indeferido','nao_se_aplica') then
    return jsonb_build_object('success', false, 'error', 'Situação de deferimento inválida.'); end if;
  perform 1 from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;

  update public.contracts set
    inss_deferment_status = p_status,
    inss_deferment_date = p_date,
    "inssDeferred" = (p_status = 'deferido'),
    "inssNB" = coalesce(nullif(btrim(coalesce(p_nb,'')),''), "inssNB"),
    "inssProtocol" = coalesce(nullif(btrim(coalesce(p_protocol,'')),''), "inssProtocol"),
    updated_by = p_user_id
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;

  if p_status = 'deferido' then
    update public.installments set
      awaiting_benefit = false,
      "dueDate" = greatest("dueDate"::date, coalesce(p_date, current_date)),
      status = case when status = 'Prorrogada' then 'Aberto' else status end
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and kind = 'gps_reembolso' and coalesce(awaiting_benefit,false)
       and status not in ('Quitado','Cancelada','Reabsorvida');
    get diagnostics v_liberadas = row_count;
    update public.contract_gps_guides set status = 'paga_escritorio', updated_at = now()
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id and status = 'aguardando_beneficio';
  end if;

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'deferimento',
    'Deferimento do INSS: ' || p_status ||
      case when p_date is not null then ' em ' || to_char(p_date,'DD/MM/YYYY') else '' end ||
      case when v_liberadas > 0 then ' — ' || v_liberadas ||
           ' parcela(s) de reembolso GPS liberada(s).' else '.' end,
    jsonb_build_object('status', p_status, 'date', p_date, 'liberadas', v_liberadas),
    p_user_id);

  return jsonb_build_object('success', true, 'status', p_status,
                            'gps_liberadas', v_liberadas, 'replayed', false);
end $fn$;

-- Assinatura de contrato/procuração com data e arquivo do Acervo.
create or replace function public.app_registrar_assinatura_v1(
  p_contract_id bigint, p_kind text, p_signed boolean, p_date date, p_file text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if p_kind not in ('contrato','procuracao') then
    return jsonb_build_object('success', false, 'error', 'Tipo de assinatura inválido.'); end if;
  perform 1 from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;

  if p_kind = 'contrato' then
    update public.contracts set
      "contractSigned" = p_signed,
      contract_signed_at = case when p_signed then p_date else null end,
      contract_signed_file = case when p_signed
        then nullif(btrim(coalesce(p_file,'')),'') else null end,
      updated_by = p_user_id
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id;
  else
    update public.contracts set
      "proxySigned" = p_signed,
      proxy_signed_at = case when p_signed then p_date else null end,
      proxy_signed_file = case when p_signed
        then nullif(btrim(coalesce(p_file,'')),'') else null end,
      updated_by = p_user_id
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id;
  end if;

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'assinatura',
    (case when p_kind = 'contrato' then 'Contrato de honorários' else 'Procuração' end) ||
    case when p_signed then ' assinado' ||
           case when p_date is not null then ' em ' || to_char(p_date,'DD/MM/YYYY') else '' end || '.'
         else ' marcado como ainda não assinado.' end,
    jsonb_build_object('kind', p_kind, 'signed', p_signed, 'date', p_date, 'file', p_file),
    p_user_id);

  return jsonb_build_object('success', true, 'kind', p_kind,
                            'signed', p_signed, 'replayed', false);
end $fn$;

-- Prorrogar / ajustar previsão: guarda vencimento original e motivo.
-- Parcela paga não prorroga; prorrogada não conta como atrasada na tela.
create or replace function public.app_prorrogar_parcela_v1(
  p_installment_id bigint, p_new_due_date date, p_reason text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_inst record;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if p_new_due_date is null or coalesce(btrim(p_reason),'') = '' then
    return jsonb_build_object('success', false, 'error', 'Informe a nova data e o motivo.'); end if;
  select * into v_inst from public.installments
   where id = p_installment_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Parcela não encontrada neste ambiente/organização.'); end if;
  if v_inst.status in ('Quitado','Cancelada','Reabsorvida')
     or coalesce(v_inst."amountPaid",0) >= coalesce(v_inst.amount,0) - 0.005 then
    return jsonb_build_object('success', false, 'error', 'Parcela paga é imutável e não prorroga.'); end if;
  if exists (select 1 from public.contracts where id = v_inst.contract_id
              and environment = p_environment and organization_id = p_organization_id
              and status = 'Cancelado') then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não prorroga parcela.'); end if;

  update public.installments set
    original_due_date = coalesce(original_due_date, "dueDate"::date),
    "dueDate" = p_new_due_date,
    status = 'Prorrogada',
    updated_by = p_user_id
   where id = p_installment_id and environment = p_environment
     and organization_id = p_organization_id;

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (v_inst.contract_id, p_environment, p_organization_id, 'prorrogacao',
    'Previsão ajustada para ' || to_char(p_new_due_date,'DD/MM/YYYY') ||
      ' — ' || btrim(p_reason),
    jsonb_build_object('installment_id', p_installment_id,
                       'de', v_inst."dueDate", 'para', p_new_due_date),
    p_user_id);

  return jsonb_build_object('success', true, 'installment_id', p_installment_id,
                            'new_due_date', p_new_due_date, 'replayed', false);
end $fn$;

-- Salvar contrato (substitui a do Lote 4 mantendo todas as travas):
-- + colunas novas, kind/GPS nas parcelas, pró-bono sem parcelas de
-- honorários (GPS coexiste), override de comissão, totais só de honorários
-- (GPS é parcela própria), exclusão só de honorário aberto fora do desenho.
create or replace function public.app_salvar_contrato_v2(
  p_contract_id bigint, p_contract jsonb, p_installments jsonb,
  p_disease_ids bigint[], p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_hash text; v_existing record;
  v_contract public.contracts%rowtype;
  v_inst jsonb; v_row public.installments%rowtype;
  v_contract_id bigint; v_received numeric := 0; v_result jsonb;
  v_payload_ids bigint[] := '{}';
begin
  v_err := public._app_scope_error(p_environment, p_organization_id,
    case when p_contract_id is null then 'contracts.create' else 'contracts.update' end);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_contract is null or coalesce((p_contract->>'client_id')::bigint, 0) = 0 then
    return jsonb_build_object('success', false, 'error', 'Selecione um cliente.'); end if;
  if p_installments is null or jsonb_typeof(p_installments) <> 'array'
     or (jsonb_array_length(p_installments) = 0
         and not coalesce((p_contract->>'isProBono')::boolean, false)) then
    return jsonb_build_object('success', false, 'error', 'Contrato sem parcelas. Nada foi gravado.'); end if;

  for v_inst in select * from jsonb_array_elements(p_installments) loop
    if coalesce((v_inst->>'amount')::numeric, -1) < 0
       or coalesce(v_inst->>'dueDate', '') = '' then
      return jsonb_build_object('success', false,
        'error', 'Parcela inválida (valor ou vencimento). Nada foi gravado.');
    end if;
    if coalesce(v_inst->>'kind','honorarios') not in ('honorarios','gps_reembolso','excedente') then
      return jsonb_build_object('success', false, 'error', 'Tipo de parcela inválido. Nada foi gravado.');
    end if;
    if v_inst->>'id' is not null then
      v_payload_ids := v_payload_ids || (v_inst->>'id')::bigint;
    end if;
  end loop;

  v_hash := md5(p_contract::text || '|' || p_installments::text || '|'
                || coalesce(p_disease_ids::text, ''));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|salvar_contrato|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment and organization_id = p_organization_id
     and operation = 'salvar_contrato' and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra o contrato e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  v_contract := jsonb_populate_record(null::public.contracts, p_contract);
  -- Comissão nasce no banco: override digitado manda; senão base digitada × %.
  -- Pró-bono e GPS nunca geram comissão.
  v_contract."commissionValue" := case
    when coalesce(v_contract."isProBono", false) or v_contract.indicator_id is null then 0
    when v_contract.commission_override_value is not null
      then round(v_contract.commission_override_value, 2)
    else round(coalesce(v_contract.base_comissao,0)
               * coalesce(v_contract."commissionPercent",0) / 100.0, 2) end;
  v_contract.environment := p_environment;
  v_contract.organization_id := p_organization_id;
  if v_contract.inss_deferment_status is null then
    v_contract.inss_deferment_status := case when coalesce(v_contract."inssDeferred",false)
                                             then 'deferido' else 'aguardando' end;
  end if;
  v_contract."inssDeferred" := (v_contract.inss_deferment_status = 'deferido');

  if p_contract_id is null then
    v_contract.id := null;
    select coalesce(sum(coalesce((x->>'amountPaid')::numeric,0)),0) into v_received
      from jsonb_array_elements(p_installments) x
     where coalesce(x->>'kind','honorarios') = 'honorarios';
    v_contract."amountReceived" := case when coalesce(v_contract."isProBono",false) then 0 else v_received end;
    v_contract."amountReceivable" := case when coalesce(v_contract."isProBono",false) then 0
      else greatest(coalesce(v_contract."contractValue",0) - v_received, 0) end;
    insert into public.contracts values (v_contract.*) returning id into v_contract_id;
  else
    perform 1 from public.contracts
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id for update;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.');
    end if;
    -- Parcela paga é imutável na edição (trava do Lote 4, sem afrouxar).
    if exists (
      select 1 from public.installments i
       where i.contract_id = p_contract_id
         and i.environment = p_environment and i.organization_id = p_organization_id
         and coalesce(i."amountPaid",0) > 0.005
         and not exists (
           select 1 from jsonb_array_elements(p_installments) x
            where (x->>'id')::bigint = i.id
              and abs(coalesce((x->>'amount')::numeric,0) - i.amount) <= 0.005
              and abs(coalesce((x->>'amountPaid')::numeric,0) - i."amountPaid") <= 0.005
              and (x->>'dueDate')::date = i."dueDate"::date
              and coalesce(x->>'status','') = i.status)
    ) then
      return jsonb_build_object('success', false,
        'error', 'Parcela já paga é imutável na edição. Nada foi gravado.');
    end if;
    v_contract_id := p_contract_id;
    select coalesce(sum("amountPaid"),0) into v_received
      from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce(is_excess,false) = false
       and status not in ('Reabsorvida','Cancelada');
    v_contract."amountReceived" := case when coalesce(v_contract."isProBono",false) then 0 else v_received end;
    v_contract."amountReceivable" := case when coalesce(v_contract."isProBono",false) then 0
      else greatest(coalesce(v_contract."contractValue",0) - v_received, 0) end;
    update public.contracts c set
      client_id = v_contract.client_id, product_id = v_contract.product_id,
      product = v_contract.product, "lawArea" = v_contract."lawArea",
      status = v_contract.status, "launchDate" = v_contract."launchDate",
      "contractDate" = v_contract."contractDate",
      "processNumber" = v_contract."processNumber",
      "contractValue" = v_contract."contractValue",
      base_comissao = v_contract.base_comissao,
      commission_override_value = v_contract.commission_override_value,
      "paymentMethod" = v_contract."paymentMethod",
      "installmentsCount" = v_contract."installmentsCount",
      "isProBono" = v_contract."isProBono", "isFinanced" = v_contract."isFinanced",
      financed_by = v_contract.financed_by,
      "contractSigned" = v_contract."contractSigned",
      contract_signed_at = v_contract.contract_signed_at,
      contract_signed_file = coalesce(v_contract.contract_signed_file, c.contract_signed_file),
      "proxySigned" = v_contract."proxySigned",
      proxy_signed_at = v_contract.proxy_signed_at,
      proxy_signed_file = coalesce(v_contract.proxy_signed_file, c.proxy_signed_file),
      "inssProtocol" = v_contract."inssProtocol", "inssNB" = v_contract."inssNB",
      "gpsGenerated" = v_contract."gpsGenerated",
      gps_generated_status = v_contract.gps_generated_status,
      "gpsPaid" = v_contract."gpsPaid",
      gps_forecast_date = v_contract.gps_forecast_date,
      gps_payment_date = v_contract.gps_payment_date,
      gps_value = v_contract.gps_value, gps_paid_value = v_contract.gps_paid_value,
      gps_entity = v_contract.gps_entity,
      "inssDeferred" = v_contract."inssDeferred",
      inss_deferment_status = v_contract.inss_deferment_status,
      inss_deferment_date = v_contract.inss_deferment_date,
      "childbirthDate" = v_contract."childbirthDate",
      rn_birth_date = v_contract.rn_birth_date, rn_name = v_contract.rn_name,
      rn_sex = v_contract.rn_sex, indicator_id = v_contract.indicator_id,
      lawyer_id = v_contract.lawyer_id,
      "commissionPercent" = v_contract."commissionPercent",
      "commissionValue" = v_contract."commissionValue",
      "amountReceivable" = v_contract."amountReceivable",
      "amountReceived" = v_contract."amountReceived",
      observations = v_contract.observations, updated_by = v_contract.updated_by
     where c.id = p_contract_id and c.environment = p_environment
       and c.organization_id = p_organization_id;
    -- Só honorário aberto fora do novo desenho some; GPS/excedente ficam.
    delete from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce("amountPaid",0) <= 0.005 and status = 'Aberto'
       and not (id = any(v_payload_ids));
  end if;

  for v_inst in select * from jsonb_array_elements(p_installments) loop
    v_row := jsonb_populate_record(null::public.installments, v_inst);
    v_row.contract_id := v_contract_id;
    v_row.environment := p_environment;
    v_row.organization_id := p_organization_id;
    v_row.kind := coalesce(nullif(v_row.kind,''), 'honorarios');
    if v_row.id is not null and p_contract_id is not null then
      update public.installments i set
        "installmentNumber" = v_row."installmentNumber",
        "dueDate" = v_row."dueDate", amount = v_row.amount,
        "amountPaid" = v_row."amountPaid", status = v_row.status,
        interest = v_row.interest, fine = v_row.fine,
        kind = v_row.kind, gps_guide_id = v_row.gps_guide_id,
        gps_competence = v_row.gps_competence,
        awaiting_benefit = coalesce(v_row.awaiting_benefit,false),
        updated_by = v_row.updated_by
       where i.id = v_row.id and i.contract_id = v_contract_id
         and i.environment = p_environment and i.organization_id = p_organization_id;
      if not found then
        raise exception 'Parcela % fora deste contrato/escopo.', v_row.id;
      end if;
    else
      v_row.id := null;
      insert into public.installments values (v_row.*);
    end if;
  end loop;

  if to_regclass('public.contract_diseases') is not null then
    delete from public.contract_diseases where contract_id = v_contract_id;
    if p_disease_ids is not null and array_length(p_disease_ids,1) is not null then
      insert into public.contract_diseases (contract_id, disease_id)
      select v_contract_id, d from unnest(p_disease_ids) d;
    end if;
  end if;

  v_result := jsonb_build_object('success', true, 'contract_id', v_contract_id, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'salvar_contrato',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Cancelar (substitui a do Lote 4): trava forte mantida e ampliada —
-- pagamento OU GPS adiantada em aberto barra, com explicação.
create or replace function public.app_cancelar_contrato_v2(
  p_contract_id bigint, p_reason text, p_user_id bigint,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_contract record; v_updated int := 0;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(btrim(p_reason),'') = '' then
    return jsonb_build_object('success', false, 'error', 'O motivo do cancelamento é obrigatório.'); end if;
  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;
  if v_contract.status = 'Cancelado' then
    return jsonb_build_object('success', true, 'replayed', true, 'installments_updated', 0); end if;
  if exists (select 1 from public.installments
              where contract_id = p_contract_id and environment = p_environment
                and organization_id = p_organization_id
                and coalesce(kind,'honorarios') = 'gps_reembolso'
                and coalesce(amount,0) - coalesce("amountPaid",0) > 0.005
                and status not in ('Quitado','Cancelada','Reabsorvida')) then
    return jsonb_build_object('success', false,
      'error', 'Não é possível cancelar: há GPS adiantada aguardando reembolso. Receba o reembolso ou estorne o lançamento antes.'); end if;
  if v_contract.status = 'Quitado' then
    return jsonb_build_object('success', false, 'error', 'Não é possível cancelar um contrato já quitado.'); end if;
  if exists (select 1 from public.installments
              where contract_id = p_contract_id and environment = p_environment
                and organization_id = p_organization_id
                and coalesce("amountPaid",0) > 0.005
                and status not in ('Reabsorvida','Cancelada')) then
    return jsonb_build_object('success', false,
      'error', 'Não é possível cancelar títulos com pagamentos atrelados. Estorne os pagamentos antes.'); end if;
  update public.installments set status = 'Cancelada', updated_by = p_user_id
   where contract_id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id
     and status not in ('Quitado','Cancelada','Reabsorvida');
  get diagnostics v_updated = row_count;
  update public.contract_gps_guides set status = 'cancelada', updated_at = now()
   where contract_id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id and status = 'a_pagar';
  update public.contracts set
    status = 'Cancelado', "amountReceivable" = 0,
    "commissionValue" = 0, "commissionPaid" = false,
    observations = case when coalesce(observations,'') = ''
      then '[CANCELAMENTO]: ' || btrim(p_reason)
      else observations || E'\n\n[CANCELAMENTO]: ' || btrim(p_reason) end,
    updated_by = p_user_id
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;
  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'cancelamento',
    'Contrato cancelado — ' || btrim(p_reason),
    jsonb_build_object('installments_updated', v_updated), p_user_id);
  return jsonb_build_object('success', true, 'replayed', false,
                            'installments_updated', v_updated);
end $fn$;

-- Receber parcela (substitui a do Lote 2 mantendo idempotência/excedente):
-- filha de parcial herda tipo/GPS; excedente nasce kind='excedente' sem
-- comissão; a guia de GPS sincroniza pelo trigger trg_gps_sync_guide.
create or replace function public.app_receber_parcela_v2(
  p_installment_id bigint,
  p_amount_paid numeric,
  p_date date,
  p_description text,
  p_account_id bigint,
  p_category_id bigint,
  p_payment_method text,
  p_user_id bigint,
  p_interest numeric,
  p_fine numeric,
  p_idempotency_key text,
  p_environment text,
  p_organization_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_org_claim uuid;
  v_env_claim text;
  v_hash text;
  v_existing record;
  v_inst record;
  v_contract_status text;
  v_saldo numeric;
  v_aplicado numeric;
  v_excedente numeric;
  v_payment_id bigint;
  v_transaction_id bigint;
  v_child_id bigint;
  v_excess_id bigint;
  v_result jsonb;
begin
  v_org_claim := public._tenant_claim_organization_id();
  v_env_claim := public._rls_environment();
  if v_org_claim is null or v_env_claim is null then
    return jsonb_build_object('success', false, 'error', 'Sessão sem organização/ambiente.');
  end if;
  if p_organization_id is distinct from v_org_claim
     or p_environment is distinct from v_env_claim then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Ambiente inválido.');
  end if;
  if not public.user_can('receivables.update') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para receber parcela.');
  end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.');
  end if;
  if coalesce(p_amount_paid, 0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe um valor maior que zero.');
  end if;
  if p_date is null then
    return jsonb_build_object('success', false, 'error', 'Informe a data do recebimento.');
  end if;

  v_hash := md5(concat_ws('|', p_installment_id, p_amount_paid, p_date,
    coalesce(p_description, ''), p_account_id, p_category_id,
    coalesce(p_payment_method, ''), coalesce(p_interest, 0), coalesce(p_fine, 0)));

  -- Serializa a mesma chave: concorrência devolve o mesmo resultado.
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|receber_parcela|' || p_idempotency_key, 0));

  select * into v_existing
    from public.app_idempotency_keys
   where environment = p_environment
     and organization_id = p_organization_id
     and operation = 'receber_parcela'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra o recebimento e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  select * into v_inst
    from public.installments
   where id = p_installment_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Parcela não encontrada neste ambiente/organização.');
  end if;
  if coalesce(v_inst.is_excess, false) then
    return jsonb_build_object('success', false, 'error', 'Parcela de excedente já está quitada.');
  end if;
  if v_inst.status = 'Cancelada' then
    return jsonb_build_object('success', false, 'error', 'Parcela cancelada não pode ser recebida.');
  end if;
  if v_inst.status = 'Quitado' then
    return jsonb_build_object('success', false, 'error', 'Parcela já quitada.');
  end if;

  select status into v_contract_status
    from public.contracts
   where id = v_inst.contract_id
     and environment = p_environment
     and organization_id = p_organization_id;
  if v_contract_status = 'Cancelado' then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não pode receber parcela.');
  end if;

  if not exists (select 1 from public.bank_accounts
                  where id = p_account_id and environment = p_environment
                    and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Conta fora deste ambiente/organização.');
  end if;
  if not exists (select 1 from public.financial_categories
                  where id = p_category_id and environment = p_environment
                    and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Categoria fora deste ambiente/organização.');
  end if;

  v_saldo := coalesce(v_inst.amount, 0) - coalesce(v_inst."amountPaid", 0);
  if v_saldo <= 0.005 then
    return jsonb_build_object('success', false, 'error', 'Parcela sem saldo em aberto.');
  end if;
  v_aplicado := least(p_amount_paid, v_saldo);
  v_excedente := greatest(p_amount_paid - v_saldo, 0);

  -- Pagamento: valor cheio que entrou no caixa, vinculado à parcela.
  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, payment_method, type, environment, organization_id)
  values (
    p_installment_id, p_date, p_amount_paid,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_account_id, p_category_id, p_payment_method, 'payment',
    p_environment, p_organization_id)
  returning id into v_payment_id;

  -- Caixa: lançamento único do valor cheio (saldo da conta via trigger).
  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    environment, organization_id)
  values (
    p_date, p_amount_paid, 'income', p_account_id, p_category_id,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_environment, p_organization_id)
  returning id into v_transaction_id;

  -- Parcela original: só o aplicado abate o saldo dela.
  update public.installments
     set "amountPaid" = coalesce("amountPaid", 0) + v_aplicado,
         status = case when v_aplicado >= v_saldo - 0.005 then 'Quitado' else 'Parcial' end
   where id = p_installment_id
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Parcial: filha com o saldo restante, mesmo vencimento e contrato.
  if p_amount_paid < v_saldo - 0.005 then
    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
      status, environment, organization_id, parent_installment_id, type,
      kind, gps_guide_id, gps_competence, awaiting_benefit)
    values (
      v_inst.contract_id, v_inst."installmentNumber", v_inst."dueDate",
      v_saldo - p_amount_paid, 0, 'Aberto', p_environment, p_organization_id,
      p_installment_id, coalesce(v_inst.type, 'income'),
      coalesce(v_inst.kind, 'honorarios'), v_inst.gps_guide_id,
      v_inst.gps_competence, coalesce(v_inst.awaiting_benefit, false))
    returning id into v_child_id;
  end if;

  -- Excedente: parcela automática já quitada, vinculada ao pagamento.
  -- Fora de previstas (Quitado) e fora de comissão (is_excess).
  if v_excedente > 0.005 then
    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
      status, environment, organization_id,
      is_excess, excess_of_payment_id, excess_of_installment_id,
      parent_installment_id, type, kind)
    values (
      v_inst.contract_id, v_inst."installmentNumber", p_date,
      v_excedente, v_excedente, 'Quitado', p_environment, p_organization_id,
      true, v_payment_id, p_installment_id,
      p_installment_id, coalesce(v_inst.type, 'income'), 'excedente')
    returning id into v_excess_id;
  end if;

  v_result := jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'transaction_id', v_transaction_id,
    'child_installment_id', v_child_id,
    'excess_installment_id', v_excess_id,
    'excess_amount', v_excedente,
    'applied_amount', v_aplicado,
    'replayed', false);

  insert into public.app_idempotency_keys (
    environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (
    p_environment, p_organization_id, 'receber_parcela',
    p_idempotency_key, v_hash, v_result);

  return v_result;
end;
$function$;


-- Grants: só authenticated executa; escopo/permissão conferidos na função.
revoke all on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) from public, anon;
revoke all on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) from public, anon;
revoke all on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) from public, anon;
revoke all on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) from public, anon;
revoke all on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) from public, anon;
revoke all on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) from public, anon;
revoke all on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) from public, anon;
revoke all on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) from public, anon;
grant execute on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) to authenticated;
grant execute on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) to authenticated;

-- Verify embutido: aborta a transação se algo essencial não nasceu.
do $$
begin
  if to_regclass('public.contract_gps_guides') is null
     or to_regclass('public.contract_gps_movements') is null
     or to_regclass('public.contract_gps_events') is null then
    raise exception 'Verify falhou: tabelas de GPS não criadas.'; end if;
  if to_regprocedure('public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)') is null then
    raise exception 'Verify falhou: app_lancar_gps_v1 ausente.'; end if;
  if exists (select 1 from public.installments
              where kind not in ('honorarios','gps_reembolso','excedente')) then
    raise exception 'Verify falhou: parcela com kind inválido.'; end if;
end $$;

commit;
