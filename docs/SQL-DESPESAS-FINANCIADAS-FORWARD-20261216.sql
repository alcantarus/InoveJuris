-- ============================================================================
-- DESPESAS FINANCIADAS — FORWARD (16/12/2026)
-- Mockup aprovado por Al: GPS, autenticação, xerox, deslocamento,
-- combustível ou outra despesa adiantada vira uma parcela própria de
-- reembolso ao lado das de honorários, sem comissão. Campos: tipo,
-- descrição, valor, data do adiantamento, vencimento do reembolso,
-- comprovante no Acervo (pasta do cliente) e quem adiantou
-- (escritório/cliente/outro + nome).
--
-- Decisões registradas:
--   * Generaliza o modelo GPS Plus SEM quebrar a carteira de GPS: tabela
--     nova public.contract_expenses + coluna installments.expense_id.
--     A parcela de despesa grava kind = 'gps_reembolso' + expense_id
--     (gps_guide_id nulo). Assim app_salvar_contrato_v2 (parcela existente
--     de reembolso é imutável na edição geral), app_receber_parcela_v2,
--     app_prorrogar_parcela_v1, app_estornar_pagamento_v2 e
--     app_cancelar_contrato_v2 tratam a despesa exatamente como o
--     reembolso GPS, sem afrouxar nenhuma trava e sem reescrever RPC
--     aprovada. A tela distingue despesa de GPS pelo expense_id; os
--     números de GPS da carteira não misturam despesa.
--   * Operação separada app_lancar_despesa_financiada: SÓ INSERE despesa +
--     parcela nova (número livre = maior número do contrato + 1, sob trava
--     da linha do contrato). Permitida com parcela já recebida e com o
--     contrato quitado (nesse caso o contrato volta a 'Aberto', porque
--     nasce parcela em aberto); contrato cancelado não recebe despesa.
--     Nenhuma parcela paga é tocada; a trava de honorário pago da edição
--     geral continua valendo como está.
--   * Financiado automático: lançar despesa marca contracts."isFinanced"
--     = true (financed_by só é preenchido se estiver vazio).
--   * Receber/prorrogar/estornar como parcela comum; despesa reembolsada
--     só volta por estorno (trigger sincroniza status/reembolsado,
--     inclusive filha de recebimento parcial).
--   * SEM saída automática no Fluxo de Caixa (lançamento manual de Al,
--     como na GPS) e SEM conta/saldo de cliente.
--   * Escopo environment ('production'/'test') + organization_id em toda
--     leitura/gravação; permissão contracts.update via _app_scope_error;
--     ator conferido com a sessão quando o helper de segurança existe.
--   * Idempotente por chave (app_idempotency_keys, operação
--     'lancar_despesa_financiada'), com hash de todos os campos.
--
-- Pré-requisitos: Contratos Synapse/GPS Plus aplicado (contract_gps_events,
-- installments.kind), Fase 1 (helpers de escopo) e Fase 2
-- (app_idempotency_keys, _app_scope_error). Guardas abortam se faltar.
-- Transação única. Backup de contracts/installments em
-- *_bkp_despesas_20261216 (só na primeira execução). Grants mínimos:
-- RPC só para authenticated; tabela só SELECT escopado para authenticated
-- (escrita só via RPC SECURITY DEFINER); trigger sem EXECUTE via PostgREST.
-- Ordem de uso: VERIFY -> este FORWARD -> VERIFY de novo.
-- ============================================================================
begin;

do $$
declare v_faltando text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null
     or to_regprocedure('public._rls_environment()') is null
     or to_regprocedure('public.user_can(text)') is null
     or to_regprocedure('public._app_scope_error(text,uuid,text)') is null then
    raise exception 'Abortado: helpers de escopo/permissão ausentes (Fase 1/Fase 2). Nada foi alterado.';
  end if;
  if to_regclass('public.app_idempotency_keys') is null then
    raise exception 'Abortado: app_idempotency_keys ausente — rode a Fase 2 antes. Nada foi alterado.';
  end if;
  if to_regclass('public.contract_gps_events') is null then
    raise exception 'Abortado: Contratos/GPS não aplicado (contract_gps_events ausente). Rode o FORWARD de Contratos/GPS antes. Nada foi alterado.';
  end if;
  if exists (select 1 from unnest(array['contracts.read','contracts.update']) s
              where not exists (select 1 from public.permissions p where p.slug = s)) then
    raise exception 'Abortado: slug de Contratos ausente em permissions. Nada foi alterado.';
  end if;
  select string_agg(req.tabela || '.' || req.coluna, ', ') into v_faltando
    from (values
      ('contracts','id'),('contracts','environment'),('contracts','organization_id'),
      ('contracts','status'),('contracts','isFinanced'),('contracts','financed_by'),
      ('contracts','client_id'),
      ('installments','id'),('installments','contract_id'),
      ('installments','installmentNumber'),('installments','dueDate'),
      ('installments','amount'),('installments','amountPaid'),
      ('installments','status'),('installments','environment'),
      ('installments','organization_id'),('installments','kind'),
      ('installments','gps_guide_id'),('installments','parent_installment_id')
    ) as req(tabela, coluna)
   where not exists (select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: colunas ausentes: %. Nada foi alterado.', v_faltando;
  end if;
end $$;

-- Backup (só na primeira vez: reaplicar nunca sobrescreve o original) -----
do $$
begin
  if to_regclass('public.contracts_bkp_despesas_20261216') is null then
    create table public.contracts_bkp_despesas_20261216 as
      select * from public.contracts;
    revoke all on table public.contracts_bkp_despesas_20261216
      from public, anon, authenticated;
  end if;
  if to_regclass('public.installments_bkp_despesas_20261216') is null then
    create table public.installments_bkp_despesas_20261216 as
      select * from public.installments;
    revoke all on table public.installments_bkp_despesas_20261216
      from public, anon, authenticated;
  end if;
end $$;

-- Tabela das despesas financiadas ------------------------------------------
create table if not exists public.contract_expenses (
  id bigint generated by default as identity primary key,
  contract_id bigint not null references public.contracts(id),
  environment text not null check (environment in ('production','test')),
  organization_id uuid not null,
  type text not null
    check (type in ('gps','autenticacao','xerox','deslocamento','combustivel','extrajudicial','outra')),
  description text not null check (btrim(description) <> ''),
  amount numeric not null check (amount > 0),
  advanced_date date not null,
  due_date date not null check (due_date >= advanced_date),
  advanced_by text not null check (advanced_by in ('escritorio','cliente','outro')),
  advanced_by_name text
    check (advanced_by <> 'outro' or nullif(btrim(coalesce(advanced_by_name,'')),'') is not null),
  receipt_file text,
  receipt_file_id text,
  status text not null default 'aguardando_reembolso'
    check (status in ('aguardando_reembolso','reembolsada','cancelada')),
  installment_id bigint references public.installments(id),
  reimbursed_amount numeric not null default 0 check (reimbursed_amount >= 0),
  notes text,
  created_by bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contract_expenses_scope_idx
  on public.contract_expenses (environment, organization_id, contract_id, due_date);
create unique index if not exists contract_expenses_installment_uidx
  on public.contract_expenses (installment_id) where installment_id is not null;

-- Vínculo parcela -> despesa (kind continua 'gps_reembolso') ---------------
alter table public.installments
  add column if not exists expense_id bigint;
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'installments_expense_fk') then
    alter table public.installments add constraint installments_expense_fk
      foreign key (expense_id) references public.contract_expenses(id);
  end if;
end $$;
create index if not exists installments_expense_idx
  on public.installments (expense_id) where expense_id is not null;

-- RLS escopada (environment + organization + contracts.read) ---------------
alter table public.contract_expenses enable row level security;
drop policy if exists "contratos despesas contract_expenses select"
  on public.contract_expenses;
create policy "contratos despesas contract_expenses select"
  on public.contract_expenses
  for select to authenticated
  using (organization_id = public._tenant_claim_organization_id()
         and environment = public._rls_environment()
         and public.user_can('contracts.read'));
revoke all on table public.contract_expenses from public, anon, authenticated;
grant select on table public.contract_expenses to authenticated;
grant select, insert, update, delete on table public.contract_expenses to service_role;

-- Trava da parcela de despesa: vínculo/valor/número não mudam por fora;
-- receber (amountPaid/status) e prorrogar (dueDate/status) continuam
-- livres, como em qualquer parcela. Apagar parcela de despesa é barrado
-- (despesa reembolsada só volta por estorno).
create or replace function public._despesa_guard_installment()
returns trigger language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_expense record;
begin
  if tg_op = 'DELETE' then
    if old.expense_id is not null then
      raise exception 'Parcela de reembolso de despesa financiada não pode ser apagada. Nada foi gravado.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.expense_id is not null then
    if new.expense_id is distinct from old.expense_id
       or coalesce(new.kind,'honorarios') is distinct from coalesce(old.kind,'honorarios')
       or new.contract_id is distinct from old.contract_id
       or new.environment is distinct from old.environment
       or new.organization_id is distinct from old.organization_id
       or new."installmentNumber" is distinct from old."installmentNumber"
       or abs(coalesce(new.amount,0) - coalesce(old.amount,0)) > 0.005 then
      raise exception 'Parcela de reembolso de despesa financiada é imutável fora de receber/prorrogar/estornar. Nada foi gravado.';
    end if;
  end if;
  if new.expense_id is not null then
    if coalesce(new.kind,'honorarios') <> 'gps_reembolso'
       or new.gps_guide_id is not null then
      raise exception 'Parcela de despesa financiada exige kind gps_reembolso sem guia de GPS. Nada foi gravado.';
    end if;
    select * into v_expense from public.contract_expenses
     where id = new.expense_id;
    if not found then
      raise exception 'Parcela vinculada a despesa inexistente (%). Nada foi gravado.', new.expense_id;
    end if;
    if v_expense.environment is distinct from new.environment
       or v_expense.organization_id is distinct from new.organization_id
       or v_expense.contract_id is distinct from new.contract_id then
      raise exception 'Despesa fora do escopo da parcela (environment/organization/contrato). Nada foi gravado.';
    end if;
  end if;
  return new;
end $fn$;
revoke all on function public._despesa_guard_installment()
  from public, anon, authenticated;

drop trigger if exists trg_despesa_guard_installment on public.installments;
create trigger trg_despesa_guard_installment
  before insert or update or delete on public.installments
  for each row execute function public._despesa_guard_installment();

-- Sincroniza a despesa quando a parcela de reembolso recebe/estorna,
-- inclusive filha de recebimento parcial (parent_installment_id em cadeia).
create or replace function public._despesa_sync_from_installment()
returns trigger language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_ids bigint[] := '{}';
  v_parent bigint;
  v_expense_id bigint;
  v_expense record;
  v_reimbursed numeric;
  v_guard int;
begin
  -- Coleta as despesas afetadas: vínculo direto (old/new) e a despesa da
  -- parcela-mãe quando quem mudou foi uma filha de parcial.
  foreach v_parent in array array[
    case when tg_op = 'UPDATE' then old.expense_id end,
    new.expense_id] loop
    if v_parent is not null and not (v_parent = any(v_ids)) then
      v_ids := v_ids || v_parent;
    end if;
  end loop;
  foreach v_parent in array array[
    case when tg_op = 'UPDATE' then old.parent_installment_id end,
    new.parent_installment_id] loop
    v_guard := 0;
    while v_parent is not null and v_guard < 20 loop
      v_guard := v_guard + 1;
      select expense_id, parent_installment_id into v_expense_id, v_parent
        from public.installments where id = v_parent;
      if not found then
        v_parent := null;
      elsif v_expense_id is not null then
        if not (v_expense_id = any(v_ids)) then
          v_ids := v_ids || v_expense_id;
        end if;
        v_parent := null;
      end if;
    end loop;
  end loop;

  foreach v_expense_id in array v_ids loop
    select * into v_expense from public.contract_expenses
     where id = v_expense_id for update;
    if not found then continue; end if;
    with recursive tree as (
      select i.id, i."amountPaid", i.amount, i.status
        from public.installments i
       where i.expense_id = v_expense.id
         and i.environment = v_expense.environment
         and i.organization_id = v_expense.organization_id
         and i.contract_id = v_expense.contract_id
      union
      select i.id, i."amountPaid", i.amount, i.status
        from public.installments i
        join tree t on i.parent_installment_id = t.id
       where i.environment = v_expense.environment
         and i.organization_id = v_expense.organization_id
         and i.contract_id = v_expense.contract_id
    )
    select coalesce(sum(least(coalesce("amountPaid",0), coalesce(amount,0))),0)
      into v_reimbursed
      from tree
     where status not in ('Reabsorvida','Cancelada');
    update public.contract_expenses set
      reimbursed_amount = v_reimbursed,
      status = case
        when status = 'cancelada' then status
        when v_reimbursed >= amount - 0.005 then 'reembolsada'
        else 'aguardando_reembolso' end,
      updated_at = now()
     where id = v_expense.id;
  end loop;
  return new;
end $fn$;
revoke all on function public._despesa_sync_from_installment()
  from public, anon, authenticated;

drop trigger if exists trg_despesa_sync_from_installment on public.installments;
create trigger trg_despesa_sync_from_installment
  after insert or update of "amountPaid", status, expense_id, parent_installment_id
  on public.installments
  for each row execute function public._despesa_sync_from_installment();

-- Lançar despesa financiada: despesa + parcela de reembolso + evento,
-- numa gravação só, idempotente. Só insere; não toca parcela paga, não
-- gera saída no Fluxo de Caixa e não cria conta/saldo de cliente.
create or replace function public.app_lancar_despesa_financiada(
  p_contract_id bigint, p_type text, p_description text, p_amount numeric,
  p_advanced_date date, p_due_date date, p_advanced_by text,
  p_advanced_by_name text, p_receipt_file text, p_receipt_file_id text,
  p_notes text, p_user_id bigint, p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_actor bigint; v_hash text; v_existing record;
  v_contract record; v_expense_id bigint; v_installment_id bigint;
  v_number int; v_result jsonb; v_financed_by text;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then
    return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key,'') = '' then
    return jsonb_build_object('success', false,
      'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_type not in ('gps','autenticacao','xerox','deslocamento','combustivel','extrajudicial','outra') then
    return jsonb_build_object('success', false,
      'error', 'Escolha o tipo da despesa. Nada foi gravado.'); end if;
  if coalesce(btrim(p_description),'') = '' then
    return jsonb_build_object('success', false,
      'error', 'Descreva a despesa. Nada foi gravado.'); end if;
  if coalesce(p_amount,0) <= 0 then
    return jsonb_build_object('success', false,
      'error', 'Informe o valor adiantado, maior que zero. Nada foi gravado.'); end if;
  if p_advanced_date is null or p_due_date is null then
    return jsonb_build_object('success', false,
      'error', 'Informe a data do adiantamento e o vencimento do reembolso. Nada foi gravado.'); end if;
  if p_due_date < p_advanced_date then
    return jsonb_build_object('success', false,
      'error', 'O vencimento do reembolso não pode ser antes da data do adiantamento. Nada foi gravado.'); end if;
  if p_advanced_by not in ('escritorio','cliente','outro') then
    return jsonb_build_object('success', false,
      'error', 'Informe quem adiantou a despesa. Nada foi gravado.'); end if;
  if p_advanced_by = 'outro'
     and coalesce(btrim(p_advanced_by_name),'') = '' then
    return jsonb_build_object('success', false,
      'error', 'Informe o nome de quem adiantou a despesa. Nada foi gravado.'); end if;

  -- Ator: helper de segurança quando aplicado; senão confere o vínculo
  -- ativo na organização (mesma regra), nunca aceita p_user_id às cegas
  -- quando as tabelas de vínculo existem.
  if to_regprocedure('public._seg_contratos_gps_actor(bigint,text,uuid)') is not null then
    execute 'select public._seg_contratos_gps_actor($1,$2,$3)'
      into v_actor using p_user_id, p_environment, p_organization_id;
  else
    v_actor := p_user_id;
    if v_actor is not null and v_actor > 0
       and to_regclass('public.user_organizations') is not null
       and to_regclass('public.users') is not null
       and not exists (select 1 from public.users u
                        where u.id = v_actor and coalesce(u.is_superadmin,false))
       and not exists (select 1 from public.user_organizations uo
                        where uo.user_id = v_actor
                          and uo.organization_id = p_organization_id
                          and coalesce(uo.is_active,false)
                          and (uo.environment is null
                               or uo.environment = p_environment)) then
      v_actor := null;
    end if;
  end if;
  if v_actor is null or v_actor <= 0 then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;

  v_hash := md5(concat_ws('|', v_actor, p_contract_id, p_type,
    btrim(p_description), p_amount, p_advanced_date, p_due_date,
    p_advanced_by, nullif(btrim(coalesce(p_advanced_by_name,'')),''),
    nullif(btrim(coalesce(p_receipt_file,'')),''),
    nullif(btrim(coalesce(p_receipt_file_id,'')),''),
    nullif(btrim(coalesce(p_notes,'')),'')));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text
    || '|lancar_despesa_financiada|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment and organization_id = p_organization_id
     and operation = 'lancar_despesa_financiada'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  -- Trava da linha do contrato: serializa número livre e Financiado com
  -- edição geral/lançamentos concorrentes no mesmo contrato.
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text
    || '|contrato_parcelas|' || p_contract_id::text, 0));
  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false,
      'error', 'Contrato não encontrado neste ambiente/organização. Nada foi gravado.'); end if;
  if v_contract.status = 'Cancelado' then
    return jsonb_build_object('success', false,
      'error', 'Contrato cancelado não recebe despesa financiada. Nada foi gravado.'); end if;

  -- Comprovante indexado no Acervo precisa existir neste escopo e ser do
  -- cliente do contrato; nome solto (sem id) é só referência, como na GPS.
  if nullif(btrim(coalesce(p_receipt_file_id,'')),'') is not null then
    if btrim(p_receipt_file_id) !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or to_regclass('public.files') is null
       or not exists (select 1 from public.files f
                       where f.id::text = btrim(p_receipt_file_id)
                         and f.environment = p_environment
                         and f.organization_id = p_organization_id
                         and (f.client_id is null
                              or f.client_id = v_contract.client_id)) then
      return jsonb_build_object('success', false,
        'error', 'Comprovante não encontrado no Acervo neste ambiente/organização. Nada foi gravado.'); end if;
  end if;

  insert into public.contract_expenses (
    contract_id, environment, organization_id, type, description, amount,
    advanced_date, due_date, advanced_by, advanced_by_name, receipt_file,
    receipt_file_id, status, notes, created_by)
  values (
    p_contract_id, p_environment, p_organization_id, p_type,
    btrim(p_description), p_amount, p_advanced_date, p_due_date,
    p_advanced_by,
    case when p_advanced_by = 'outro' then btrim(p_advanced_by_name) end,
    nullif(btrim(coalesce(p_receipt_file,'')),''),
    nullif(btrim(coalesce(p_receipt_file_id,'')),''),
    'aguardando_reembolso',
    nullif(btrim(coalesce(p_notes,'')),''), v_actor)
  returning id into v_expense_id;

  -- Parcela própria de reembolso: número livre, sem comissão, ao lado das
  -- de honorários. kind='gps_reembolso' + expense_id (ver cabeçalho).
  select coalesce(max("installmentNumber"),0) + 1 into v_number
    from public.installments
   where contract_id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;
  insert into public.installments (
    contract_id, "installmentNumber", "dueDate", original_due_date, amount,
    "amountPaid", status, environment, organization_id, kind, gps_guide_id,
    gps_competence, awaiting_benefit, expense_id, type)
  values (
    p_contract_id, v_number, p_due_date, p_due_date, p_amount,
    0, 'Aberto', p_environment, p_organization_id, 'gps_reembolso', null,
    null, false, v_expense_id, 'income')
  returning id into v_installment_id;

  update public.contract_expenses
     set installment_id = v_installment_id, updated_at = now()
   where id = v_expense_id;

  -- Financiado automático; contrato quitado reabre porque nasceu parcela
  -- em aberto. financed_by existente nunca é sobrescrito. O marcador
  -- transacional abaixo é a única exceção aceita pela trava viva de
  -- status (SQL-DESPESA-CONTRATO-QUITADO-*-20261217): environment +
  -- organization_id + contrato + despesa + parcela recém-criadas, apagado
  -- logo depois do UPDATE. Nenhuma parcela paga é tocada.
  v_financed_by := case p_advanced_by
    when 'escritorio' then 'Escritório — adianta despesas'
    when 'cliente' then 'Cliente adianta despesas'
    else btrim(p_advanced_by_name) || ' adianta despesas' end;
  perform set_config('app.despesa_financiada_reabertura', p_environment || '|' || p_organization_id::text || '|' || p_contract_id::text || '|' || v_expense_id::text || '|' || v_installment_id::text, true); -- despesa-contrato-quitado-20261217
  update public.contracts set
    "isFinanced" = true,
    financed_by = coalesce(nullif(btrim(coalesce(financed_by,'')),''), v_financed_by),
    status = case when status = 'Quitado' then 'Aberto' else status end
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;
  perform set_config('app.despesa_financiada_reabertura', '', true);

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'despesa_financiada',
    'Despesa financiada lançada (' || p_type || ' — ' || btrim(p_description)
      || '): nasceu a parcela de reembolso de despesa.',
    jsonb_build_object('expense_id', v_expense_id,
                       'installment_id', v_installment_id,
                       'installment_number', v_number,
                       'type', p_type, 'amount', p_amount,
                       'advanced_by', p_advanced_by, 'reabertura_despesa_quitado', (v_contract.status = 'Quitado')),
    v_actor);

  v_result := jsonb_build_object('success', true, 'expense_id', v_expense_id,
    'installment_id', v_installment_id, 'installment_number', v_number,
    'status', 'aguardando_reembolso', 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'lancar_despesa_financiada',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Grants mínimos ------------------------------------------------------------
revoke all on function public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)
  to authenticated;

-- Verify embutido: aborta a transação inteira se algo não estiver de pé.
-- Inclui autoteste com rollback interno (subtransação): insere despesa +
-- parcela num contrato existente, confere trigger/sincronização e desfaz
-- tudo — nenhum dado de teste fica gravado.
do $$
declare
  v_sig constant text :=
    'app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)';
  v_config text[];
  v_contract record;
  v_expense_id bigint;
  v_installment_id bigint;
  v_status text;
begin
  if to_regprocedure('public.' || v_sig) is null then
    raise exception 'Verify falhou: RPC de despesas ausente.';
  end if;
  select p.proconfig into v_config from pg_proc p
   where p.oid = to_regprocedure('public.' || v_sig);
  if v_config is null
     or not exists (select 1 from unnest(v_config) c
                     where c like 'search_path=%') then
    raise exception 'Verify falhou: RPC de despesas sem search_path fixo.';
  end if;
  if has_function_privilege('anon', 'public.' || v_sig, 'execute')
     or not has_function_privilege('authenticated', 'public.' || v_sig, 'execute') then
    raise exception 'Verify falhou: grants da RPC de despesas incorretos.';
  end if;
  if has_function_privilege('authenticated',
       'public._despesa_guard_installment()', 'execute')
     or has_function_privilege('authenticated',
       'public._despesa_sync_from_installment()', 'execute') then
    raise exception 'Verify falhou: trigger de despesas executável por authenticated.';
  end if;
  if has_table_privilege('anon', 'public.contract_expenses', 'select')
     or has_table_privilege('authenticated', 'public.contract_expenses', 'insert')
     or has_table_privilege('authenticated', 'public.contract_expenses', 'update')
     or has_table_privilege('authenticated', 'public.contract_expenses', 'delete')
     or not has_table_privilege('authenticated', 'public.contract_expenses', 'select') then
    raise exception 'Verify falhou: grants diretos indevidos em contract_expenses.';
  end if;
  if not exists (select 1 from pg_trigger
                  where tgname = 'trg_despesa_guard_installment'
                    and not tgisinternal)
     or not exists (select 1 from pg_trigger
                     where tgname = 'trg_despesa_sync_from_installment'
                       and not tgisinternal) then
    raise exception 'Verify falhou: triggers de despesas ausentes.';
  end if;

  select id, environment, organization_id into v_contract
    from public.contracts
   where environment in ('production','test')
     and organization_id is not null
     and coalesce(status,'') <> 'Cancelado'
   order by id limit 1;
  if found then
    begin
      insert into public.contract_expenses (
        contract_id, environment, organization_id, type, description, amount,
        advanced_date, due_date, advanced_by, status)
      values (v_contract.id, v_contract.environment, v_contract.organization_id,
        'outra', 'AUTOTESTE despesas financiadas (rollback)', 10,
        current_date, current_date, 'escritorio', 'aguardando_reembolso')
      returning id into v_expense_id;
      insert into public.installments (
        contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
        status, environment, organization_id, kind, expense_id, type)
      values (v_contract.id,
        (select coalesce(max("installmentNumber"),0) + 1
           from public.installments where contract_id = v_contract.id),
        current_date, 10, 10, 'Quitado', v_contract.environment,
        v_contract.organization_id, 'gps_reembolso', v_expense_id, 'income')
      returning id into v_installment_id;
      select status into v_status from public.contract_expenses
       where id = v_expense_id;
      if v_status <> 'reembolsada' then
        raise exception 'Verify falhou: sincronização da despesa não marcou reembolsada (status %).', v_status;
      end if;
      raise exception 'despesas_selftest_rollback';
    exception when others then
      if sqlerrm <> 'despesas_selftest_rollback' then raise; end if;
    end;
  end if;
end $$;

commit;
-- Depois: rode o VERIFY de novo e confira a seção "depois". Em seguida,
-- teste em homologação (environment = 'test'): lançar despesa em contrato
-- ativo, em contrato com parcela recebida e em contrato quitado; receber,
-- prorrogar e estornar o reembolso; conferir Financiado automático e o
-- comprovante no Acervo — e só então produção.
