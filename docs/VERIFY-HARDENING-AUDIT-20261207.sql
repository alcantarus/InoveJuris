-- ============================================================================
-- VERIFY - Hardening da auditoria de 07/12/2026 (somente leitura)
-- Resultado esperado: todas as linhas com situacao = 'OK'.
-- ============================================================================

with alvos(proname, esperado) as (
  values
    ('app_admin_impersonate',       'Somente superadministradores podem assumir'),
    ('app_admin_save_user',         '12 caracteres'),
    ('app_admin_terminate_session', 'Acesso negado.'),
    ('app_admin_trust_device',      'Acesso negado.')
),
vivos as (
  select 'app_admin_impersonate' as proname,
         pg_get_functiondef(to_regprocedure('public.app_admin_impersonate(uuid,bigint,text,text)')) as definicao
  union all
  select 'app_admin_save_user',
         pg_get_functiondef(to_regprocedure('public.app_admin_save_user(uuid,jsonb)'))
  union all
  select 'app_admin_terminate_session',
         pg_get_functiondef(to_regprocedure('public.app_admin_terminate_session(uuid,uuid)'))
  union all
  select 'app_admin_trust_device',
         pg_get_functiondef(to_regprocedure('public.app_admin_trust_device(uuid,bigint,text,text,text)'))
)
select a.proname,
       case
         when v.definicao is null then 'FALHA: função ausente'
         when position(a.esperado in v.definicao) > 0 then 'OK'
         else 'FALHA: marcador não encontrado'
       end as situacao,
       exists (
         select 1 from public.backup_hardening_audit_20261207 b where b.proname = a.proname
       ) as backup_existe
  from alvos a
  left join vivos v using (proname)
 order by a.proname;

-- Como testar negativamente (com sessão de usuário NÃO-superadmin):
--   select public.app_admin_impersonate('<session_id>', <id_de_superadmin>, null, 'teste');
-- Esperado: {"success": false, "error": "Somente superadministradores podem assumir um superadministrador."}
