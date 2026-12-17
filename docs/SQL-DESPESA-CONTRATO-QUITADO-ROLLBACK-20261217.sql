-- ROLLBACK — despesa financiada em contrato quitado (17/12/2026).
-- Restaura EXATAMENTE as definições da RPC e das travas de status guardadas
-- pelo FORWARD em public._backup_despesa_contrato_quitado_20261217.
-- Aborta sem alterar nada se a reabertura já tiver sido usada (evento com
-- reabertura_despesa_quitado = true), se o backup não existir ou se o
-- estado vivo for desconhecido. O backup é mantido para auditoria.
-- Banco único: a estrutura alcança production e test.
begin;

do $$
declare
  v_rpc_sig constant text :=
    'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)';
  v_marcador constant text := 'despesa-contrato-quitado-20261217';
  v_usos bigint;
  v_rpc_def text;
  v_backup_rpc text;
  r record;
  v_def text;
begin
  if to_regclass('public._backup_despesa_contrato_quitado_20261217') is null then
    raise exception 'Abortado: backup da correção não existe. Nada foi alterado.';
  end if;
  if to_regprocedure(v_rpc_sig) is null then
    raise exception 'Abortado: app_lancar_despesa_financiada (assinatura esperada) não existe. Nada foi alterado.';
  end if;
  if to_regclass('public.contract_gps_events') is null then
    raise exception 'Abortado: contract_gps_events não existe. Nada foi alterado.';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('despesa-contrato-quitado-20261217'));
  lock table public.contracts in share row exclusive mode;
  lock table public.contract_expenses in share row exclusive mode;
  lock table public.installments in share row exclusive mode;

  select count(*) into v_usos
    from public.contract_gps_events
   where coalesce((metadata ->> 'reabertura_despesa_quitado')::boolean,
                  false);
  if v_usos > 0 then
    raise exception 'Abortado: a reabertura por despesa já foi usada % vez(es). Nada foi alterado.', v_usos;
  end if;

  select definicao into v_backup_rpc
    from public._backup_despesa_contrato_quitado_20261217
   where chave = 'rpc:app_lancar_despesa_financiada';
  if v_backup_rpc is null then
    raise exception 'Abortado: backup da RPC está vazio. Nada foi alterado.';
  end if;
  if not exists (
    select 1 from public._backup_despesa_contrato_quitado_20261217
     where tipo = 'trava'
  ) then
    raise exception 'Abortado: backup das travas está vazio. Nada foi alterado.';
  end if;

  select replace(pg_get_functiondef(p.oid), chr(13), '')
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(v_rpc_sig);
  if v_rpc_def is distinct from replace(v_backup_rpc, chr(13), '')
     and v_rpc_def not ilike '%' || v_marcador || '%' then
    raise exception 'Abortado: RPC viva não é a corrigida nem a do backup. Nada foi alterado.';
  end if;

  for r in
    select chave, nome, assinatura, definicao
      from public._backup_despesa_contrato_quitado_20261217
     where tipo = 'trava'
     order by nome, assinatura
  loop
    select replace(pg_get_functiondef(p.oid), chr(13), '')
      into v_def
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = r.nome
       and pg_get_function_identity_arguments(p.oid) = r.assinatura;
    if v_def is null then
      raise exception 'Abortado: trava % (%) não existe mais. Nada foi alterado.', r.nome, r.assinatura;
    end if;
    if v_def is distinct from replace(r.definicao, chr(13), '')
       and v_def not ilike '%' || v_marcador || '%' then
      raise exception 'Abortado: trava % viva não é a corrigida nem a do backup. Nada foi alterado.', r.nome;
    end if;
  end loop;

  -- Já restaurado: idempotente, sem reescrever nada.
  if v_rpc_def = replace(v_backup_rpc, chr(13), '')
     and not exists (
       select 1
         from public._backup_despesa_contrato_quitado_20261217 b
         join pg_proc p
           on p.proname = b.nome
          and pg_get_function_identity_arguments(p.oid) = b.assinatura
         join pg_namespace n
           on n.oid = p.pronamespace and n.nspname = 'public'
        where b.tipo = 'trava'
          and replace(pg_get_functiondef(p.oid), chr(13), '')
              is distinct from replace(b.definicao, chr(13), '')
     ) then
    return;
  end if;

  for r in
    select chave, nome, assinatura, definicao
      from public._backup_despesa_contrato_quitado_20261217
     where tipo = 'trava'
     order by nome, assinatura
  loop
    execute r.definicao;
  end loop;
  execute v_backup_rpc;

  select replace(pg_get_functiondef(p.oid), chr(13), '')
    into v_rpc_def
    from pg_proc p
   where p.oid = to_regprocedure(v_rpc_sig);
  if v_rpc_def is distinct from replace(v_backup_rpc, chr(13), '') then
    raise exception 'Abortado: restauração da RPC não conferiu com o backup. Nada foi alterado.';
  end if;
  for r in
    select chave, nome, assinatura, definicao
      from public._backup_despesa_contrato_quitado_20261217
     where tipo = 'trava'
     order by nome, assinatura
  loop
    select replace(pg_get_functiondef(p.oid), chr(13), '')
      into v_def
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = r.nome
       and pg_get_function_identity_arguments(p.oid) = r.assinatura;
    if v_def is distinct from replace(r.definicao, chr(13), '') then
      raise exception 'Abortado: restauração da trava % não conferiu com o backup. Nada foi alterado.', r.nome;
    end if;
  end loop;
end $$;

commit;

select 'ROLLBACK_OK' as decisao,
       'Rode o VERIFY; esperado PRONTO_PARA_FORWARD.' as proximo_passo;
