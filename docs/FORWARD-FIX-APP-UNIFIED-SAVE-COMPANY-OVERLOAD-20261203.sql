-- FORWARD — Remove overload ambíguo de app_unified_save_company — 03/12/2026
-- Problema: existem 2 overloads (4 args e 8 args). PostgREST/RPC pode falhar por ambiguidade.
-- A API /app/api/organization/unified usa a assinatura de 8 args.
-- Ação: remove apenas o overload antigo de 4 args.
-- PREPARADO, NÃO EXECUTADO.

begin;

create table if not exists public.backup_app_unified_save_company_overload_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  args text not null,
  definicao text not null
);

insert into public.backup_app_unified_save_company_overload_20261203 (args, definicao)
select pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'app_unified_save_company'
  and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean'
  and not exists (
    select 1 from public.backup_app_unified_save_company_overload_20261203 b
    where b.args = 'p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean'
  );

drop function if exists public.app_unified_save_company(uuid, uuid, text, boolean);

notify pgrst, 'reload schema';

commit;