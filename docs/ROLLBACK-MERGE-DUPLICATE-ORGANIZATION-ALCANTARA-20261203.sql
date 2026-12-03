-- ROLLBACK — Merge/remover organização duplicada Alcântara Advocacia — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Restaura a organização duplicada e seus vínculos/logs a partir do backup.

begin;

-- 1) Recria organização se ausente
insert into public.organizations (id, name, slug, is_demo, documento, cidade, uf, created_at)
select
  (payload->>'id')::uuid,
  payload->>'name',
  payload->>'slug',
  (payload->>'is_demo')::boolean,
  payload->>'documento',
  payload->>'cidade',
  payload->>'uf',
  (payload->>'created_at')::timestamptz
from public.backup_merge_duplicate_org_20261203
where origem='organizations'
order by id desc
limit 1
on conflict (id) do nothing;

-- 2) Reaponta audit_logs que foram movidos (somente os que estavam no backup)
update public.audit_logs a
set organization_id = '1f60ab9f-0cf1-4799-9341-3384a1c3ffbe'
from public.backup_merge_duplicate_org_20261203 b
where b.origem='audit_logs'
  and a.id::text = b.payload->>'id';

-- 3) Restaura user_organizations
insert into public.user_organizations (user_id, organization_id, role_id, is_active, created_at)
select
  (payload->>'user_id')::bigint,
  (payload->>'organization_id')::uuid,
  (payload->>'role_id')::bigint,
  coalesce((payload->>'is_active')::boolean, true),
  (payload->>'created_at')::timestamptz
from public.backup_merge_duplicate_org_20261203
where origem='user_organizations'
on conflict do nothing;

notify pgrst, 'reload schema';

commit;