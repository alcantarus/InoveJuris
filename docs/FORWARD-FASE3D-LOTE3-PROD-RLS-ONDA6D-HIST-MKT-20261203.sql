-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6D (Histórico/Marketing) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6D (mapeamento conservador):
--   - process_deadline_history -> prazos.read/create/update/delete
--   - birthday_templates        -> settings.read / settings.update
--   - birthday_messages         -> settings.read / settings.update
--   - marketing_logs            -> settings.read / settings.update
--
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6d_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6d_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('process_deadline_history', 'birthday_templates', 'birthday_messages', 'marketing_logs')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6d_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud process_deadline_history select','L3 prod crud process_deadline_history insert','L3 prod crud process_deadline_history update','L3 prod crud process_deadline_history delete',
        'L3 prod crud birthday_templates select','L3 prod crud birthday_templates insert','L3 prod crud birthday_templates update','L3 prod crud birthday_templates delete',
        'L3 prod crud birthday_messages select','L3 prod crud birthday_messages insert','L3 prod crud birthday_messages update','L3 prod crud birthday_messages delete',
        'L3 prod crud marketing_logs select','L3 prod crud marketing_logs insert','L3 prod crud marketing_logs update','L3 prod crud marketing_logs delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6D já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- process_deadline_history (prazos.*)
create policy "L3 prod crud process_deadline_history select" on public.process_deadline_history as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('prazos.read'));
create policy "L3 prod crud process_deadline_history insert" on public.process_deadline_history as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('prazos.create') or public.user_can('prazos.update'));
create policy "L3 prod crud process_deadline_history update" on public.process_deadline_history as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('prazos.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('prazos.update'));
create policy "L3 prod crud process_deadline_history delete" on public.process_deadline_history as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('prazos.delete') or public.user_can('prazos.update'));

-- birthday_templates (settings.*)
create policy "L3 prod crud birthday_templates select" on public.birthday_templates as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read'));
create policy "L3 prod crud birthday_templates insert" on public.birthday_templates as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud birthday_templates update" on public.birthday_templates as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud birthday_templates delete" on public.birthday_templates as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));

-- birthday_messages (settings.*)
create policy "L3 prod crud birthday_messages select" on public.birthday_messages as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read'));
create policy "L3 prod crud birthday_messages insert" on public.birthday_messages as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud birthday_messages update" on public.birthday_messages as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud birthday_messages delete" on public.birthday_messages as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));

-- marketing_logs (settings.*)
create policy "L3 prod crud marketing_logs select" on public.marketing_logs as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read'));
create policy "L3 prod crud marketing_logs insert" on public.marketing_logs as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud marketing_logs update" on public.marketing_logs as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud marketing_logs delete" on public.marketing_logs as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));

notify pgrst, 'reload schema';

commit;
