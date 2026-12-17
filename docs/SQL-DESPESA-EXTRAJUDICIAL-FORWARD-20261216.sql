-- FORWARD — correção do tipo 'extrajudicial' (17/12/2026).
-- Corrige o 400 vivo 23514 em contract_expenses_type_check: a constraint
-- viva ficou sem 'extrajudicial', embora tela e RPC já aceitem o tipo.
-- Banco único: a estrutura alcança production e test. Nenhum dado de
-- despesa é alterado; só a lista de tipos da constraint e, se ainda estiver
-- antiga, a mesma lista dentro da RPC app_lancar_despesa_financiada.
-- Transação única, idempotente, com backup das definições anteriores em
-- public._backup_despesa_extrajudicial_20261217 (revogado de
-- public/anon/authenticated). Qualquer definição desconhecida aborta sem
-- alterar nada. Rode o VERIFY antes e depois.
begin;

do $$
declare
  v_tipos_antigos constant text[] :=
    array['autenticacao','combustivel','deslocamento','gps','outra','xerox'];
  v_tipos_novos constant text[] :=
    array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox'];
  v_con_def text;
  v_con_validada boolean;
  v_con_tipos text[];
  v_rpc_def text;
  v_rpc_match text[];
  v_rpc_tipos text[];
  v_rpc_nova text;
  v_backup_con text;
  v_backup_rpc text;
  v_invalidas bigint;
begin
  if to_regclass('public.contract_expenses') is null then
    raise exception 'Abortado: contract_expenses não existe. Nada foi alterado.';
  end if;
  if to_regprocedure(
       'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)')
     is null then
    raise exception 'Abortado: app_lancar_despesa_financiada (assinatura esperada) não existe. Nada foi alterado.';
  end if;

  -- Uma correção por vez e nenhuma inserção concorrente durante a troca
  -- da constraint.
  perform pg_advisory_xact_lock(hashtext('despesa-extrajudicial-20261217'));
  lock table public.contract_expenses in share row exclusive mode;

  select pg_get_constraintdef(c.oid), c.convalidated
    into v_con_def, v_con_validada
    from pg_constraint c
   where c.conrelid = 'public.contract_expenses'::regclass
     and c.conname = 'contract_expenses_type_check'
     and c.contype = 'c';
  if v_con_def is null then
    raise exception 'Abortado: contract_expenses_type_check não encontrada. Nada foi alterado.';
  end if;
  if not coalesce(v_con_validada, false) then
    raise exception 'Abortado: contract_expenses_type_check não está validada. Nada foi alterado.';
  end if;

  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_con_tipos
    from regexp_matches(v_con_def, '''([^'']+)''', 'g') as m;
  if v_con_tipos not in (v_tipos_antigos, v_tipos_novos) then
    raise exception 'Abortado: lista viva da constraint é desconhecida (%). Nada foi alterado.', v_con_tipos;
  end if;

  select pg_get_functiondef(p.oid)
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(
     'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)');
  v_rpc_match := regexp_match(
    v_rpc_def,
    '(p_type[[:space:]]+not[[:space:]]+in[[:space:]]*\(([^)]*)\))',
    'i');
  if v_rpc_match is null then
    raise exception 'Abortado: lista de tipos da RPC não encontrada. Nada foi alterado.';
  end if;
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_rpc_tipos
    from regexp_matches(coalesce(v_rpc_match[2], ''), '''([^'']+)''', 'g') as m;
  if v_rpc_tipos not in (v_tipos_antigos, v_tipos_novos) then
    raise exception 'Abortado: lista viva da RPC é desconhecida (%). Nada foi alterado.', v_rpc_tipos;
  end if;

  select count(*) into v_invalidas
    from public.contract_expenses
   where type is null
      or type not in ('gps','autenticacao','xerox','deslocamento',
                      'combustivel','extrajudicial','outra');
  if v_invalidas > 0 then
    raise exception 'Abortado: % despesa(s) com tipo fora da lista conhecida. Nada foi alterado.', v_invalidas;
  end if;

  -- Backup das definições ANTES de mexer. Se já estiver tudo corrigido e
  -- não houver backup, não inventamos um backup da versão nova como se
  -- fosse a antiga: a tabela nasce vazia e o VERIFY mostra isso.
  create table if not exists public._backup_despesa_extrajudicial_20261217 (
    chave text primary key,
    constraint_def text not null,
    function_def text not null,
    criado_em timestamptz not null default now()
  );
  alter table public._backup_despesa_extrajudicial_20261217
    enable row level security;
  revoke all on table public._backup_despesa_extrajudicial_20261217
    from public, anon, authenticated;

  select constraint_def, function_def
    into v_backup_con, v_backup_rpc
    from public._backup_despesa_extrajudicial_20261217
   where chave = 'contract_expenses_type_check+app_lancar_despesa_financiada';

  if v_backup_con is not null
     and not (v_con_tipos = v_tipos_novos and v_rpc_tipos = v_tipos_novos)
     and (v_backup_con is distinct from v_con_def
          or v_backup_rpc is distinct from v_rpc_def) then
    raise exception 'Abortado: já existe backup diferente do estado vivo. Nada foi alterado.';
  end if;

  if v_backup_con is null
     and not (v_con_tipos = v_tipos_novos and v_rpc_tipos = v_tipos_novos) then
    insert into public._backup_despesa_extrajudicial_20261217
      (chave, constraint_def, function_def)
    values
      ('contract_expenses_type_check+app_lancar_despesa_financiada',
       v_con_def, v_rpc_def);
  end if;

  if v_con_tipos = v_tipos_antigos then
    alter table public.contract_expenses
      drop constraint contract_expenses_type_check;
    alter table public.contract_expenses
      add constraint contract_expenses_type_check
      check (type in ('gps','autenticacao','xerox','deslocamento',
                      'combustivel','extrajudicial','outra'));
  end if;

  if v_rpc_tipos = v_tipos_antigos then
    v_rpc_nova := replace(
      v_rpc_def,
      v_rpc_match[1],
      'p_type not in (''gps'',''autenticacao'',''xerox'',''deslocamento'',''combustivel'',''extrajudicial'',''outra'')');
    if v_rpc_nova = v_rpc_def then
      raise exception 'Abortado: troca da lista da RPC não conferiu. Nada foi alterado.';
    end if;
    execute v_rpc_nova;
  end if;

  -- Conferência dentro da mesma transação: só commita corrigido.
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_con_tipos
    from pg_constraint c,
         regexp_matches(pg_get_constraintdef(c.oid), '''([^'']+)''', 'g') as m
   where c.conrelid = 'public.contract_expenses'::regclass
     and c.conname = 'contract_expenses_type_check'
     and c.contype = 'c'
     and c.convalidated;
  if v_con_tipos is distinct from v_tipos_novos then
    raise exception 'Abortado: constraint não conferiu depois da troca. Nada foi alterado.';
  end if;

  select pg_get_functiondef(p.oid)
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(
     'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)');
  v_rpc_match := regexp_match(
    v_rpc_def,
    '(p_type[[:space:]]+not[[:space:]]+in[[:space:]]*\(([^)]*)\))',
    'i');
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_rpc_tipos
    from regexp_matches(coalesce(v_rpc_match[2], ''), '''([^'']+)''', 'g') as m;
  if v_rpc_tipos is distinct from v_tipos_novos then
    raise exception 'Abortado: RPC não conferiu depois da troca. Nada foi alterado.';
  end if;
end $$;

commit;

select 'APLICADO_OK' as decisao,
       'Rode o VERIFY de novo; esperado APLICADO_OK.' as proximo_passo;
