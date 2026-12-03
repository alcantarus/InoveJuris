-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G v2 (Notifications) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Redesign de notifications após rollback de unblock.
-- Usa apenas leituras seguras de claims (sem _rls_user_id() e sem user_can()),
-- evitando erro de cast quando sub não é bigint no contexto JWT.
--
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6g_notif_v2_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6g_notif_v2_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'notifications'
  and p.policyname like 'L3 prod crud notifications %'
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6g_notif_v2_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;

create policy "L3 prod crud notifications select" on public.notifications as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or coalesce((public._rls_claims()->>'is_superadmin')::boolean, false)
  );

create policy "L3 prod crud notifications insert" on public.notifications as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or coalesce((public._rls_claims()->>'is_superadmin')::boolean, false)
  );

create policy "L3 prod crud notifications update" on public.notifications as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or coalesce((public._rls_claims()->>'is_superadmin')::boolean, false)
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or coalesce((public._rls_claims()->>'is_superadmin')::boolean, false)
  );

create policy "L3 prod crud notifications delete" on public.notifications as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or coalesce((public._rls_claims()->>'is_superadmin')::boolean, false)
  );

notify pgrst, 'reload schema';

commit;
