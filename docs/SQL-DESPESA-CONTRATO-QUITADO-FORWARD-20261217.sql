-- FORWARD — despesa financiada em contrato quitado (17/12/2026).
-- Corrige o 400 vivo P0001 "Não é possível reabrir um contrato quitado."
-- sem afrouxar a trava geral de status:
--   * a RPC continua sendo a operação avulsa aprovada: só insere a despesa
--     e a parcela própria de reembolso em aberto; nenhuma parcela paga é
--     atualizada, apagada ou renumerada;
--   * imediatamente antes de voltar o contrato Quitado -> Aberto, a RPC
--     grava um marcador TRANSACIONAL com environment + organization_id +
--     contrato + despesa + parcela recém-criadas e apaga o marcador logo
--     depois do UPDATE;
--   * a trava viva de status só aceita a transição com esse marcador exato,
--     com a despesa/parcela de reembolso em aberto conferindo no mesmo
--     escopo e com somente status/isFinanced/financed_by (e carimbos de
--     auditoria) mudando no contrato. Reabrir direto, com marcador forjado
--     ou sem despesa nova continua barrado pela regra original.
-- Banco único: a estrutura alcança production e test; nenhum dado é
-- alterado por este FORWARD. Transação única, idempotente, com backup das
-- definições anteriores da RPC e das travas em
-- public._backup_despesa_contrato_quitado_20261217 (RLS ligada e revogado
-- de public/anon/authenticated). Definição desconhecida aborta sem
-- alterar nada. Rode o VERIFY antes e depois.
begin;

do $$
declare
  v_rpc_sig constant text :=
    'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)';
  v_marcador constant text := 'despesa-contrato-quitado-20261217';
  v_rpc_def text;
  v_rpc_nova text;
  v_guardas int;
  v_guardas_corrigidas int;
  v_backup_rpc text;
  r record;
  v_def text;
  v_nova text;
  v_as_pos int;
  v_dollar text;
  v_body_pos int;
  v_tail text;
  v_begin_pos int;
  v_permissao text;
begin
  if to_regclass('public.contracts') is null
     or to_regclass('public.contract_expenses') is null
     or to_regclass('public.installments') is null
     or to_regclass('public.contract_gps_events') is null then
    raise exception 'Abortado: tabelas de contratos/despesas/parcelas/eventos ausentes. Nada foi alterado.';
  end if;
  if to_regprocedure(v_rpc_sig) is null then
    raise exception 'Abortado: app_lancar_despesa_financiada (assinatura esperada) não existe. Nada foi alterado.';
  end if;
  if exists (
    select 1
      from (values
        ('contracts','id'),('contracts','environment'),
        ('contracts','organization_id'),('contracts','status'),
        ('contracts','isFinanced'),('contracts','financed_by'),
        ('contract_expenses','id'),('contract_expenses','contract_id'),
        ('contract_expenses','environment'),
        ('contract_expenses','organization_id'),
        ('contract_expenses','status'),
        ('installments','id'),('installments','contract_id'),
        ('installments','environment'),('installments','organization_id'),
        ('installments','status'),('installments','amountPaid'),
        ('installments','kind'),('installments','gps_guide_id'),
        ('installments','expense_id'),
        ('contract_gps_events','metadata')
      ) req(tabela, coluna)
     where not exists (
       select 1 from information_schema.columns c
        where c.table_schema = 'public'
          and c.table_name = req.tabela
          and c.column_name = req.coluna)
  ) then
    raise exception 'Abortado: colunas esperadas ausentes. Nada foi alterado.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('despesa-contrato-quitado-20261217'));
  lock table public.contracts in share row exclusive mode;
  lock table public.contract_expenses in share row exclusive mode;
  lock table public.installments in share row exclusive mode;

  select replace(pg_get_functiondef(p.oid), chr(13), '')
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(v_rpc_sig);
  if v_rpc_def is null
     or v_rpc_def not ilike '%update public.contracts%'
     or v_rpc_def not ilike '%"isFinanced"%'
     or v_rpc_def not ilike '%v_expense_id%'
     or v_rpc_def not ilike '%v_installment_id%'
     or v_rpc_def not ilike '%p_environment%'
     or v_rpc_def not ilike '%p_organization_id%'
     or v_rpc_def not ilike '%p_contract_id%' then
    raise exception 'Abortado: definição viva da RPC é desconhecida. Nada foi alterado.';
  end if;

  -- Travas candidatas: somente funções de gatilho ligadas a contracts e
  -- reconhecíveis pela proteção de status/mensagem viva. Se uma delas
  -- também estiver ligada a outra tabela, não mexemos às cegas.
  select count(distinct p.oid),
         count(distinct p.oid) filter (
           where pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%')
    into v_guardas, v_guardas_corrigidas
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
   where t.tgrelid = 'public.contracts'::regclass
     and not t.tgisinternal
     and n.nspname = 'public'
     and (
       p.proname = 'fn_protect_contracts_status'
       or pg_get_functiondef(p.oid)
            ilike '%Não é possível reabrir um contrato quitado%'
       or pg_get_functiondef(p.oid)
            ilike '%Nao e possivel reabrir um contrato quitado%'
       or (pg_get_functiondef(p.oid) ilike '%reabrir%'
           and pg_get_functiondef(p.oid) ilike '%quitado%')
       or pg_get_functiondef(p.oid)
            ilike '%alterar um contrato já quitado%'
       or pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%'
     );
  if coalesce(v_guardas, 0) = 0 then
    raise exception 'Abortado: nenhuma trava de status conhecida em contracts. Rode o VERIFY e mande a linha. Nada foi alterado.';
  end if;
  if exists (
    select 1
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
     where not t.tgisinternal
       and t.tgrelid <> 'public.contracts'::regclass
       and p.oid in (
         select distinct p2.oid
           from pg_trigger t2
           join pg_proc p2 on p2.oid = t2.tgfoid
           join pg_namespace n2 on n2.oid = p2.pronamespace
          where t2.tgrelid = 'public.contracts'::regclass
            and not t2.tgisinternal
            and n2.nspname = 'public'
            and (
              p2.proname = 'fn_protect_contracts_status'
              or pg_get_functiondef(p2.oid)
                   ilike '%Não é possível reabrir um contrato quitado%'
              or pg_get_functiondef(p2.oid)
                   ilike '%Nao e possivel reabrir um contrato quitado%'
              or (pg_get_functiondef(p2.oid) ilike '%reabrir%'
                  and pg_get_functiondef(p2.oid) ilike '%quitado%')
              or pg_get_functiondef(p2.oid)
                   ilike '%alterar um contrato já quitado%'
              or pg_get_functiondef(p2.oid) ilike '%' || v_marcador || '%'
            )
       )
  ) then
    raise exception 'Abortado: trava candidata também está ligada a outra tabela. Nada foi alterado.';
  end if;

  -- Backup das definições ANTES de mexer. Reaplicar nunca sobrescreve o
  -- original; backup divergente do estado ainda não corrigido aborta.
  create table if not exists
    public._backup_despesa_contrato_quitado_20261217 (
      chave text primary key,
      tipo text not null,
      nome text not null,
      assinatura text not null,
      definicao text not null,
      criado_em timestamptz not null default now()
    );
  alter table public._backup_despesa_contrato_quitado_20261217
    enable row level security;
  revoke all on table public._backup_despesa_contrato_quitado_20261217
    from public, anon, authenticated;

  select definicao into v_backup_rpc
    from public._backup_despesa_contrato_quitado_20261217
   where chave = 'rpc:app_lancar_despesa_financiada';
  if v_backup_rpc is not null
     and v_rpc_def not ilike '%' || v_marcador || '%'
     and replace(v_backup_rpc, chr(13), '') is distinct from v_rpc_def then
    raise exception 'Abortado: já existe backup da RPC diferente do estado vivo. Nada foi alterado.';
  end if;
  if v_backup_rpc is null
     and v_rpc_def not ilike '%' || v_marcador || '%' then
    insert into public._backup_despesa_contrato_quitado_20261217
      (chave, tipo, nome, assinatura, definicao)
    values (
      'rpc:app_lancar_despesa_financiada', 'rpc',
      'app_lancar_despesa_financiada',
      'bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid',
      v_rpc_def);
  end if;

  for r in
    select distinct p.oid, p.proname,
           pg_get_function_identity_arguments(p.oid) as argumentos,
           replace(pg_get_functiondef(p.oid), chr(13), '') as definicao
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
      join pg_namespace n on n.oid = p.pronamespace
     where t.tgrelid = 'public.contracts'::regclass
       and not t.tgisinternal
       and n.nspname = 'public'
       and (
         p.proname = 'fn_protect_contracts_status'
         or pg_get_functiondef(p.oid)
              ilike '%Não é possível reabrir um contrato quitado%'
         or pg_get_functiondef(p.oid)
              ilike '%Nao e possivel reabrir um contrato quitado%'
         or (pg_get_functiondef(p.oid) ilike '%reabrir%'
             and pg_get_functiondef(p.oid) ilike '%quitado%')
         or pg_get_functiondef(p.oid)
              ilike '%alterar um contrato já quitado%'
         or pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%'
       )
     order by p.proname, argumentos
  loop
    select definicao into v_def
      from public._backup_despesa_contrato_quitado_20261217
     where chave = 'trava:' || r.proname || '(' || r.argumentos || ')';
    if v_def is not null
       and r.definicao not ilike '%' || v_marcador || '%'
       and replace(v_def, chr(13), '') is distinct from r.definicao then
      raise exception 'Abortado: já existe backup da trava % diferente do estado vivo. Nada foi alterado.', r.proname;
    end if;
    if v_def is null
       and r.definicao not ilike '%' || v_marcador || '%' then
      insert into public._backup_despesa_contrato_quitado_20261217
        (chave, tipo, nome, assinatura, definicao)
      values (
        'trava:' || r.proname || '(' || r.argumentos || ')',
        'trava', r.proname, r.argumentos, r.definicao);
    end if;

    -- Definição dos gatilhos também guardada para auditoria/rollback.
    insert into public._backup_despesa_contrato_quitado_20261217
      (chave, tipo, nome, assinatura, definicao)
    select 'gatilho:' || t.tgname, 'gatilho', t.tgname,
           r.proname || '(' || r.argumentos || ')',
           pg_get_triggerdef(t.oid)
      from pg_trigger t
     where t.tgrelid = 'public.contracts'::regclass
       and not t.tgisinternal
       and t.tgfoid = r.oid
    on conflict (chave) do nothing;
  end loop;

  -- RPC: marcador transacional só ao redor do UPDATE que reabre o
  -- contrato, e marca no evento se a reabertura foi usada (rollback).
  if v_rpc_def not ilike '%' || v_marcador || '%' then
    v_rpc_nova := regexp_replace(
      v_rpc_def,
      '(update[[:space:]]+public\.contracts[[:space:]]+set[[:space:]]+"isFinanced".*?organization_id[[:space:]]*=[[:space:]]*p_organization_id[[:space:]]*;)',
      'perform set_config(''app.despesa_financiada_reabertura'', '
        || 'p_environment || ''|'' || p_organization_id::text || ''|'' '
        || '|| p_contract_id::text || ''|'' || v_expense_id::text '
        || '|| ''|'' || v_installment_id::text, true); '
        || '-- ' || v_marcador || chr(10)
        || '  \1' || chr(10)
        || '  perform set_config(''app.despesa_financiada_reabertura'', '''', true);',
      'is');
    if v_rpc_nova = v_rpc_def
       or v_rpc_nova not ilike '%app.despesa_financiada_reabertura%' then
      raise exception 'Abortado: âncora do UPDATE do contrato na RPC não conferiu. Nada foi alterado.';
    end if;
    v_rpc_def := v_rpc_nova;
    v_rpc_nova := regexp_replace(
      v_rpc_def,
      '(''advanced_by''[[:space:]]*,[[:space:]]*p_advanced_by)',
      '\1, ''reabertura_despesa_quitado'', '
        || '(v_contract.status = ''Quitado'')',
      'is');
    if v_rpc_nova = v_rpc_def
       or v_rpc_nova not ilike '%reabertura_despesa_quitado%' then
      raise exception 'Abortado: âncora do evento da RPC não conferiu. Nada foi alterado.';
    end if;
    execute v_rpc_nova;
  end if;

  -- Travas: permissão estreita inserida no início do corpo, preservando
  -- integralmente a regra original para todo o resto.
  v_permissao :=
    chr(10)
    || '  -- ' || v_marcador || ': só a despesa avulsa recém-inserida reabre.' || chr(10)
    || '  if tg_op = ''UPDATE'' and tg_table_name = ''contracts''' || chr(10)
    || '     and lower(btrim(coalesce(old.status, ''''))) = ''quitado''' || chr(10)
    || '     and lower(btrim(coalesce(new.status, ''''))) = ''aberto''' || chr(10)
    || '     and coalesce(new."isFinanced", false)' || chr(10)
    || '     and split_part(coalesce(current_setting(''app.despesa_financiada_reabertura'', true), ''''), ''|'', 1) = old.environment' || chr(10)
    || '     and split_part(coalesce(current_setting(''app.despesa_financiada_reabertura'', true), ''''), ''|'', 2) = old.organization_id::text' || chr(10)
    || '     and split_part(coalesce(current_setting(''app.despesa_financiada_reabertura'', true), ''''), ''|'', 3) = old.id::text' || chr(10)
    || '     and split_part(coalesce(current_setting(''app.despesa_financiada_reabertura'', true), ''''), ''|'', 4) ~ ''^[0-9]+$''' || chr(10)
    || '     and split_part(coalesce(current_setting(''app.despesa_financiada_reabertura'', true), ''''), ''|'', 5) ~ ''^[0-9]+$''' || chr(10)
    || '     and not exists (' || chr(10)
    || '       select 1 from jsonb_object_keys(to_jsonb(new)) k' || chr(10)
    || '        where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k' || chr(10)
    || '          and k not in (''status'', ''isFinanced'', ''financed_by'', ''updated_at'', ''updated_by''))' || chr(10)
    || '     and exists (' || chr(10)
    || '       select 1' || chr(10)
    || '         from public.contract_expenses e' || chr(10)
    || '         join public.installments i' || chr(10)
    || '           on i.id = split_part(current_setting(''app.despesa_financiada_reabertura'', true), ''|'', 5)::bigint' || chr(10)
    || '          and i.expense_id = e.id' || chr(10)
    || '        where e.id = split_part(current_setting(''app.despesa_financiada_reabertura'', true), ''|'', 4)::bigint' || chr(10)
    || '          and e.contract_id = old.id' || chr(10)
    || '          and e.environment = old.environment' || chr(10)
    || '          and e.organization_id = old.organization_id' || chr(10)
    || '          and e.status = ''aguardando_reembolso''' || chr(10)
    || '          and i.contract_id = old.id' || chr(10)
    || '          and i.environment = old.environment' || chr(10)
    || '          and i.organization_id = old.organization_id' || chr(10)
    || '          and coalesce(i.kind, ''honorarios'') = ''gps_reembolso''' || chr(10)
    || '          and i.gps_guide_id is null' || chr(10)
    || '          and i.status in (''Aberto'', ''Atrasada'', ''Prorrogada'', ''Prorrogado'')' || chr(10)
    || '          and coalesce(i."amountPaid", 0) = 0)' || chr(10)
    || '  then' || chr(10)
    || '    return new;' || chr(10)
    || '  end if;' || chr(10);

  for r in
    select distinct p.oid, p.proname,
           pg_get_function_identity_arguments(p.oid) as argumentos,
           replace(pg_get_functiondef(p.oid), chr(13), '') as definicao
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
      join pg_namespace n on n.oid = p.pronamespace
     where t.tgrelid = 'public.contracts'::regclass
       and not t.tgisinternal
       and n.nspname = 'public'
       and (
         p.proname = 'fn_protect_contracts_status'
         or pg_get_functiondef(p.oid)
              ilike '%Não é possível reabrir um contrato quitado%'
         or pg_get_functiondef(p.oid)
              ilike '%Nao e possivel reabrir um contrato quitado%'
         or (pg_get_functiondef(p.oid) ilike '%reabrir%'
             and pg_get_functiondef(p.oid) ilike '%quitado%')
         or pg_get_functiondef(p.oid)
              ilike '%alterar um contrato já quitado%'
         or pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%'
       )
     order by p.proname, argumentos
  loop
    if r.definicao ilike '%' || v_marcador || '%' then
      continue;
    end if;
    v_as_pos := greatest(
      position(' as $' in lower(r.definicao)),
      position(chr(10) || 'as $' in lower(r.definicao)));
    if v_as_pos = 0 then
      raise exception 'Abortado: corpo da trava % em formato desconhecido. Nada foi alterado.', r.proname;
    end if;
    v_tail := substring(r.definicao from v_as_pos);
    v_dollar := (regexp_match(
      v_tail, '\$[A-Za-z_][A-Za-z0-9_]*\$|\$\$'))[1];
    if v_dollar is null then
      raise exception 'Abortado: delimitador do corpo da trava % não encontrado. Nada foi alterado.', r.proname;
    end if;
    v_body_pos := v_as_pos + position(v_dollar in v_tail)
                  + length(v_dollar) - 1;
    v_tail := substring(r.definicao from v_body_pos);
    if v_tail !~* '\mbegin\M' then
      raise exception 'Abortado: BEGIN da trava % não encontrado. Nada foi alterado.', r.proname;
    end if;
    v_begin_pos := v_body_pos
      + position('begin' in lower(v_tail)) + length('begin') - 1;
    v_nova := substring(r.definicao from 1 for v_begin_pos)
              || v_permissao
              || substring(r.definicao from v_begin_pos + 1);
    if v_nova = r.definicao
       or v_nova not ilike '%' || v_marcador || '%' then
      raise exception 'Abortado: inserção da permissão na trava % não conferiu. Nada foi alterado.', r.proname;
    end if;
    execute v_nova;
  end loop;

  -- Conferência dentro da mesma transação: só commita corrigido.
  select replace(pg_get_functiondef(p.oid), chr(13), '')
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(v_rpc_sig);
  if v_rpc_def not ilike '%' || v_marcador || '%'
     or v_rpc_def not ilike '%app.despesa_financiada_reabertura%'
     or v_rpc_def not ilike '%reabertura_despesa_quitado%' then
    raise exception 'Abortado: RPC não conferiu depois da correção. Nada foi alterado.';
  end if;
  select count(distinct p.oid),
         count(distinct p.oid) filter (
           where pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%')
    into v_guardas, v_guardas_corrigidas
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
   where t.tgrelid = 'public.contracts'::regclass
     and not t.tgisinternal
     and n.nspname = 'public'
     and (
       p.proname = 'fn_protect_contracts_status'
       or pg_get_functiondef(p.oid)
            ilike '%Não é possível reabrir um contrato quitado%'
       or pg_get_functiondef(p.oid)
            ilike '%Nao e possivel reabrir um contrato quitado%'
       or (pg_get_functiondef(p.oid) ilike '%reabrir%'
           and pg_get_functiondef(p.oid) ilike '%quitado%')
       or pg_get_functiondef(p.oid)
            ilike '%alterar um contrato já quitado%'
       or pg_get_functiondef(p.oid) ilike '%' || v_marcador || '%'
     );
  if coalesce(v_guardas, 0) = 0
     or v_guardas_corrigidas is distinct from v_guardas then
    raise exception 'Abortado: trava de status não conferiu depois da correção. Nada foi alterado.';
  end if;
  if has_table_privilege(
       'anon', 'public._backup_despesa_contrato_quitado_20261217', 'select')
     or has_table_privilege(
       'authenticated',
       'public._backup_despesa_contrato_quitado_20261217', 'select') then
    raise exception 'Abortado: backup da correção ficou legível. Nada foi alterado.';
  end if;
end $$;

commit;

select 'APLICADO_OK' as decisao,
       'Rode o VERIFY de novo; esperado APLICADO_OK. Depois reteste a despesa no contrato quitado em homologação.' as proximo_passo;
