-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6F (Catálogo/Leitura) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud legal_contracts select" on public.legal_contracts;
drop policy if exists "L3 prod crud legal_contract_workflow select" on public.legal_contract_workflow;
drop policy if exists "L3 prod crud permissions select" on public.permissions;
drop policy if exists "L3 prod crud roles select" on public.roles;
drop policy if exists "L3 prod crud role_permissions select" on public.role_permissions;
drop policy if exists "L3 prod crud user_roles select" on public.user_roles;

notify pgrst, 'reload schema';
commit;
