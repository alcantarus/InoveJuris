-- ROLLBACK — FASE 3D / LOTE 1B-OVERRIDES
-- Data: 02/12/2026
--
-- Desfaz o FORWARD do Lote 1B-OVERRIDES:
--   1. restaura as definições anteriores de
--      user_can, user_can_for e user_permissions_for;
--   2. devolve os overrides removidos (a partir do backup).
--
-- Pré-requisito: o FORWARD do Lote 1B-OVERRIDES já foi executado.

begin;

-- 1) Restaura as funções exatamente como estavam antes do endurecimento.
do $restore$
declare
  r record;
begin
  for r in
    select definicao
      from public.backup_fase3d_lote1b_fn_defs_20261202
  loop
    execute r.definicao;
  end loop;
end
$restore$;

-- 2) Devolve os overrides removidos.
insert into public.user_permission_overrides
  (user_id, organization_id, permission_slug, allow, expires_at, granted_by, reason, created_at)
select user_id, organization_id, permission_slug, allow, expires_at, granted_by, reason, created_at
  from public.backup_fase3d_lote1b_overrides_20261202
on conflict (user_id, organization_id, permission_slug) do nothing;

notify pgrst, 'reload schema';

commit;
