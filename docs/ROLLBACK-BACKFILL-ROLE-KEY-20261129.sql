-- ROLLBACK — Item 4 / Fase A: backfill de role_key
-- Volta exatamente as 2 linhas do backfill para role_key = null.
-- Nao altera mais nada.

begin;

update public.user_organizations
   set role_key = null
 where user_id = 2
   and organization_id in (
     'eaf29983-1998-40a4-bd07-03ea09b4adfa',
     'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
   )
   and role_key in ('admin', 'viewer');

commit;
