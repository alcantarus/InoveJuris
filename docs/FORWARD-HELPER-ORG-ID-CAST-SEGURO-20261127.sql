-- ============================================================================
-- FORWARD — cast seguro em _rls_organization_id()
-- 27/11/2026 — PREPARADO, NÃO EXECUTADO
--
-- Problema: a implementação atual faz `nullif(..., '')::uuid` direto. Uma claim
-- malformada (ex.: "nao-e-uuid") lança 22P02 dentro da função, o que pode
-- derrubar uma policy de RLS. A semântica aprovada exige NULL (fail-closed).
--
-- Correção: mesmo padrão já usado em get_auth_organization(): capturar
-- invalid_text_representation e devolver NULL. Assinatura, retorno, STABLE,
-- SECURITY DEFINER, search_path e grants preservados.
-- ============================================================================

begin;

create table if not exists public.backup_func_org_id_cast_20261127 (
  id int primary key,
  definition text not null,
  created_at timestamptz not null default now()
);

insert into public.backup_func_org_id_cast_20261127 (id, definition)
select 1, pg_get_functiondef('public._rls_organization_id()'::regprocedure)
on conflict (id) do nothing;

do $guard$
begin
  if not exists (select 1 from public.backup_func_org_id_cast_20261127 where id = 1) then
    raise exception 'Abortado: backup da função não foi gravado.';
  end if;

  if not exists (
    select 1 from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = '_rls_organization_id'
  ) then
    raise exception 'Abortado: _rls_organization_id() não encontrada.';
  end if;
end
$guard$;

create or replace function public._rls_organization_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public, extensions
as $func$
declare
  v_raw text;
begin
  -- Fonte única: payload JWT validado pelo PostgREST. GUC legado e parâmetro
  -- do cliente nunca são aceitos.
  v_raw := nullif(
             btrim(coalesce(public._rls_claims() ->> 'organization_id', '')),
             ''
           );

  if v_raw is null then
    return null;
  end if;

  begin
    return v_raw::uuid;
  exception when invalid_text_representation then
    -- Claim malformada não pode derrubar uma policy de RLS.
    return null;
  end;
end;
$func$;

revoke all on function public._rls_organization_id() from public, anon, authenticated;
grant execute on function public._rls_organization_id() to anon, authenticated;

comment on function public._rls_organization_id() is
  'v2 20261127 — org do claim JWT; sem claim ou claim inválida retorna NULL (fail-closed).';

select current_database() as database,
       (select count(*) from pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and p.proname = '_rls_organization_id'
           and pg_get_functiondef(p.oid) like '%invalid_text_representation%') as cast_seguro,
       (select count(*) from public.backup_func_org_id_cast_20261127) as backup;

commit;
