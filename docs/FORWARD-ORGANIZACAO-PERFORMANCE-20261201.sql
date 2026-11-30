-- FORWARD — DESEMPENHO DO MODULO "USUARIOS & EMPRESAS" — 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- Diagnostico (medido no codigo, nao no banco):
--   A tela /organizacao fazia 1 chamada 'access' por PESSOA x EMPRESA, em
--   serie, e cada chamada devolvia a lista INTEIRA de membros da empresa.
--   Com 30 pessoas e 4 empresas eram ~120 requisicoes e ~3.600 objetos
--   trafegados para montar apenas "quem esta em qual empresa".
--
-- O que muda (aditivo, sem tocar em policy/flag/dado de negocio):
--   1) app_unified_people_companies(sessao): devolve pessoa -> empresas em
--      UMA consulta agregada (1 chamada em vez de P x C).
--   2) Indice parcial em user_organizations para o caminho de permissao
--      (user_id, organization_id) WHERE is_active, usado por user_can(),
--      user_permissions_for() e pelas policies da homologacao.
--
-- O que NAO muda: RPCs existentes, policies, flags, tabelas de negocio.
-- Para desfazer: ROLLBACK-ORGANIZACAO-PERFORMANCE-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare v integer;
begin
  select count(*) into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'app_unified_access';
  if v <> 1 then
    raise exception 'Abortado: execute antes o FORWARD-MODULO-UNIFICADO-FASE2-RPCS.';
  end if;
end
$guard$;

-- 1) Indice parcial do caminho quente de permissao.
--    As tabelas sao pequenas; o indice e barato e evita varredura completa
--    quando o volume de vinculos crescer.
create index if not exists ix_uo_user_org_active_20261201
  on public.user_organizations (user_id, organization_id)
  where is_active;

-- 2) Uma consulta para "pessoa -> empresas", substituindo o laco P x C.
--    Regra de visibilidade identica a app_unified_companies:
--      superadmin ve tudo; admin ve as empresas onde tem vinculo ativo.
--    So devolve pessoas que possuem ao menos um vinculo visivel; quem nao
--    tem vinculo continua aparecendo na lista de pessoas (a tela usa []).
create or replace function public.app_unified_people_companies(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_super boolean;
  v_uid bigint;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_uid := (v_payload->>'id')::bigint;

  select jsonb_agg(jsonb_build_object(
           'user_id', t.user_id,
           'companies', t.companies
         ) order by t.user_id)
    into v_result
    from (
      select uo.user_id,
             jsonb_agg(distinct jsonb_build_object(
               'id', o.id,
               'name', o.name,
               'is_demo', o.is_demo
             )) as companies
        from public.user_organizations uo
        join public.organizations o on o.id = uo.organization_id
       where uo.is_active
         and (
           v_super
           or exists (
             select 1
               from public.user_organizations v
              where v.user_id = v_uid
                and v.organization_id = uo.organization_id
                and v.is_active
           )
         )
       group by uo.user_id
    ) t;

  return jsonb_build_object('success', true, 'links', coalesce(v_result, '[]'::jsonb));
end $$;

revoke all on function public.app_unified_people_companies(uuid) from public, anon;
grant execute on function public.app_unified_people_companies(uuid) to authenticated;

-- 3) Estatisticas frescas para o planejador usar o novo indice.
analyze public.user_organizations;
analyze public.organizations;

notify pgrst, 'reload schema';

commit;
