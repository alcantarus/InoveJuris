-- ROLLBACK — Fase 3D Lote 3: RLS desenho próprio PRODUÇÃO - organizations — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Restaura P0 somente leitura.

begin;

drop policy if exists "L3 prod organizations select" on public.organizations;
drop policy if exists "L3 prod organizations insert" on public.organizations;
drop policy if exists "L3 prod organizations update" on public.organizations;
drop policy if exists "L3 prod organizations delete" on public.organizations;

create policy "P0 somente leitura" on public.organizations
  as permissive for select to anon, authenticated
  using ((select public._rls_can_access(null::text) as _rls_can_access));

notify pgrst, 'reload schema';

commit;