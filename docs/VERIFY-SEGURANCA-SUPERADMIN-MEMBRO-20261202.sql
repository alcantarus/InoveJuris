-- VERIFY — SEGURANCA-SUPERADMIN-MEMBRO-20261202
-- Somente leitura. Executar no SQL Editor do Supabase após o FORWARD.

-- 1) Backup capturado
select proname, identity_args, capturado_em
from public.backup_seguranca_superadmin_membro_20261202
order by proname;

-- 2) Funções existem e contêm guarda de superadmin-alvo
with defs as (
  select p.proname,
         pg_get_function_identity_arguments(p.oid) as args,
         pg_get_functiondef(p.oid) as def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'app_org_remove_member',
       'app_org_update_member_role',
       'app_org_invite_member',
       'app_unified_set_member_profile',
       'app_unified_set_access',
       'app_unified_replace_access',
       'app_unified_access'
     )
)
select
  proname,
  args,
  (def ilike '%is_superadmin%') as tem_is_superadmin,
  (def ilike '%Somente superadministradores podem revogar o vínculo de um superadministrador.%'
   or def ilike '%Somente superadministradores podem alterar o vínculo de um superadministrador.%'
   or def ilike '%Somente superadministradores podem alterar o acesso de um superadministrador.%'
   or (proname = 'app_unified_access' and def ilike '%is_superadmin%u.is_superadmin%')) as tem_guarda_esperada
from defs
order by proname, args;

-- 3) Resumo
with defs as (
  select p.proname, pg_get_functiondef(p.oid) as def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'app_org_remove_member','app_org_update_member_role','app_org_invite_member',
       'app_unified_set_member_profile','app_unified_set_access','app_unified_replace_access','app_unified_access'
     )
), flags as (
  select
    count(*) filter (where proname <> 'app_unified_access' and def ilike '%Somente superadministradores podem%') as funcoes_com_guarda,
    count(*) filter (where proname = 'app_unified_access' and def ilike '%is_superadmin%u.is_superadmin%') as access_expoe_superadmin,
    count(*) as funcoes_encontradas
  from defs
), bkp as (
  select count(*) as backup_rows from public.backup_seguranca_superadmin_membro_20261202
)
select
  case
    when b.backup_rows >= 7 and f.funcoes_encontradas >= 7 and f.funcoes_com_guarda = 6 and f.access_expoe_superadmin = 1
      then 'OK'
    else 'INVESTIGAR'
  end as situacao,
  b.backup_rows,
  f.funcoes_encontradas,
  f.funcoes_com_guarda,
  f.access_expoe_superadmin
from flags f, bkp b;