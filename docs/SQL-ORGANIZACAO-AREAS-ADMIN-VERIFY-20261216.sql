-- ============================================================================
-- ORGANIZAÇÃO — ÁREAS DO ADMIN — VERIFY (16/12/2026). SOMENTE LEITURA.
--
-- Causa raiz auditada: vínculo role_key='admin' (e superadmin) sem linha
-- all_enabled em organization_member_area_access aparecia como "0 de N
-- áreas". A tela (overview) já exibe todas para admin/superadmin, mas o
-- banco precisa do backfill (FORWARD) para as demais telas lerem o mesmo.
--
-- Ordem: rode este VERIFY, depois o FORWARD, depois este VERIFY de novo.
-- Esperado após o FORWARD: admin_sem_all_enabled = 0 em production E test.
-- environment deriva de organizations.is_demo (test) / senão production;
-- organization_id é sempre o do vínculo existente — nada é inventado.
-- Nenhum dado pessoal é selecionado: só contagens por environment+organização.
-- ============================================================================

-- 1) Pré-requisitos: tabelas/colunas que o FORWARD usa.
--    Se organization_member_area_access não existir, PARE: a base multiarea
--    precisa ser aplicada antes (este backfill não cria a tabela).
select table_name, column_name
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'organization_member_area_access'
         and column_name in ('membership_id', 'access_mode', 'organization_id', 'environment', 'updated_at'))
     or (table_name = 'user_organizations'
         and column_name in ('id', 'user_id', 'organization_id', 'role_key', 'is_active'))
     or (table_name = 'users' and column_name in ('id', 'is_superadmin'))
     or (table_name = 'organizations' and column_name in ('id', 'is_demo')))
 order by table_name, column_name;

-- 2) Vínculos de administrador ativos, por environment + organização:
--    quantos já têm all_enabled e quantos estão sem (sem linha ou selected).
select case when o.is_demo then 'test' else 'production' end as environment,
       uo.organization_id,
       count(*) as admin_ativos,
       count(*) filter (where a.access_mode = 'all_enabled') as admin_com_all_enabled,
       count(*) filter (where a.access_mode is distinct from 'all_enabled') as admin_sem_all_enabled,
       count(*) filter (where a.membership_id is null) as admin_sem_linha_de_acesso
  from public.user_organizations uo
  join public.organizations o on o.id = uo.organization_id
  left join public.organization_member_area_access a on a.membership_id = uo.id
 where uo.is_active = true
   and uo.role_key = 'admin'
 group by 1, 2
 order by 1, 2;

-- 3) Superadministradores (users.is_superadmin) com vínculo ativo,
--    por environment + organização. Superadmin vê todas as áreas pela
--    regra da tela mesmo sem linha de acesso; o FORWARD não cria vínculo
--    nem organização para quem não tem — só conta aqui para conferência.
select case when o.is_demo then 'test' else 'production' end as environment,
       uo.organization_id,
       count(distinct uo.user_id) as superadmins_com_vinculo_ativo,
       count(*) filter (where uo.role_key = 'admin') as vinculos_superadmin_admin
  from public.user_organizations uo
  join public.organizations o on o.id = uo.organization_id
  join public.users u on u.id = uo.user_id and u.is_superadmin = true
 where uo.is_active = true
 group by 1, 2
 order by 1, 2;

select count(*) as superadmins_total_users
  from public.users
 where is_superadmin = true;

-- 4) Áreas habilitadas por environment + organização (o "N" do "N de N"
--    que admin/superadmin devem ver após o backfill).
select environment, organization_id, count(*) as areas_habilitadas
  from public.law_areas
 where is_enabled = true
 group by environment, organization_id
 order by environment, organization_id;

-- 5) Estado do backup do backfill (antes do FORWARD: tabela ausente ou 0;
--    depois: uma linha por vínculo admin tocado, com o modo anterior).
select to_regclass('public._organizacao_areas_admin_backup_20261216') as tabela_backup;
