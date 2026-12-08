-- ============================================================================
-- Retenção v2.1 - prévia com o intervalo real da trilha (08/12/2026)
--
-- A prévia antiga devolvia apenas os registros QUE SERIAM EXCLUÍDOS. Quando
-- nada estava fora do prazo, a tela mostrava "mais antigo: —", parecendo
-- defeito. Agora ela também devolve o total e o intervalo ATUAL do alvo
-- (dataset_total/dataset_oldest/dataset_newest), permitindo explicar que a
-- trilha ainda não tem registros além da retenção.
--
-- Somente leitura; nenhum dado é apagado. Idempotente.
-- ============================================================================

create or replace function public.app_retention_preview(
  p_session_id uuid,
  p_target text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_is_super boolean;
  v_scope uuid[];
  v_org uuid;
  v_env text;
  v_total bigint := 0;
  v_oldest timestamptz;
  v_newest timestamptz;
  v_dataset_total bigint := 0;
  v_dataset_oldest timestamptz;
  v_dataset_newest timestamptz;
  v_cutoff timestamptz;
  v_from timestamptz := p_from;
  v_to timestamptz := least(coalesce(p_to, now()), now());
  v_days int := greatest(coalesce(p_days, 365), 90);
begin
  v_payload := public._access_require_reader(p_session_id);
  v_is_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_scope := public._access_org_scope((v_payload->>'id')::bigint, v_is_super);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id;

  if p_target = 'audit' then
    if v_from is null then
      v_from := '-infinity'::timestamptz;
    end if;

    select count(*), min(performed_at), max(performed_at)
      into v_total, v_oldest, v_newest
      from public.audit_logs
     where performed_at >= v_from
       and performed_at <= v_to
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

    select count(*), min(performed_at), max(performed_at)
      into v_dataset_total, v_dataset_oldest, v_dataset_newest
      from public.audit_logs
     where (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

  elsif p_target = 'access' then
    v_cutoff := now() - make_interval(days => v_days);

    select count(*), min(occurred_at), max(occurred_at)
      into v_total, v_oldest, v_newest
      from public.access_events
     where occurred_at < v_cutoff
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

    select count(*), min(occurred_at), max(occurred_at)
      into v_dataset_total, v_dataset_oldest, v_dataset_newest
      from public.access_events
     where (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

  else
    raise exception 'Alvo inválido';
  end if;

  return jsonb_build_object(
    'target', p_target,
    'total', v_total,
    'oldest', v_oldest,
    'newest', v_newest,
    'dataset_total', v_dataset_total,
    'dataset_oldest', v_dataset_oldest,
    'dataset_newest', v_dataset_newest,
    'from', v_from,
    'to', v_to,
    'cutoff', v_cutoff,
    'days', case when p_target = 'access' then v_days else null end,
    'all_organizations', v_is_super,
    'environment', case when v_is_super then null else v_env end,
    'can_purge', v_is_super or coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'audit.delete'), false)
  );
end;
$$;

notify pgrst, 'reload schema';
