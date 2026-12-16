-- ============================================================================
-- SEGURANÇA CONTRATOS/GPS — FORWARD COMPLEMENTAR (A4 da auditoria 16/12/2026)
-- ----------------------------------------------------------------------------
-- Pré-requisito: docs/SQL-CONTRATOS-SYNAPSE-GPS-FORWARD-20261216.sql JÁ
-- aplicado (produção e homologação no mesmo banco, isolamento por
-- environment = 'production'/'test' + organization_id). Este pacote NÃO cria
-- tabela de negócio nova: substitui as 8 RPCs de Contratos/GPS e o trigger
-- de sincronização da guia por versões endurecidas, com AS MESMAS
-- assinaturas — nenhum deploy de tela é necessário.
--
-- Ordem de uso (Al executa no Supabase, um arquivo por vez):
--   1) SQL-SEGURANCA-CONTRATOS-GPS-VERIFY-20261216.sql   (somente leitura)
--   2) este FORWARD (transação única; aborta inteiro se algo faltar)
--   3) o VERIFY de novo (conferir "depois": sem mass assignment, sem grant
--      para public/anon, inconsistências de escopo zeradas ou explicadas)
-- Rollback: SQL-SEGURANCA-CONTRATOS-GPS-ROLLBACK-20261216.sql restaura as
-- definições guardadas no backup deste FORWARD (a brecha A4 volta junto —
-- rollback é saída de emergência, não estado desejado).
--
-- O que muda (item A4 + M12 da auditoria):
--   * Allowlist explícita em app_salvar_contrato_v2: contrato e parcelas são
--     lidos campo a campo do payload; nada de popular a linha inteira a
--     partir do JSON (mass assignment). Coluna fora da allowlist é ignorada;
--     environment/organization_id vêm dos parâmetros conferidos contra a
--     claim da sessão (_app_scope_error), nunca do payload.
--   * Estado financeiro forçado no banco: parcela nova nasce
--     amountPaid = 0, status = 'Aberto', kind = 'honorarios',
--     is_excess = false, gps_guide_id = null (parcela de reembolso GPS só
--     nasce pelas RPCs de GPS; excedente só pelo recebimento). Contrato novo
--     nasce commissionPaid = false; commissionValue/amountReceived/
--     amountReceivable são calculados no banco. created_by/updated_by são
--     o usuário da sessão, nunca o payload. Editar contrato cancelado ou
--     "cancelar" salvando é barrado (cancelamento só pela RPC própria).
--   * Parcela existente paga, de reembolso GPS ou excedente é imutável na
--     edição (valor, vencimento, kind, gps_guide_id, awaiting_benefit e
--     status conferidos; divergência aborta sem gravar). Parcela de
--     honorários aberta só muda número/vencimento/valor/juros/multa —
--     amountPaid/status/kind/gps_guide_id/is_excess não vêm do payload.
--   * Toda FK é conferida no escopo environment + organization_id:
--     client_id, indicator_id, lawyer_id, product_id, doenças e a guia de
--     GPS da parcela. Doença de catálogo global (environment e
--     organization_id ambos nulos) continua aceita; escopo parcial ou de
--     outro ambiente/organização é recusado. Advogado órfão (sem
--     organization_id) passa a ser recusado — o VERIFY conta quantos são.
--   * Usuário derivado da sessão: o helper _seg_contratos_gps_actor lê o
--     `sub` numérico da claim do JWT, confere p_user_id contra ele (divergiu
--     = nada grava) e exige vínculo ativo na organização do escopo (ou
--     superadmin). Sem `sub` numérico derivável, p_user_id é conferido
--     contra o vínculo ativo — nunca aceito às cegas.
--   * Pagamento de guia: p_paid_amount > 0 e teto no valor da guia
--     (lançar e pagar). Valor pago sem data, ou acima da guia, é recusado
--     com explicação. Juros/multa de guia atrasada não cabem neste teto:
--     se um dia forem necessários, é decisão nova, não afrouxamento aqui.
--   * Idempotência: lançar/pagar guia, salvar contrato e receber parcela
--     mantêm a chave (hash agora cobre todos os campos + ator + contrato);
--     deferimento, assinatura e prorrogação ganham idempotência natural
--     (repetir o mesmo estado devolve replayed = true sem duplicar evento);
--     cancelamento já era idempotente e continua. Atenção: chave de
--     idempotência gravada ANTES deste FORWARD tem hash antigo — repetir
--     exatamente aquela operação antiga devolve "dados diferentes" em vez
--     de replay; basta reabrir a tela (chave nova).
--   * Grants mínimos (M12): revoke all de public, anon e authenticated
--     ANTES de qualquer grant; RPCs só executáveis por authenticated;
--     helper e trigger sem EXECUTE para ninguém via PostgREST; tabelas de
--     GPS só SELECT para authenticated (escrita só via RPC SECURITY
--     DEFINER); backups e app_idempotency_keys sem acesso de
--     public/anon/authenticated. search_path fixo em toda função.
--
-- Limites honestos: escrita direta nas tabelas contracts/installments por
-- quem tem o slug continua possível (item A3, pacote próprio, porque telas
-- legadas ainda gravam direto); este FORWARD fecha as RPCs de Contratos/GPS.
-- ============================================================================
begin;

-- Guardas: aborta antes de tocar em qualquer coisa se o pré-requisito
-- (Contratos/GPS aplicado + Fase 1) não estiver de pé.
do $$
declare v_faltando text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null
     or to_regprocedure('public._rls_environment()') is null
     or to_regprocedure('public.user_can(text)') is null
     or to_regprocedure('public._app_scope_error(text,uuid,text)') is null then
    raise exception 'Abortado: helpers de escopo/permissão ausentes (Fase 1/Fase 2). Nada foi alterado.';
  end if;
  if to_regclass('public.app_idempotency_keys') is null
     or to_regclass('public.contract_gps_guides') is null
     or to_regclass('public.contract_gps_movements') is null
     or to_regclass('public.contract_gps_events') is null then
    raise exception 'Abortado: Contratos/GPS não aplicado (tabelas ausentes). Rode o FORWARD de Contratos/GPS antes. Nada foi alterado.';
  end if;
  if to_regprocedure('public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)') is null
     or to_regprocedure('public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)') is null
     or to_regprocedure('public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)') is null
     or to_regprocedure('public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)') is null
     or to_regprocedure('public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)') is null
     or to_regprocedure('public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)') is null
     or to_regprocedure('public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)') is null
     or to_regprocedure('public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)') is null
     or to_regprocedure('public._gps_sync_guide_from_installment()') is null then
    raise exception 'Abortado: RPCs de Contratos/GPS ausentes. Rode o FORWARD de Contratos/GPS antes. Nada foi alterado.';
  end if;
  select string_agg(req.tabela || '.' || req.coluna, ', ') into v_faltando
    from (values
      ('clients','environment'),('clients','organization_id'),
      ('indicators','environment'),('indicators','organization_id'),
      ('lawyers','environment'),('lawyers','organization_id'),
      ('products','environment'),('products','organization_id'),
      ('diseases','environment'),('diseases','organization_id'),
      ('contract_diseases','contract_id'),('contract_diseases','disease_id'),
      ('contract_diseases','environment'),('contract_diseases','organization_id'),
      ('user_organizations','user_id'),('user_organizations','organization_id'),
      ('user_organizations','is_active'),('user_organizations','environment'),
      ('users','id'),('users','is_superadmin'),
      ('contracts','commissionPaid'),('contracts','created_by'),
      ('contracts','updated_by'),('installments','is_excess'),
      ('installments','kind'),('installments','gps_guide_id'),
      ('installments','updated_by')
    ) as req(tabela, coluna)
   where not exists (select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: colunas ausentes para conferir escopo: %. Nada foi alterado.', v_faltando;
  end if;
end $$;

-- Backup das definições atuais (só na primeira execução: reaplicar este
-- FORWARD nunca sobrescreve o backup com a versão já endurecida). É dele
-- que o ROLLBACK restaura. Sem acesso para public/anon/authenticated.
create table if not exists public._seg_contratos_gps_backup_20261216 (
  objeto text primary key,
  definicao text not null,
  criado_em timestamptz not null default now()
);
alter table public._seg_contratos_gps_backup_20261216 enable row level security;
revoke all on table public._seg_contratos_gps_backup_20261216
  from public, anon, authenticated;

insert into public._seg_contratos_gps_backup_20261216 (objeto, definicao)
select sig, pg_get_functiondef(to_regprocedure('public.' || sig))
  from unnest(array[
    'app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)',
    'app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)',
    'app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)',
    'app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)',
    'app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)',
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)',
    'app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)',
    'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)',
    '_gps_sync_guide_from_installment()'
  ]) as sig
on conflict (objeto) do nothing;

do $$
begin
  if (select count(*) from public._seg_contratos_gps_backup_20261216) < 9 then
    raise exception 'Abortado: backup das definições incompleto. Nada foi alterado.';
  end if;
end $$;

-- Ator da sessão: deriva o usuário da claim do JWT e confere p_user_id.
-- Devolve null quando não confere (a RPC responde erro e nada grava).
-- SECURITY DEFINER + search_path fixo; sem EXECUTE para public/anon/
-- authenticated (só as RPCs definer chamam, como dona da função).
create or replace function public._seg_contratos_gps_actor(
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns bigint language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_claims jsonb; v_sub text; v_session bigint; v_actor bigint;
begin
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  v_sub := coalesce(v_claims->>'sub', v_claims->>'user_id');
  if v_sub ~ '^[0-9]+$' then
    v_session := v_sub::bigint;
  end if;
  if v_session is not null then
    -- Usuário vem da sessão assinada; p_user_id divergente é forja.
    if p_user_id is not null and p_user_id <> v_session then
      return null;
    end if;
    v_actor := v_session;
  else
    -- Sem sub numérico derivável: p_user_id ainda é conferido contra o
    -- vínculo ativo abaixo, nunca aceito às cegas.
    v_actor := p_user_id;
  end if;
  if v_actor is null or v_actor <= 0 then
    return null;
  end if;
  if exists (select 1 from public.users u
              where u.id = v_actor and coalesce(u.is_superadmin, false)) then
    return v_actor;
  end if;
  if exists (select 1 from public.user_organizations uo
              where uo.user_id = v_actor
                and uo.organization_id = p_organization_id
                and coalesce(uo.is_active, false)
                and (uo.environment is null or uo.environment = p_environment)) then
    return v_actor;
  end if;
  return null;
end $fn$;
revoke all on function public._seg_contratos_gps_actor(bigint, text, uuid)
  from public, anon, authenticated;

-- Sincroniza a guia quando a parcela de reembolso recebe/estorna/muda de
-- vínculo. Guia fora do escopo (environment + organization_id) ou de outro
-- contrato aborta a gravação em vez de sincronizar em silêncio.
create or replace function public._gps_sync_guide_from_installment()
returns trigger language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_link record; v_guide record; v_reimbursed numeric;
begin
  for v_link in
    select distinct guide_id, environment, organization_id, contract_id
      from (values
        (case when tg_op = 'UPDATE'
               and coalesce(old.kind, 'honorarios') = 'gps_reembolso'
              then old.gps_guide_id end,
         case when tg_op = 'UPDATE' then old.environment end,
         case when tg_op = 'UPDATE' then old.organization_id end,
         case when tg_op = 'UPDATE' then old.contract_id end),
        (case when coalesce(new.kind, 'honorarios') = 'gps_reembolso'
              then new.gps_guide_id end,
         new.environment, new.organization_id, new.contract_id)
      ) as links(guide_id, environment, organization_id, contract_id)
     where guide_id is not null
  loop
    select * into v_guide from public.contract_gps_guides
     where id = v_link.guide_id
     for update;
    if not found then
      raise exception 'Parcela de reembolso GPS vinculada a guia inexistente (%). Nada foi gravado.', v_link.guide_id;
    end if;
    if v_guide.environment is distinct from v_link.environment
       or v_guide.organization_id is distinct from v_link.organization_id
       or v_guide.contract_id is distinct from v_link.contract_id then
      raise exception 'Guia de GPS fora do escopo da parcela (environment/organization/contrato). Nada foi gravado.';
    end if;
    select coalesce(sum(least(coalesce("amountPaid", 0), coalesce(amount, 0))), 0)
      into v_reimbursed
      from public.installments
     where gps_guide_id = v_guide.id and kind = 'gps_reembolso'
       and environment = v_guide.environment
       and organization_id = v_guide.organization_id
       and contract_id = v_guide.contract_id
       and status not in ('Reabsorvida', 'Cancelada');
    update public.contract_gps_guides set
      reimbursed_amount = v_reimbursed,
      status = case
        when v_reimbursed >= coalesce(paid_amount, amount) - 0.005
          then 'reembolsada'
        when status = 'reembolsada' then 'paga_escritorio'
        else status end,
      updated_at = now()
     where id = v_guide.id;
  end loop;
  return new;
end $fn$;
revoke all on function public._gps_sync_guide_from_installment()
  from public, anon, authenticated;

drop trigger if exists trg_gps_sync_guide on public.installments;
create trigger trg_gps_sync_guide
  after insert or update of "amountPaid", status, kind, gps_guide_id
  on public.installments
  for each row execute function public._gps_sync_guide_from_installment();

-- Lançar GPS: guia + (parcela de reembolso, se escritório adiantou) +
-- movimento + evento, idempotente, com teto no valor da guia e ator da
-- sessão. SEM saída no Fluxo de Caixa e sem conta/saldo de cliente.
create or replace function public.app_lancar_gps_v1(
  p_contract_id bigint, p_competence text, p_due_date date, p_amount numeric,
  p_paid_by text, p_paid_date date, p_paid_amount numeric,
  p_guide_file text, p_receipt_file text, p_notes text,
  p_awaiting_benefit boolean, p_user_id bigint, p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_actor bigint;
  v_err text; v_hash text; v_existing record; v_contract record;
  v_guide_id bigint; v_installment_id bigint; v_status text; v_result jsonb;
  v_paid numeric;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if coalesce(p_idempotency_key,'') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if coalesce(p_competence,'') !~ '^(0[1-9]|1[0-2])/[0-9]{4}$' then
    return jsonb_build_object('success', false, 'error', 'Informe a competência no formato MM/AAAA.'); end if;
  if p_due_date is null or coalesce(p_amount,0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe vencimento e valor da guia.'); end if;
  if p_paid_by not in ('escritorio','cliente') then
    return jsonb_build_object('success', false, 'error', 'Informe quem pagou a guia.'); end if;
  if p_paid_amount is not null and p_paid_date is null then
    return jsonb_build_object('success', false, 'error', 'Valor pago sem data de pagamento. Nada foi gravado.'); end if;
  if p_paid_date is not null and coalesce(p_paid_amount, p_amount) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe o valor pago da guia, maior que zero.'); end if;
  if p_paid_date is not null and coalesce(p_paid_amount, p_amount) > p_amount + 0.005 then
    return jsonb_build_object('success', false,
      'error', 'Valor pago acima do valor da guia. Confira a guia antes de lançar.'); end if;

  v_hash := md5(concat_ws('|', v_actor, p_contract_id, p_competence, p_due_date,
    p_amount, p_paid_by, p_paid_date, p_paid_amount,
    coalesce(p_guide_file,''), coalesce(p_receipt_file,''),
    coalesce(p_notes,''), coalesce(p_awaiting_benefit, false)));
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
    nullif(btrim(coalesce(p_receipt_file,'')),''), nullif(btrim(coalesce(p_notes,'')),''), v_actor)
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
    v_installment_id, v_actor);

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'gps',
    case when v_installment_id is not null
         then 'GPS adiantada pelo escritório (competência ' || p_competence ||
              '): nasceu a parcela de reembolso GPS.'
         else 'Guia de GPS registrada (competência ' || p_competence || ').' end,
    jsonb_build_object('guide_id', v_guide_id, 'installment_id', v_installment_id,
                       'competence', p_competence, 'status', v_status),
    v_actor);

  v_result := jsonb_build_object('success', true, 'guide_id', v_guide_id,
    'installment_id', v_installment_id, 'status', v_status, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'lancar_gps',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Pagar guia a pagar: escritório adianta (nasce reembolso) ou cliente
-- paga. Valor pago maior que zero e no máximo o valor da guia.
create or replace function public.app_pagar_guia_gps_v1(
  p_guide_id bigint, p_paid_by text, p_paid_date date, p_paid_amount numeric,
  p_receipt_file text, p_user_id bigint, p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_actor bigint;
  v_err text; v_hash text; v_existing record; v_guide record;
  v_installment_id bigint; v_status text; v_result jsonb; v_awaiting boolean;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if coalesce(p_idempotency_key,'') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_paid_by not in ('escritorio','cliente') or p_paid_date is null
     or coalesce(p_paid_amount,0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe quem pagou, data e valor.'); end if;

  v_hash := md5(concat_ws('|', v_actor, p_guide_id, p_paid_by, p_paid_date,
    p_paid_amount, coalesce(p_receipt_file,'')));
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

  if p_paid_amount > v_guide.amount + 0.005 then
    return jsonb_build_object('success', false,
      'error', 'Valor pago acima do valor da guia. Confira a guia antes de baixar.'); end if;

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
    v_installment_id, v_actor);

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (v_guide.contract_id, p_environment, p_organization_id, 'gps',
    case when v_installment_id is not null
         then 'Guia de GPS paga pelo escritório (competência ' || v_guide.competence ||
              '): nasceu a parcela de reembolso GPS.'
         else 'Guia de GPS paga pelo cliente (competência ' || v_guide.competence || ').' end,
    jsonb_build_object('guide_id', v_guide.id, 'installment_id', v_installment_id),
    v_actor);

  v_result := jsonb_build_object('success', true, 'guide_id', v_guide.id,
    'installment_id', v_installment_id, 'status', v_status, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'pagar_guia_gps',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;
-- Deferimento: status/data/NB/requerimento + libera parcelas de reembolso
-- GPS que aguardavam o benefício. Idempotência natural: repetir o mesmo
-- estado devolve replayed = true sem duplicar evento nem regravar.
create or replace function public.app_registrar_deferimento_v1(
  p_contract_id bigint, p_status text, p_date date, p_nb text, p_protocol text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_actor bigint; v_contract record; v_liberadas int := 0;
  v_nb text; v_protocol text; v_aguardando int := 0;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if p_status not in ('aguardando','deferido','indeferido','nao_se_aplica') then
    return jsonb_build_object('success', false, 'error', 'Situação de deferimento inválida.'); end if;
  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;

  v_nb := coalesce(nullif(btrim(coalesce(p_nb,'')),''), v_contract."inssNB");
  v_protocol := coalesce(nullif(btrim(coalesce(p_protocol,'')),''), v_contract."inssProtocol");
  if p_status = 'deferido' then
    select count(*) into v_aguardando from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and kind = 'gps_reembolso' and coalesce(awaiting_benefit, false)
       and status not in ('Quitado','Cancelada','Reabsorvida');
  end if;
  if coalesce(v_contract.inss_deferment_status, 'aguardando') = p_status
     and v_contract.inss_deferment_date is not distinct from p_date
     and v_contract."inssNB" is not distinct from v_nb
     and v_contract."inssProtocol" is not distinct from v_protocol
     and v_aguardando = 0 then
    return jsonb_build_object('success', true, 'status', p_status,
                              'gps_liberadas', 0, 'replayed', true);
  end if;

  update public.contracts set
    inss_deferment_status = p_status,
    inss_deferment_date = p_date,
    "inssDeferred" = (p_status = 'deferido'),
    "inssNB" = v_nb,
    "inssProtocol" = v_protocol,
    updated_by = v_actor
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;

  if p_status = 'deferido' then
    update public.installments set
      awaiting_benefit = false,
      "dueDate" = greatest("dueDate"::date, coalesce(p_date, current_date)),
      status = case when status = 'Prorrogada' then 'Aberto' else status end,
      updated_by = v_actor
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and kind = 'gps_reembolso' and coalesce(awaiting_benefit, false)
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
    v_actor);

  return jsonb_build_object('success', true, 'status', p_status,
                            'gps_liberadas', v_liberadas, 'replayed', false);
end $fn$;

-- Assinatura de contrato/procuração com data e arquivo do Acervo.
-- Idempotência natural: mesmo estado repetido não duplica evento.
create or replace function public.app_registrar_assinatura_v1(
  p_contract_id bigint, p_kind text, p_signed boolean, p_date date, p_file text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_actor bigint; v_contract record;
  v_date date; v_file text;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if p_kind not in ('contrato','procuracao') or p_signed is null then
    return jsonb_build_object('success', false, 'error', 'Tipo de assinatura inválido.'); end if;
  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;

  v_date := case when p_signed then p_date else null end;
  v_file := case when p_signed then nullif(btrim(coalesce(p_file,'')),'') else null end;
  if (p_kind = 'contrato'
        and coalesce(v_contract."contractSigned", false) = p_signed
        and v_contract.contract_signed_at is not distinct from v_date
        and v_contract.contract_signed_file is not distinct from v_file)
     or (p_kind = 'procuracao'
        and coalesce(v_contract."proxySigned", false) = p_signed
        and v_contract.proxy_signed_at is not distinct from v_date
        and v_contract.proxy_signed_file is not distinct from v_file) then
    return jsonb_build_object('success', true, 'kind', p_kind,
                              'signed', p_signed, 'replayed', true);
  end if;

  if p_kind = 'contrato' then
    update public.contracts set
      "contractSigned" = p_signed,
      contract_signed_at = v_date,
      contract_signed_file = v_file,
      updated_by = v_actor
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id;
  else
    update public.contracts set
      "proxySigned" = p_signed,
      proxy_signed_at = v_date,
      proxy_signed_file = v_file,
      updated_by = v_actor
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
    v_actor);

  return jsonb_build_object('success', true, 'kind', p_kind,
                            'signed', p_signed, 'replayed', false);
end $fn$;

-- Prorrogar / ajustar previsão: guarda vencimento original e motivo.
-- Parcela paga não prorroga. Idempotência natural: já prorrogada para a
-- mesma data devolve replayed = true sem duplicar evento.
create or replace function public.app_prorrogar_parcela_v1(
  p_installment_id bigint, p_new_due_date date, p_reason text,
  p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_actor bigint; v_inst record;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if p_new_due_date is null or coalesce(btrim(p_reason),'') = '' then
    return jsonb_build_object('success', false, 'error', 'Informe a nova data e o motivo.'); end if;
  select * into v_inst from public.installments
   where id = p_installment_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Parcela não encontrada neste ambiente/organização.'); end if;
  if v_inst.status = 'Prorrogada' and v_inst."dueDate"::date = p_new_due_date then
    return jsonb_build_object('success', true, 'installment_id', p_installment_id,
                              'new_due_date', p_new_due_date, 'replayed', true);
  end if;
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
    updated_by = v_actor
   where id = p_installment_id and environment = p_environment
     and organization_id = p_organization_id;

  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (v_inst.contract_id, p_environment, p_organization_id, 'prorrogacao',
    'Previsão ajustada para ' || to_char(p_new_due_date,'DD/MM/YYYY') ||
      ' — ' || btrim(p_reason),
    jsonb_build_object('installment_id', p_installment_id,
                       'de', v_inst."dueDate", 'para', p_new_due_date),
    v_actor);

  return jsonb_build_object('success', true, 'installment_id', p_installment_id,
                            'new_due_date', p_new_due_date, 'replayed', false);
end $fn$;

-- Cancelar: trava forte mantida — pagamento OU GPS adiantada em aberto
-- barra, com explicação. Idempotente: já cancelado devolve replayed = true
-- sem duplicar evento nem reescrever o motivo.
create or replace function public.app_cancelar_contrato_v2(
  p_contract_id bigint, p_reason text, p_user_id bigint,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_actor bigint; v_contract record; v_updated int := 0;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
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
  update public.installments set status = 'Cancelada', updated_by = v_actor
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
    updated_by = v_actor
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;
  insert into public.contract_gps_events (
    contract_id, environment, organization_id, type, description, metadata, created_by)
  values (p_contract_id, p_environment, p_organization_id, 'cancelamento',
    'Contrato cancelado — ' || btrim(p_reason),
    jsonb_build_object('installments_updated', v_updated), v_actor);
  return jsonb_build_object('success', true, 'replayed', false,
                            'installments_updated', v_updated);
end $fn$;

-- Salvar contrato com allowlist explícita (A4) + correcao-parcela-duplicada-20261216:
-- número de parcela único no contrato resolvido sem colisão (23505),
-- retry com a mesma chave devolve o mesmo contrato. Contrato e parcelas são
-- lidos campo a campo; coluna fora da allowlist não entra. Estado
-- financeiro é forçado/calculado no banco, FKs são conferidas no escopo
-- environment + organization_id e o ator vem da sessão (o updated_by do
-- payload só é aceito se conferir com a sessão).
create or replace function public.app_salvar_contrato_v2(
  p_contract_id bigint, p_contract jsonb, p_installments jsonb,
  p_disease_ids bigint[], p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_actor bigint; v_payload_user bigint;
  v_hash text; v_existing record; v_existing_contract_status text;
  v_contract_id bigint; v_result jsonb;
  -- Allowlist do contrato (valores já tipados/validados)
  v_client_id bigint; v_product_id bigint; v_indicator_id bigint;
  v_lawyer_id bigint; v_status text; v_is_probono boolean;
  v_is_financed boolean; v_contract_value numeric; v_base_comissao numeric;
  v_commission_percent numeric; v_commission_override numeric;
  v_commission_value numeric; v_deferment_status text;
  v_contract_signed boolean; v_proxy_signed boolean;
  v_installments_count int;
  v_received numeric := 0; v_receivable numeric := 0;
  -- Parcelas
  v_inst jsonb; v_inst_id bigint;
  -- Escalares inicializados (55000): record sem linha atribuída tem
  -- estrutura indeterminada e acessar campo derruba a função.
  v_existing_kind text; v_existing_amount_paid numeric;
  v_existing_is_excess boolean; v_existing_status text;
  v_existing_number int; v_existing_amount numeric;
  v_existing_due_date timestamp with time zone;
  v_existing_guide_id bigint; v_existing_awaiting_benefit boolean;
  v_amount numeric; v_due_date date; v_kind text; v_guide_id bigint;
  v_payload_ids bigint[] := '{}';
  v_used_numbers int[] := '{}'; v_next_number int := 1; v_final_number int;
  v_disease_id bigint;
begin
  -- correcao-parcela-duplicada-20261216
  -- correcao-parcela-duplicada-record-20261216
  v_err := public._app_scope_error(p_environment, p_organization_id,
    case when p_contract_id is null then 'contracts.create' else 'contracts.update' end);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_contract is null or jsonb_typeof(p_contract) <> 'object'
     or coalesce(p_contract->>'client_id', '') !~ '^[0-9]+$' then
    return jsonb_build_object('success', false, 'error', 'Selecione um cliente.'); end if;
  if p_installments is null or jsonb_typeof(p_installments) <> 'array'
     or (jsonb_array_length(p_installments) = 0
         and coalesce(p_contract->>'isProBono', 'false') <> 'true') then
    return jsonb_build_object('success', false, 'error', 'Contrato sem parcelas. Nada foi gravado.'); end if;

  -- Ator da sessão; updated_by/created_by do payload nunca mandam, só são
  -- conferidos contra a sessão quando presentes.
  v_payload_user := case when coalesce(p_contract->>'updated_by','') ~ '^[0-9]+$'
                         then (p_contract->>'updated_by')::bigint end;
  v_actor := public._seg_contratos_gps_actor(v_payload_user, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  if coalesce(p_contract->>'created_by','') ~ '^[0-9]+$'
     and (p_contract->>'created_by')::bigint <> v_actor
     and p_contract_id is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
  -- Escopo e identidade não vêm do payload: divergência é recusada, não
  -- corrigida em silêncio.
  if (p_contract ? 'environment'
        and coalesce(p_contract->>'environment','') <> p_environment)
     or (p_contract ? 'organization_id'
        and coalesce(p_contract->>'organization_id','') <> p_organization_id::text)
     or (coalesce(p_contract->>'id','') ~ '^[0-9]+$'
        and (p_contract->>'id')::bigint is distinct from p_contract_id) then
    return jsonb_build_object('success', false,
      'error', 'Contrato fora deste ambiente/organização. Nada foi gravado.'); end if;

  -- Idempotência antes de validar estado: repetir a mesma operação devolve
  -- o mesmo resultado, mesmo que o contrato tenha mudado depois. O hash
  -- cobre ator, contrato alvo e o pacote inteiro.
  -- created_at fora do hash: relógio do navegador não pode transformar
  -- retry com a mesma chave em "dados diferentes".
  v_hash := md5(concat_ws('|', v_actor, coalesce(p_contract_id, 0),
    (p_contract - 'created_at')::text,
    coalesce((select jsonb_agg(x - 'created_at' order by ord)
                from jsonb_array_elements(p_installments)
                     with ordinality as t(x, ord)), '[]'::jsonb)::text,
    coalesce(p_disease_ids::text, '')));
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

  -- Tipos da allowlist: número/id/booleano/data fora do formato é recusado
  -- com explicação, nunca convertido às cegas.
  if exists (select 1 from jsonb_each_text(p_contract) e
              where e.key = any(array['contractValue','base_comissao',
                    'commissionPercent','commission_override_value',
                    'gps_value','gps_paid_value'])
                and e.value is not null
                and e.value !~ '^-?[0-9]+(\.[0-9]+)?$') then
    return jsonb_build_object('success', false,
      'error', 'Valor numérico inválido no contrato. Nada foi gravado.'); end if;
  if coalesce(p_contract->>'installmentsCount','') <> ''
     and p_contract->>'installmentsCount' !~ '^[0-9]+$' then
    return jsonb_build_object('success', false,
      'error', 'Quantidade de parcelas inválida. Nada foi gravado.'); end if;
  if exists (select 1 from jsonb_each_text(p_contract) e
              where e.key = any(array['product_id','indicator_id','lawyer_id'])
                and e.value is not null and e.value !~ '^[0-9]+$') then
    return jsonb_build_object('success', false,
      'error', 'Vínculo inválido no contrato. Nada foi gravado.'); end if;
  if exists (select 1 from jsonb_each_text(p_contract) e
              where e.key = any(array['isProBono','isFinanced','contractSigned',
                    'proxySigned','inssDeferred','gpsGenerated','gpsPaid'])
                and e.value is not null and e.value not in ('true','false')) then
    return jsonb_build_object('success', false,
      'error', 'Campo sim/não inválido no contrato. Nada foi gravado.'); end if;
  if exists (select 1 from jsonb_each_text(p_contract) e
              where e.key = any(array['contract_signed_at','proxy_signed_at',
                    'inss_deferment_date'])
                and e.value is not null
                and e.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    return jsonb_build_object('success', false,
      'error', 'Data inválida no contrato. Nada foi gravado.'); end if;

  v_client_id := (p_contract->>'client_id')::bigint;
  v_product_id := nullif(p_contract->>'product_id','')::bigint;
  v_indicator_id := nullif(p_contract->>'indicator_id','')::bigint;
  v_lawyer_id := nullif(p_contract->>'lawyer_id','')::bigint;
  v_is_probono := coalesce((p_contract->>'isProBono')::boolean, false);
  v_is_financed := coalesce((p_contract->>'isFinanced')::boolean, false);
  v_contract_signed := coalesce((p_contract->>'contractSigned')::boolean, false);
  v_proxy_signed := coalesce((p_contract->>'proxySigned')::boolean, false);
  v_contract_value := case when v_is_probono then 0
    else coalesce(nullif(p_contract->>'contractValue','')::numeric, 0) end;
  v_base_comissao := case when v_is_probono or v_indicator_id is null then 0
    else coalesce(nullif(p_contract->>'base_comissao','')::numeric, 0) end;
  v_commission_percent := case when v_is_probono or v_indicator_id is null then 0
    else coalesce(nullif(p_contract->>'commissionPercent','')::numeric, 0) end;
  v_commission_override := case when v_is_probono or v_indicator_id is null then null
    else nullif(p_contract->>'commission_override_value','')::numeric end;
  if v_contract_value < 0 or v_base_comissao < 0
     or v_commission_percent < 0 or v_commission_percent > 100
     or coalesce(v_commission_override, 0) < 0
     or coalesce(nullif(p_contract->>'gps_value','')::numeric, 0) < 0
     or coalesce(nullif(p_contract->>'gps_paid_value','')::numeric, 0) < 0 then
    return jsonb_build_object('success', false,
      'error', 'Valor negativo ou percentual de comissão fora de 0–100. Nada foi gravado.'); end if;
  -- Comissão nasce no banco: override digitado manda; senão base × %.
  -- Pró-bono e GPS nunca geram comissão.
  v_commission_value := case
    when v_is_probono or v_indicator_id is null then 0
    when v_commission_override is not null then round(v_commission_override, 2)
    else round(v_base_comissao * v_commission_percent / 100.0, 2) end;
  v_installments_count := coalesce(
    nullif(p_contract->>'installmentsCount','')::int,
    jsonb_array_length(p_installments));
  if v_installments_count < 0 then
    return jsonb_build_object('success', false,
      'error', 'Quantidade de parcelas inválida. Nada foi gravado.'); end if;
  v_deferment_status := coalesce(nullif(p_contract->>'inss_deferment_status',''),
    case when coalesce((p_contract->>'inssDeferred')::boolean, false)
         then 'deferido' else 'aguardando' end);
  if v_deferment_status not in ('aguardando','deferido','indeferido','nao_se_aplica') then
    return jsonb_build_object('success', false,
      'error', 'Situação de deferimento inválida. Nada foi gravado.'); end if;
  v_status := coalesce(nullif(btrim(coalesce(p_contract->>'status','')),''), 'Aberto');
  if v_status = 'Cancelado' then
    return jsonb_build_object('success', false,
      'error', 'Cancelar contrato é pela ação de cancelamento, não salvando. Nada foi gravado.'); end if;

  -- FKs conferidas no escopo environment + organization_id.
  if not exists (select 1 from public.clients
                  where id = v_client_id and environment = p_environment
                    and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Cliente fora deste ambiente/organização. Nada foi gravado.'); end if;
  if v_indicator_id is not null and not exists (
       select 1 from public.indicators
        where id = v_indicator_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Indicador fora deste ambiente/organização. Nada foi gravado.'); end if;
  if v_lawyer_id is not null and not exists (
       select 1 from public.lawyers
        where id = v_lawyer_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Advogado fora deste ambiente/organização. Nada foi gravado.'); end if;
  if v_product_id is not null and not exists (
       select 1 from public.products
        where id = v_product_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Produto fora deste ambiente/organização. Nada foi gravado.'); end if;
  if p_disease_ids is not null then
    for v_disease_id in select distinct d from unnest(p_disease_ids) d loop
      if v_disease_id is null or v_disease_id <= 0 or not exists (
           select 1 from public.diseases
            where id = v_disease_id
              and ((environment = p_environment
                    and organization_id = p_organization_id)
                   or (environment is null and organization_id is null))) then
        return jsonb_build_object('success', false,
          'error', 'Doença fora deste ambiente/organização. Nada foi gravado.'); end if;
    end loop;
  end if;

  if p_contract_id is not null then
    select status into v_existing_contract_status from public.contracts
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id for update;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.');
    end if;
    if v_existing_contract_status = 'Cancelado' then
      return jsonb_build_object('success', false,
        'error', 'Contrato cancelado não é editável. Nada foi gravado.'); end if;
  end if;
  if v_status not in ('Aberto','Ativo','Quitado','Pendente','Inadimplente')
     and (p_contract_id is null or v_status is distinct from v_existing_contract_status) then
    return jsonb_build_object('success', false,
      'error', 'Situação do contrato inválida. Nada foi gravado.'); end if;

  -- Pré-validação de TODAS as parcelas antes de qualquer gravação:
  -- parcela nova só de honorários e aberta; parcela existente paga, GPS ou
  -- excedente é imutável; honorário aberto só redesenha o cronograma.
  for v_inst in select * from jsonb_array_elements(p_installments) loop
    if jsonb_typeof(v_inst) <> 'object'
       or coalesce(v_inst->>'amount','') !~ '^[0-9]+(\.[0-9]+)?$'
       or coalesce(v_inst->>'dueDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or coalesce(v_inst->>'installmentNumber','') !~ '^[0-9]+$'
       or (v_inst->>'installmentNumber')::int <= 0
       or (nullif(v_inst->>'interest','') is not null
           and v_inst->>'interest' !~ '^[0-9]+(\.[0-9]+)?$')
       or (nullif(v_inst->>'fine','') is not null
           and v_inst->>'fine' !~ '^[0-9]+(\.[0-9]+)?$')
       or (nullif(v_inst->>'amountPaid','') is not null
           and v_inst->>'amountPaid' !~ '^[0-9]+(\.[0-9]+)?$')
       or (nullif(v_inst->>'awaiting_benefit','') is not null
           and v_inst->>'awaiting_benefit' not in ('true','false')) then
      return jsonb_build_object('success', false,
        'error', 'Parcela inválida (valor, vencimento ou número). Nada foi gravado.');
    end if;
    v_amount := (v_inst->>'amount')::numeric;
    v_due_date := (v_inst->>'dueDate')::date;
    v_kind := coalesce(nullif(v_inst->>'kind',''), 'honorarios');
    v_guide_id := case when coalesce(v_inst->>'gps_guide_id','') ~ '^[0-9]+$'
                       then (v_inst->>'gps_guide_id')::bigint end;
    if nullif(v_inst->>'gps_guide_id','') is not null and v_guide_id is null then
      return jsonb_build_object('success', false,
        'error', 'Guia de GPS inválida na parcela. Nada foi gravado.'); end if;
    if v_kind not in ('honorarios','gps_reembolso','excedente') then
      return jsonb_build_object('success', false, 'error', 'Tipo de parcela inválido. Nada foi gravado.');
    end if;
    v_inst_id := case when coalesce(v_inst->>'id','') ~ '^[0-9]+$'
                      then (v_inst->>'id')::bigint end;
    if nullif(v_inst->>'id','') is not null and v_inst_id is null then
      return jsonb_build_object('success', false,
        'error', 'Parcela inválida. Nada foi gravado.'); end if;

    if v_inst_id is null then
      -- Parcela nova: só honorários. Reembolso GPS nasce na RPC de GPS e
      -- excedente nasce no recebimento — nunca pelo salvamento.
      if v_kind <> 'honorarios' or v_guide_id is not null then
        return jsonb_build_object('success', false,
          'error', 'Parcela nova de GPS/excedente não nasce salvando o contrato. Nada foi gravado.'); end if;
    else
      if p_contract_id is null then
        return jsonb_build_object('success', false,
          'error', 'Parcela existente em contrato novo. Nada foi gravado.'); end if;
      if v_inst_id = any(v_payload_ids) then
        return jsonb_build_object('success', false,
          'error', 'Parcela repetida no salvamento. Nada foi gravado.'); end if;
      v_payload_ids := v_payload_ids || v_inst_id;
      v_existing_kind := null; v_existing_amount_paid := null;
      v_existing_is_excess := null; v_existing_status := null;
      v_existing_number := null; v_existing_amount := null;
      v_existing_due_date := null; v_existing_guide_id := null;
      v_existing_awaiting_benefit := null;
      select kind, "amountPaid", is_excess, status, "installmentNumber",
             amount, "dueDate", gps_guide_id, awaiting_benefit
        into v_existing_kind, v_existing_amount_paid, v_existing_is_excess,
             v_existing_status, v_existing_number, v_existing_amount,
             v_existing_due_date, v_existing_guide_id,
             v_existing_awaiting_benefit
        from public.installments
       where id = v_inst_id and contract_id = p_contract_id
         and environment = p_environment and organization_id = p_organization_id
       for update;
      if not found then
        return jsonb_build_object('success', false,
          'error', 'Parcela fora deste contrato/ambiente/organização. Nada foi gravado.'); end if;
      if coalesce(v_existing_kind,'honorarios') in ('gps_reembolso','excedente')
         or coalesce(v_existing_amount_paid,0) > 0.005
         or coalesce(v_existing_is_excess, false) then
        -- Imutável: o payload tem de devolver a parcela como ela é.
        if abs(v_amount - coalesce(v_existing_amount,0)) > 0.005
           or v_due_date <> v_existing_due_date::date
           or v_kind <> coalesce(v_existing_kind,'honorarios')
           or v_guide_id is distinct from v_existing_guide_id
           or (nullif(v_inst->>'status','') is not null
               and v_inst->>'status' <> v_existing_status)
           or (nullif(v_inst->>'amountPaid','') is not null
               and abs(coalesce((v_inst->>'amountPaid')::numeric,0)
                       - coalesce(v_existing_amount_paid,0)) > 0.005)
           or (v_inst ? 'awaiting_benefit'
               and coalesce((v_inst->>'awaiting_benefit')::boolean, false)
                   is distinct from coalesce(v_existing_awaiting_benefit, false)) then
          return jsonb_build_object('success', false,
            'error', 'Parcela paga, de reembolso GPS ou excedente é imutável na edição. Nada foi gravado.');
        end if;
        if v_guide_id is not null and not exists (
             select 1 from public.contract_gps_guides
              where id = v_guide_id and contract_id = p_contract_id
                and environment = p_environment
                and organization_id = p_organization_id) then
          return jsonb_build_object('success', false,
            'error', 'Guia de GPS fora deste contrato/ambiente/organização. Nada foi gravado.'); end if;
      else
        -- Honorário aberto: cronograma pode mudar, estado financeiro não.
        if v_kind <> 'honorarios' or v_guide_id is not null then
          return jsonb_build_object('success', false,
            'error', 'Parcela de honorários não vira GPS/excedente salvando. Nada foi gravado.'); end if;
      end if;
    end if;
  end loop;

  -- Totais calculados no banco, só de honorários recebidos de verdade.
  if p_contract_id is not null then
    select coalesce(sum("amountPaid"),0) into v_received
      from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce(is_excess,false) = false
       and status not in ('Reabsorvida','Cancelada');
  end if;
  v_received := case when v_is_probono then 0 else v_received end;
  v_receivable := case when v_is_probono then 0
    else greatest(v_contract_value - v_received, 0) end;

  if p_contract_id is null then
    insert into public.contracts (
      client_id, product_id, product, "lawArea", status, "launchDate",
      "contractDate", "processNumber", "contractValue", base_comissao,
      commission_override_value, "paymentMethod", "installmentsCount",
      "isProBono", "isFinanced", financed_by, "contractSigned",
      contract_signed_at, contract_signed_file, "proxySigned",
      proxy_signed_at, proxy_signed_file, "inssProtocol", "inssNB",
      "gpsGenerated", gps_generated_status, "gpsPaid", gps_forecast_date,
      gps_payment_date, gps_value, gps_paid_value, gps_entity,
      "inssDeferred", inss_deferment_status, inss_deferment_date,
      "childbirthDate", rn_birth_date, rn_name, rn_sex, indicator_id,
      lawyer_id, "commissionPercent", "commissionValue", "commissionPaid",
      "amountReceivable", "amountReceived", observations, environment,
      organization_id, created_by, updated_by)
    values (
      v_client_id, v_product_id,
      nullif(btrim(coalesce(p_contract->>'product','')),''),
      nullif(btrim(coalesce(p_contract->>'lawArea','')),''),
      v_status,
      nullif(p_contract->>'launchDate',''),
      nullif(p_contract->>'contractDate',''),
      nullif(btrim(coalesce(p_contract->>'processNumber','')),''),
      v_contract_value, v_base_comissao, v_commission_override,
      nullif(btrim(coalesce(p_contract->>'paymentMethod','')),''),
      v_installments_count,
      v_is_probono, v_is_financed,
      case when v_is_financed
           then nullif(btrim(coalesce(p_contract->>'financed_by','')),'') end,
      v_contract_signed,
      case when v_contract_signed
           then nullif(p_contract->>'contract_signed_at','')::date end,
      case when v_contract_signed
           then nullif(btrim(coalesce(p_contract->>'contract_signed_file','')),'') end,
      v_proxy_signed,
      case when v_proxy_signed
           then nullif(p_contract->>'proxy_signed_at','')::date end,
      case when v_proxy_signed
           then nullif(btrim(coalesce(p_contract->>'proxy_signed_file','')),'') end,
      nullif(btrim(coalesce(p_contract->>'inssProtocol','')),''),
      nullif(btrim(coalesce(p_contract->>'inssNB','')),''),
      coalesce((p_contract->>'gpsGenerated')::boolean, false),
      nullif(btrim(coalesce(p_contract->>'gps_generated_status','')),''),
      coalesce((p_contract->>'gpsPaid')::boolean, false),
      nullif(p_contract->>'gps_forecast_date',''),
      nullif(p_contract->>'gps_payment_date',''),
      nullif(p_contract->>'gps_value','')::numeric,
      nullif(p_contract->>'gps_paid_value','')::numeric,
      nullif(btrim(coalesce(p_contract->>'gps_entity','')),''),
      (v_deferment_status = 'deferido'), v_deferment_status,
      nullif(p_contract->>'inss_deferment_date','')::date,
      nullif(p_contract->>'childbirthDate',''),
      nullif(p_contract->>'rn_birth_date',''),
      nullif(btrim(coalesce(p_contract->>'rn_name','')),''),
      nullif(btrim(coalesce(p_contract->>'rn_sex','')),''),
      v_indicator_id, v_lawyer_id, v_commission_percent, v_commission_value,
      false, v_receivable, v_received,
      nullif(btrim(coalesce(p_contract->>'observations','')),''),
      p_environment, p_organization_id, v_actor, v_actor)
    returning id into v_contract_id;
  else
    v_contract_id := p_contract_id;
    update public.contracts c set
      client_id = v_client_id, product_id = v_product_id,
      product = nullif(btrim(coalesce(p_contract->>'product','')),''),
      "lawArea" = nullif(btrim(coalesce(p_contract->>'lawArea','')),''),
      status = v_status,
      "launchDate" = nullif(p_contract->>'launchDate',''),
      "contractDate" = nullif(p_contract->>'contractDate',''),
      "processNumber" = nullif(btrim(coalesce(p_contract->>'processNumber','')),''),
      "contractValue" = v_contract_value,
      base_comissao = v_base_comissao,
      commission_override_value = v_commission_override,
      "paymentMethod" = nullif(btrim(coalesce(p_contract->>'paymentMethod','')),''),
      "installmentsCount" = v_installments_count,
      "isProBono" = v_is_probono, "isFinanced" = v_is_financed,
      financed_by = case when v_is_financed
        then nullif(btrim(coalesce(p_contract->>'financed_by','')),'') end,
      "contractSigned" = v_contract_signed,
      contract_signed_at = case when v_contract_signed
        then nullif(p_contract->>'contract_signed_at','')::date end,
      contract_signed_file = case when v_contract_signed
        then coalesce(nullif(btrim(coalesce(p_contract->>'contract_signed_file','')),''),
                      c.contract_signed_file) end,
      "proxySigned" = v_proxy_signed,
      proxy_signed_at = case when v_proxy_signed
        then nullif(p_contract->>'proxy_signed_at','')::date end,
      proxy_signed_file = case when v_proxy_signed
        then coalesce(nullif(btrim(coalesce(p_contract->>'proxy_signed_file','')),''),
                      c.proxy_signed_file) end,
      "inssProtocol" = nullif(btrim(coalesce(p_contract->>'inssProtocol','')),''),
      "inssNB" = nullif(btrim(coalesce(p_contract->>'inssNB','')),''),
      "gpsGenerated" = coalesce((p_contract->>'gpsGenerated')::boolean, false),
      gps_generated_status = nullif(btrim(coalesce(p_contract->>'gps_generated_status','')),''),
      "gpsPaid" = coalesce((p_contract->>'gpsPaid')::boolean, false),
      gps_forecast_date = nullif(p_contract->>'gps_forecast_date',''),
      gps_payment_date = nullif(p_contract->>'gps_payment_date',''),
      gps_value = nullif(p_contract->>'gps_value','')::numeric,
      gps_paid_value = nullif(p_contract->>'gps_paid_value','')::numeric,
      gps_entity = nullif(btrim(coalesce(p_contract->>'gps_entity','')),''),
      "inssDeferred" = (v_deferment_status = 'deferido'),
      inss_deferment_status = v_deferment_status,
      inss_deferment_date = nullif(p_contract->>'inss_deferment_date','')::date,
      "childbirthDate" = nullif(p_contract->>'childbirthDate',''),
      rn_birth_date = nullif(p_contract->>'rn_birth_date',''),
      rn_name = nullif(btrim(coalesce(p_contract->>'rn_name','')),''),
      rn_sex = nullif(btrim(coalesce(p_contract->>'rn_sex','')),''),
      indicator_id = v_indicator_id, lawyer_id = v_lawyer_id,
      "commissionPercent" = v_commission_percent,
      "commissionValue" = v_commission_value,
      "amountReceivable" = v_receivable,
      "amountReceived" = v_received,
      observations = nullif(btrim(coalesce(p_contract->>'observations','')),''),
      updated_by = v_actor
     where c.id = p_contract_id and c.environment = p_environment
       and c.organization_id = p_organization_id;
    -- Só honorário aberto fora do novo desenho some; GPS/excedente ficam.
    -- Honorário aberto fora do desenho é substituído em qualquer status
    -- aberto (Aberto/Atrasada/Prorrogada/Prorrogado/Estornado/Estornada/
    -- Parcial/Antecipado/Antecipada sem pagamento):
    -- deixar um Atrasada nº 1 e inserir o novo nº 1 era o 23505.
    -- Paga/GPS/excedente/Cancelada/Reabsorvida nunca são apagadas aqui.
    delete from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(kind,'honorarios') = 'honorarios'
       and coalesce(is_excess,false) = false
       and coalesce("amountPaid",0) <= 0.005
       and status in ('Aberto','Atrasada','Prorrogada','Prorrogado','Estornado','Estornada','Parcial','Antecipado','Antecipada')
       and not (id = any(v_payload_ids));
  end if;

  -- Números ocupados por linhas que ficam (paga/GPS/excedente/cancelada e
  -- qualquer linha fora do pacote). Honorário aberto do pacote é
  -- renumerável: sai temporariamente para -id para troca de número nunca
  -- colidir no meio do caminho.
  select coalesce(array_agg(distinct "installmentNumber"), '{}'),
         coalesce(max("installmentNumber"), 0) + 1
    into v_used_numbers, v_next_number
    from public.installments
   where contract_id = v_contract_id and environment = p_environment
     and organization_id = p_organization_id
     and "installmentNumber" is not null
     and not (id = any(v_payload_ids)
              and coalesce(kind,'honorarios') = 'honorarios'
              and coalesce(is_excess,false) = false
              and coalesce("amountPaid",0) <= 0.005
              and status in ('Aberto','Atrasada','Prorrogada','Prorrogado','Estornado','Estornada','Parcial','Antecipado','Antecipada'));
  update public.installments
     set "installmentNumber" = -id
   where contract_id = v_contract_id and environment = p_environment
     and organization_id = p_organization_id
     and id = any(v_payload_ids)
     and coalesce(kind,'honorarios') = 'honorarios'
     and coalesce(is_excess,false) = false
     and coalesce("amountPaid",0) <= 0.005
     and status in ('Aberto','Atrasada','Prorrogada','Prorrogado','Estornado','Estornada','Parcial','Antecipado','Antecipada');

  for v_inst in select * from jsonb_array_elements(p_installments) loop
    v_inst_id := case when coalesce(v_inst->>'id','') ~ '^[0-9]+$'
                      then (v_inst->>'id')::bigint end;
    -- Número final sem colisão: desejado se livre; senão próximo livre.
    v_final_number := (v_inst->>'installmentNumber')::int;
    if v_final_number = any(v_used_numbers) then
      while v_next_number = any(v_used_numbers) loop
        v_next_number := v_next_number + 1;
      end loop;
      v_final_number := v_next_number;
    end if;
    v_used_numbers := v_used_numbers || v_final_number;
    v_next_number := greatest(v_next_number, v_final_number + 1);
    if v_inst_id is not null then
      v_existing_kind := null; v_existing_amount_paid := null;
      v_existing_is_excess := null; v_existing_status := null;
      v_existing_number := null; v_existing_amount := null;
      v_existing_due_date := null; v_existing_guide_id := null;
      v_existing_awaiting_benefit := null;
      select kind, "amountPaid", is_excess, status, "installmentNumber",
             amount, "dueDate", gps_guide_id, awaiting_benefit
        into v_existing_kind, v_existing_amount_paid, v_existing_is_excess,
             v_existing_status, v_existing_number, v_existing_amount,
             v_existing_due_date, v_existing_guide_id,
             v_existing_awaiting_benefit
        from public.installments
       where id = v_inst_id and contract_id = v_contract_id
         and environment = p_environment and organization_id = p_organization_id;
      if not found then
        raise exception 'Parcela % fora deste contrato/escopo.', v_inst_id;
      end if;
      if coalesce(v_existing_kind,'honorarios') = 'honorarios'
         and coalesce(v_existing_amount_paid,0) <= 0.005
         and not coalesce(v_existing_is_excess, false)
         and coalesce(v_existing_status,'') in ('Aberto','Atrasada','Prorrogada','Prorrogado','Estornado','Estornada','Parcial','Antecipado','Antecipada') then
        -- Honorário aberto: só cronograma. amountPaid, status, kind,
        -- gps_guide_id e is_excess ficam como o banco os tem.
        update public.installments i set
          "installmentNumber" = v_final_number,
          "dueDate" = (v_inst->>'dueDate')::date,
          amount = (v_inst->>'amount')::numeric,
          interest = coalesce(nullif(v_inst->>'interest','')::numeric, i.interest),
          fine = coalesce(nullif(v_inst->>'fine','')::numeric, i.fine),
          updated_by = v_actor
         where i.id = v_inst_id and i.contract_id = v_contract_id
           and i.environment = p_environment
           and i.organization_id = p_organization_id;
      end if;
      -- Paga/GPS/excedente: já conferida na pré-validação, não é tocada.
    else
      -- Parcela nova forçada: aberta, sem pagamento, honorários, sem guia,
      -- sem excedente — o que o payload disser sobre estado é ignorado.
      insert into public.installments (
        contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
        status, environment, organization_id, kind, gps_guide_id,
        gps_competence, awaiting_benefit, is_excess, interest, fine,
        type, updated_by)
      values (
        v_contract_id, v_final_number,
        (v_inst->>'dueDate')::date, (v_inst->>'amount')::numeric, 0,
        'Aberto', p_environment, p_organization_id, 'honorarios', null,
        null, false, false,
        coalesce(nullif(v_inst->>'interest','')::numeric, 0),
        coalesce(nullif(v_inst->>'fine','')::numeric, 0),
        'income', v_actor);
    end if;
  end loop;

  -- Doenças já conferidas no escopo; vínculo gravado com escopo explícito.
  -- O delete é pelo contract_id já conferido neste escopo (a linha filha
  -- pertence a este contrato e a nenhum outro).
  delete from public.contract_diseases where contract_id = v_contract_id;
  if p_disease_ids is not null and array_length(p_disease_ids,1) is not null then
    insert into public.contract_diseases
      (contract_id, disease_id, environment, organization_id)
    select v_contract_id, d, p_environment, p_organization_id
      from (select distinct unnest(p_disease_ids) as d) s;
  end if;

  v_result := jsonb_build_object('success', true, 'contract_id', v_contract_id, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'salvar_contrato',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

-- Receber parcela: idempotência/excedente mantidos, ator conferido com a
-- sessão, contrato e guia de GPS conferidos no escopo. Filha de parcial
-- herda tipo/GPS; excedente nasce kind='excedente' sem comissão.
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
  v_actor bigint;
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
  v_actor := public._seg_contratos_gps_actor(p_user_id, p_environment, p_organization_id);
  if v_actor is null then
    return jsonb_build_object('success', false,
      'error', 'Usuário da sessão não confere com o informado. Nada foi gravado.'); end if;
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
    coalesce(p_payment_method, ''), coalesce(p_interest, 0), coalesce(p_fine, 0), v_actor));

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
  if v_contract_status is null then
    return jsonb_build_object('success', false, 'error', 'Contrato da parcela não encontrado neste ambiente/organização.');
  end if;
  if v_contract_status = 'Cancelado' then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não pode receber parcela.');
  end if;
  if v_inst.gps_guide_id is not null and not exists (
       select 1 from public.contract_gps_guides
        where id = v_inst.gps_guide_id and contract_id = v_inst.contract_id
          and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Guia de GPS fora deste contrato/ambiente/organização.');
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

-- Grants mínimos (M12): revoke all de public, anon e authenticated ANTES
-- de qualquer grant. RPC só para authenticated (escopo, permissão e ator
-- conferidos dentro da função); helper/trigger sem EXECUTE via PostgREST.
revoke all on function public._seg_contratos_gps_actor(bigint, text, uuid) from public, anon, authenticated;
revoke all on function public._gps_sync_guide_from_installment() from public, anon, authenticated;
revoke all on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) from public, anon, authenticated;

grant execute on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) to authenticated;
grant execute on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) to authenticated;

-- Tabelas de GPS: leitura escopada por RLS para authenticated, escrita só
-- via RPC SECURITY DEFINER. Idempotência e backups: nenhum acesso direto.
revoke all on table public.contract_gps_guides from public, anon, authenticated;
revoke all on table public.contract_gps_movements from public, anon, authenticated;
revoke all on table public.contract_gps_events from public, anon, authenticated;
revoke all on table public.app_idempotency_keys from public, anon, authenticated;
revoke all on table public._seg_contratos_gps_backup_20261216 from public, anon, authenticated;
grant select on table public.contract_gps_guides to authenticated;
grant select on table public.contract_gps_movements to authenticated;
grant select on table public.contract_gps_events to authenticated;
grant select, insert, update, delete on table public.contract_gps_guides to service_role;
grant select, insert, update, delete on table public.contract_gps_movements to service_role;
grant select, insert, update, delete on table public.contract_gps_events to service_role;

-- Backups antigos de Contratos/GPS (A7): fecha public/anon/authenticated
-- se existirem. Não apaga nada; expurgo é decisão separada, com prazo.
do $$
begin
  if to_regclass('public.contracts_bkp_contratos_gps_20261216') is not null then
    revoke all on table public.contracts_bkp_contratos_gps_20261216
      from public, anon, authenticated;
  end if;
  if to_regclass('public.installments_bkp_contratos_gps_20261216') is not null then
    revoke all on table public.installments_bkp_contratos_gps_20261216
      from public, anon, authenticated;
  end if;
end $$;

-- Verify embutido: aborta a transação inteira se o endurecimento não
-- estiver de pé (definição sem mass assignment, search_path fixo, grants).
do $$
declare
  v_sig text; v_def text; v_config text[];
begin
  foreach v_sig in array array[
    'app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)',
    'app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)',
    'app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)',
    'app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)',
    'app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)',
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)',
    'app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)',
    'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)',
    '_gps_sync_guide_from_installment()',
    '_seg_contratos_gps_actor(bigint,text,uuid)'
  ] loop
    if to_regprocedure('public.' || v_sig) is null then
      raise exception 'Verify falhou: função % ausente.', v_sig;
    end if;
    v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
    if v_def ilike '%jsonb_populate_record%' then
      raise exception 'Verify falhou: % ainda usa mass assignment.', v_sig;
    end if;
    -- Regressão 23502: salvar contrato nunca insere a linha inteira nem
    -- id/created_at explícitos — identity/sequence e DEFAULT são do banco.
    if v_sig like 'app_salvar_contrato_v2%'
       and (v_def like '%values (v_contract.*)%'
            or v_def like '%values (v_row.*)%'
            or v_def like '%v_contract.id := null%'
            or v_def like '%v_row.id := null%'
            or v_def !~ 'insert into public\.contracts \(\s*client_id'
            or v_def !~ 'insert into public\.installments \(\s*contract_id') then
      raise exception 'Verify falhou: % ainda pode inserir id nulo (23502).', v_sig;
    end if;
    -- Regressão 55000: parcela/contrato existente nunca em record sem
    -- linha atribuída; só escalares inicializados.
    if v_sig like 'app_salvar_contrato_v2%'
       and (v_def like '%v_existing_inst%'
            or v_def like '%v_existing_contract record%'
            or v_def not like '%correcao-parcela-duplicada-record-20261216%'
            or v_def not like '%v_existing_contract_status%') then
      raise exception 'Verify falhou: % ainda usa record indeterminado (55000).', v_sig;
    end if;
    select p.proconfig into v_config from pg_proc p
     where p.oid = to_regprocedure('public.' || v_sig);
    if v_config is null
       or not exists (select 1 from unnest(v_config) c
                       where c like 'search_path=%') then
      raise exception 'Verify falhou: % sem search_path fixo.', v_sig;
    end if;
    if has_function_privilege('anon', 'public.' || v_sig, 'execute') then
      raise exception 'Verify falhou: anon executa %.', v_sig;
    end if;
  end loop;
  if has_function_privilege('authenticated',
       'public._seg_contratos_gps_actor(bigint,text,uuid)', 'execute')
     or has_function_privilege('authenticated',
       'public._gps_sync_guide_from_installment()', 'execute') then
    raise exception 'Verify falhou: helper/trigger executável por authenticated.';
  end if;
  if not has_function_privilege('authenticated',
       'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)', 'execute') then
    raise exception 'Verify falhou: authenticated perdeu EXECUTE das RPCs.';
  end if;
  if has_table_privilege('anon', 'public.contract_gps_guides', 'select')
     or has_table_privilege('authenticated', 'public.contract_gps_guides', 'insert')
     or has_table_privilege('authenticated', 'public.app_idempotency_keys', 'select')
     or has_table_privilege('authenticated',
          'public._seg_contratos_gps_backup_20261216', 'select') then
    raise exception 'Verify falhou: grant direto indevido em tabela de GPS/backup/idempotência.';
  end if;
  if (select count(*) from public._seg_contratos_gps_backup_20261216) < 9 then
    raise exception 'Verify falhou: backup das definições incompleto.';
  end if;
end $$;

commit;
-- Depois: rode o VERIFY de novo e confira a seção "depois". Em seguida,
-- teste em homologação (environment = 'test'): salvar contrato, lançar e
-- pagar guia de GPS, deferir, assinar, prorrogar, receber parcela de
-- reembolso e cancelar contrato sem pagamento — e só então produção.
