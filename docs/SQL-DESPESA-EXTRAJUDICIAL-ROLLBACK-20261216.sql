-- ROLLBACK — correção do tipo 'extrajudicial' (17/12/2026).
-- Restaura EXATAMENTE as definições guardadas pelo FORWARD em
-- public._backup_despesa_extrajudicial_20261217. Aborta sem alterar nada
-- se já houver despesa extrajudicial lançada, se o backup não existir ou
-- se o estado vivo for desconhecido. O backup é mantido para auditoria.
-- Banco único: a estrutura alcança production e test.
begin;

do $$
declare
  v_tipos_antigos constant text[] :=
    array['autenticacao','combustivel','deslocamento','gps','outra','xerox'];
  v_tipos_novos constant text[] :=
    array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox'];
  v_con_def text;
  v_con_tipos text[];
  v_rpc_def text;
  v_rpc_match text[];
  v_rpc_tipos text[];
  v_backup_con text;
  v_backup_rpc text;
  v_backup_con_tipos text[];
  v_backup_rpc_match text[];
  v_backup_rpc_tipos text[];
  v_extrajudiciais bigint;
begin
  if to_regclass('public.contract_expenses') is null then
    raise exception 'Abortado: contract_expenses não existe. Nada foi alterado.';
  end if;
  if to_regprocedure(
       'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)')
     is null then
    raise exception 'Abortado: app_lancar_despesa_financiada (assinatura esperada) não existe. Nada foi alterado.';
  end if;
  if to_regclass('public._backup_despesa_extrajudicial_20261217') is null then
    raise exception 'Abortado: backup da correção não existe. Nada foi alterado.';
  end if;

  perform pg_advisory_xact_lock(hashtext('despesa-extrajudicial-20261217'));
  lock table public.contract_expenses in share row exclusive mode;

  select count(*) into v_extrajudiciais
    from public.contract_expenses
   where type = 'extrajudicial';
  if v_extrajudiciais > 0 then
    raise exception 'Abortado: já há % despesa(s) extrajudicial(is) lançada(s). Nada foi alterado.', v_extrajudiciais;
  end if;

  select constraint_def, function_def
    into v_backup_con, v_backup_rpc
    from public._backup_despesa_extrajudicial_20261217
   where chave = 'contract_expenses_type_check+app_lancar_despesa_financiada';
  if v_backup_con is null or v_backup_rpc is null then
    raise exception 'Abortado: backup da correção está vazio. Nada foi alterado.';
  end if;

  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_backup_con_tipos
    from regexp_matches(v_backup_con, '''([^'']+)''', 'g') as m;
  v_backup_rpc_match := regexp_match(
    v_backup_rpc,
    '(p_type[[:space:]]+not[[:space:]]+in[[:space:]]*\(([^)]*)\))',
    'i');
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_backup_rpc_tipos
    from regexp_matches(coalesce(v_backup_rpc_match[2], ''), '''([^'']+)''', 'g') as m;
  if v_backup_con_tipos not in (v_tipos_antigos, v_tipos_novos)
     or v_backup_rpc_tipos not in (v_tipos_antigos, v_tipos_novos)
     or (v_backup_con_tipos = v_tipos_novos and v_backup_rpc_tipos = v_tipos_novos) then
    raise exception 'Abortado: backup não representa o estado anterior conhecido. Nada foi alterado.';
  end if;

  select pg_get_constraintdef(c.oid)
    into v_con_def
    from pg_constraint c
   where c.conrelid = 'public.contract_expenses'::regclass
     and c.conname = 'contract_expenses_type_check'
     and c.contype = 'c'
     and c.convalidated;
  if v_con_def is null then
    raise exception 'Abortado: contract_expenses_type_check validada não encontrada. Nada foi alterado.';
  end if;
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[])
    into v_con_tipos
    from regexp_matches(v_con_def, '''([^'']+)''', 'g') as m;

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

  if v_con_tipos not in (v_tipos_antigos, v_tipos_novos)
     or v_rpc_tipos not in (v_tipos_antigos, v_tipos_novos) then
    raise exception 'Abortado: estado vivo desconhecido. Nada foi alterado.';
  end if;

  -- Já restaurado: idempotente, sem reescrever nada.
  if v_con_def = v_backup_con and v_rpc_def = v_backup_rpc then
    return;
  end if;
  if not (v_con_tipos = v_tipos_novos and v_rpc_tipos = v_tipos_novos) then
    raise exception 'Abortado: estado vivo não é o corrigido nem o do backup. Nada foi alterado.';
  end if;

  execute v_backup_rpc;

  alter table public.contract_expenses
    drop constraint contract_expenses_type_check;
  execute format(
    'alter table public.contract_expenses add constraint %I %s',
    'contract_expenses_type_check', v_backup_con);

  select pg_get_constraintdef(c.oid)
    into v_con_def
    from pg_constraint c
   where c.conrelid = 'public.contract_expenses'::regclass
     and c.conname = 'contract_expenses_type_check'
     and c.contype = 'c'
     and c.convalidated;
  select pg_get_functiondef(p.oid)
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(
     'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)');
  if v_con_def is distinct from v_backup_con
     or v_rpc_def is distinct from v_backup_rpc then
    raise exception 'Abortado: restauração não conferiu com o backup. Nada foi alterado.';
  end if;
end $$;

commit;

select 'ROLLBACK_OK' as decisao,
       'Rode o VERIFY; esperado PRONTO_PARA_FORWARD.' as proximo_passo;
