-- FORWARD — FASE 3, PARTE 3: helper de RLS da homologacao passa a usar CRUD.
-- Data: 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- O que muda: SOMENTE o corpo de public._rls_demo_allowed(text).
--   Antes: private.user_demo_permission(p_key)  -> olhava demo_permissions.
--   Depois: para chave legada (p1..p12), pergunta se o usuario tem QUALQUER
--           alias CRUD daquela chave (public.user_can(alias)).
--           Para slug CRUD direto (ex.: 'clients.update'), pergunta direto.
--   As 12 chaves continuam funcionando como atalho: quem tem p2 tem os 7
--   aliases de leitura, porque o BACKFILL gravou exatamente isso.
--
-- O que NAO muda: NENHUMA policy e reescrita. As ~40 policies "D demo ..."
--   continuam chamando _rls_demo_allowed('pN'); so a implementacao muda.
--   Fora da homologacao o helper continua devolvendo true (producao intacta).
--   demo_permissions e private.user_demo_permission continuam existindo.
--
-- Por que e seguro: o backfill fez o efetivo CRUD == pN para cada membro demo.
--   Se o VERIFY-FASE3 acusar divergencia, rode o ROLLBACK e investigue.
-- Para desfazer: ROLLBACK-FASE3-RLS-DEMO-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare
  v_helper integer;
  v_backfill integer;
begin
  select count(*) into v_helper
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = '_rls_demo_allowed';
  if v_helper <> 1 then
    raise exception 'Abortado: helper _rls_demo_allowed nao encontrado.';
  end if;

  select count(*) into v_backfill
    from public.user_permission_overrides o
   where o.reason like 'backfill fase 3%';
  if v_backfill = 0 then
    raise exception 'Abortado: execute antes FORWARD-FASE3-BACKFILL-DEMO.';
  end if;

  -- O helper agora consulta estas tabelas dentro da RLS. Se alguma tiver
  -- FORCE ROW LEVEL SECURITY, o owner perderia o bypass e haveria recursao.
  if exists (
    select 1 from pg_class c
     where c.oid in (
       'public.user_organizations'::regclass,
       'public.role_permissions'::regclass,
       'public.permissions'::regclass,
       'public.user_permission_overrides'::regclass,
       'public.permission_aliases'::regclass
     )
       and c.relforcerowsecurity
  ) then
    raise exception 'Abortado: tabela de permissao com FORCE ROW LEVEL SECURITY.';
  end if;
end
$guard$;

-- Guarda a definicao anterior para o rollback
create table if not exists public.backup_fase3_rls_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text
);

do $bkp$
begin
  if not exists (select 1 from public.backup_fase3_rls_20261201) then
    insert into public.backup_fase3_rls_20261201 (definicao)
    select pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure);
  end if;
end
$bkp$;

create or replace function public._rls_demo_allowed(p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_key text := lower(btrim(coalesce(p_key, '')));
  v_demo uuid;
begin
  -- Links publicos (onboarding/portal) nao usam a sessao do painel
  if public._rls_access_token() is not null then return true; end if;
  -- Sem claim de organizacao: nao e sessao de tenant (ex.: anon)
  if public._rls_organization_id() is null then return true; end if;

  select id into v_demo from public.organizations where is_demo order by created_at limit 1;

  -- Qualquer organizacao que nao seja a demo: regra inalterada
  if v_demo is null or public._rls_organization_id() <> v_demo then return true; end if;
  -- Superadmin global permanece irrestrito
  if public._rls_is_superadmin() then return true; end if;

  if v_key = '' then return false; end if;

  -- Chave legada p1..p12: atalho -> qualquer alias CRUD concede
  if v_key ~ '^p([1-9]|1[0-2])$' then
    return exists (
      select 1
        from public.permission_aliases a
       where a.legacy_slug = v_key
         and public.user_can(a.new_slug)
    );
  end if;

  -- Slug CRUD direto (uso futuro nas policies granulares)
  return public.user_can(v_key);
end $$;

-- Grants permanecem (create or replace nao os remove), mas reafirmamos
revoke all on function public._rls_demo_allowed(text) from public;
grant execute on function public._rls_demo_allowed(text) to anon, authenticated;

do $check$
begin
  if pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure)
     not like '%permission_aliases%' then
    raise exception 'Falha: helper nao foi substituido.';
  end if;
end
$check$;

notify pgrst, 'reload schema';

commit;
