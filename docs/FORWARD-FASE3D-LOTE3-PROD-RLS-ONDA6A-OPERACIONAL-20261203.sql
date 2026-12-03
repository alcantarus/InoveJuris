-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6A (Operacional) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6A (mapeamento conservador, primeira leva):
--   - lawyers      -> lawyers.read/create/update/delete
--   - tasks        -> tasks.read/create/update/delete
--   - kanban_boards -> tasks.read/create/update/delete
--   - kanban_columns -> tasks.read/create/update/delete
--
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6a_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6a_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('lawyers', 'tasks', 'kanban_boards', 'kanban_columns')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6a_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud lawyers select','L3 prod crud lawyers insert','L3 prod crud lawyers update','L3 prod crud lawyers delete',
        'L3 prod crud tasks select','L3 prod crud tasks insert','L3 prod crud tasks update','L3 prod crud tasks delete',
        'L3 prod crud kanban_boards select','L3 prod crud kanban_boards insert','L3 prod crud kanban_boards update','L3 prod crud kanban_boards delete',
        'L3 prod crud kanban_columns select','L3 prod crud kanban_columns insert','L3 prod crud kanban_columns update','L3 prod crud kanban_columns delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6A já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- lawyers (lawyers.*)
create policy "L3 prod crud lawyers select" on public.lawyers as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('lawyers.read'));
create policy "L3 prod crud lawyers insert" on public.lawyers as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('lawyers.create'));
create policy "L3 prod crud lawyers update" on public.lawyers as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('lawyers.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('lawyers.update'));
create policy "L3 prod crud lawyers delete" on public.lawyers as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('lawyers.delete'));

-- tasks (tasks.*)
create policy "L3 prod crud tasks select" on public.tasks as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.read'));
create policy "L3 prod crud tasks insert" on public.tasks as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.create'));
create policy "L3 prod crud tasks update" on public.tasks as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'));
create policy "L3 prod crud tasks delete" on public.tasks as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.delete'));

-- kanban_boards (tasks.*)
create policy "L3 prod crud kanban_boards select" on public.kanban_boards as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.read'));
create policy "L3 prod crud kanban_boards insert" on public.kanban_boards as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.create'));
create policy "L3 prod crud kanban_boards update" on public.kanban_boards as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'));
create policy "L3 prod crud kanban_boards delete" on public.kanban_boards as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.delete'));

-- kanban_columns (tasks.*)
create policy "L3 prod crud kanban_columns select" on public.kanban_columns as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.read'));
create policy "L3 prod crud kanban_columns insert" on public.kanban_columns as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.create'));
create policy "L3 prod crud kanban_columns update" on public.kanban_columns as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.update'));
create policy "L3 prod crud kanban_columns delete" on public.kanban_columns as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('tasks.delete'));

notify pgrst, 'reload schema';

commit;
