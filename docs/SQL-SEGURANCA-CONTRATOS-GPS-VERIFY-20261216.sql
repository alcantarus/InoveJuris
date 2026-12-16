-- ============================================================================
-- SEGURANÇA CONTRATOS/GPS — VERIFY (A4 da auditoria 16/12/2026)
-- SOMENTE LEITURA: não grava, não cria, não concede nem revoga nada.
-- Rode ANTES do FORWARD complementar (para ver o estado atual e as
-- inconsistências que ele vai passar a barrar) e DEPOIS (para conferir).
-- Escopo sempre environment ('production'/'test') + organization_id.
-- Nenhum dado pessoal é selecionado: só contagens, ids de organização e
-- metadados de função/grant.
--
-- Como ler:
--   ANTES:  mass_assignment = true em app_salvar_contrato_v2, grants de
--           public/anon podem aparecer, backup_20261216 ausente.
--   DEPOIS: mass_assignment = false em todas, anon sem EXECUTE, helper sem
--           EXECUTE para authenticated, backup com 9 definições, tabelas
--           de GPS sem escrita direta de authenticated.
--   Census (seção 5): linhas fora de escopo que JÁ existem não são
--           apagadas pelo FORWARD; ele só barra gravação nova assim.
--           Se aparecer contagem > 0, tratar caso a caso antes de cobrar
--           da tela (ex.: advogado órfão precisa de organização).
-- ============================================================================

-- 1) Pré-requisitos: helpers, tabelas e RPCs de Contratos/GPS aplicados.
select 'pre_requisitos' as checagem,
       to_regprocedure('public._tenant_claim_organization_id()') is not null as claim_org,
       to_regprocedure('public._rls_environment()') is not null as claim_env,
       to_regprocedure('public.user_can(text)') is not null as user_can,
       to_regprocedure('public._app_scope_error(text,uuid,text)') is not null as scope_error,
       to_regclass('public.app_idempotency_keys') is not null as idempotencia,
       to_regclass('public.contract_gps_guides') is not null as guias,
       to_regclass('public.contract_gps_movements') is not null as movimentos,
       to_regclass('public.contract_gps_events') is not null as eventos,
       to_regclass('public._seg_contratos_gps_backup_20261216') is not null as backup_a4;

-- 2) Colunas de escopo que o FORWARD exige para conferir FKs
--    (esperado: todas presentes; faltando alguma, o FORWARD aborta).
select req.tabela, req.coluna,
       exists (select 1 from information_schema.columns c
                where c.table_schema = 'public'
                  and c.table_name = req.tabela
                  and c.column_name = req.coluna) as presente
  from (values
    ('clients','environment'),('clients','organization_id'),
    ('indicators','environment'),('indicators','organization_id'),
    ('lawyers','environment'),('lawyers','organization_id'),
    ('products','environment'),('products','organization_id'),
    ('diseases','environment'),('diseases','organization_id'),
    ('contract_diseases','environment'),('contract_diseases','organization_id'),
    ('user_organizations','user_id'),('user_organizations','organization_id'),
    ('user_organizations','is_active'),('user_organizations','environment'),
    ('users','is_superadmin'),
    ('contracts','commissionPaid'),('contracts','created_by'),
    ('installments','is_excess'),('installments','kind'),
    ('installments','gps_guide_id')
  ) as req(tabela, coluna)
 order by req.tabela, req.coluna;

-- 3) Funções: mass assignment, search_path fixo, SECURITY DEFINER e quem
--    executa. DEPOIS do FORWARD: mass_assignment false, search_path_fixo
--    true, anon_executa false em todas; authenticated_executa true só nas
--    8 RPCs (false no helper e no trigger).
select sig as funcao,
       to_regprocedure('public.' || sig) is not null as existe,
       case when to_regprocedure('public.' || sig) is null then null
            else pg_get_functiondef(to_regprocedure('public.' || sig))
                 ilike '%jsonb_populate_record%' end as mass_assignment,
       case when to_regprocedure('public.' || sig) is null then null
            else exists (select 1 from pg_proc p, unnest(p.proconfig) c
                          where p.oid = to_regprocedure('public.' || sig)
                            and c like 'search_path=%') end as search_path_fixo,
       case when to_regprocedure('public.' || sig) is null then null
            else (select p.prosecdef from pg_proc p
                   where p.oid = to_regprocedure('public.' || sig)) end
         as security_definer,
       case when to_regprocedure('public.' || sig) is null then null
            else has_function_privilege('anon', 'public.' || sig, 'execute') end
         as anon_executa,
       case when to_regprocedure('public.' || sig) is null then null
            else has_function_privilege('authenticated', 'public.' || sig, 'execute') end
         as authenticated_executa
  from unnest(array[
    'app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)',
    'app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)',
    'app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)',
    'app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)',
    'app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)',
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)',
    'app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)',
    'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)',
    '_gps_sync_guide_from_installment()',
    '_seg_contratos_gps_actor(bigint,text,uuid)'
  ]) as sig
 order by sig;

-- 4) Grants diretos nas tabelas de GPS, idempotência e backups.
--    DEPOIS: authenticated só SELECT nas 3 de GPS; anon sem nada;
--    idempotência e backups sem acesso de anon/authenticated.
select t.tabela,
       has_table_privilege('anon', 'public.' || t.tabela, 'select') as anon_select,
       has_table_privilege('authenticated', 'public.' || t.tabela, 'select') as auth_select,
       has_table_privilege('authenticated', 'public.' || t.tabela, 'insert') as auth_insert,
       has_table_privilege('authenticated', 'public.' || t.tabela, 'update') as auth_update,
       has_table_privilege('authenticated', 'public.' || t.tabela, 'delete') as auth_delete,
       has_table_privilege('authenticated', 'public.' || t.tabela, 'truncate') as auth_truncate
  from unnest(array['contract_gps_guides','contract_gps_movements',
                    'contract_gps_events','app_idempotency_keys']) as t(tabela)
 where to_regclass('public.' || t.tabela) is not null
 order by t.tabela;

select 'backups' as checagem,
       to_regclass('public._seg_contratos_gps_backup_20261216') is not null
         as backup_definicoes_a4,
       to_regclass('public.contracts_bkp_contratos_gps_20261216') is not null
         as backup_contratos_gps,
       to_regclass('public.installments_bkp_contratos_gps_20261216') is not null
         as backup_parcelas_gps;

-- 5) Census de inconsistências de escopo/estado que o FORWARD passa a
--    barrar em gravação nova (contagens por environment + organization;
--    esperado 0, ou cada linha explicada antes de aplicar).
select c.environment, c.organization_id,
       count(*) as contratos,
       count(*) filter (where cl.id is null) as cliente_fora_escopo,
       count(*) filter (where c.indicator_id is not null and i.id is null)
         as indicador_fora_escopo,
       count(*) filter (where c.lawyer_id is not null and l.id is null)
         as advogado_fora_escopo,
       count(*) filter (where c.product_id is not null and pr.id is null)
         as produto_fora_escopo
  from public.contracts c
  left join public.clients cl
    on cl.id = c.client_id and cl.environment = c.environment
   and cl.organization_id = c.organization_id
  left join public.indicators i
    on i.id = c.indicator_id and i.environment = c.environment
   and i.organization_id = c.organization_id
  left join public.lawyers l
    on l.id = c.lawyer_id and l.environment = c.environment
   and l.organization_id = c.organization_id
  left join public.products pr
    on pr.id = c.product_id and pr.environment = c.environment
   and pr.organization_id = c.organization_id
 group by c.environment, c.organization_id
 order by c.environment, c.organization_id;

select c.environment, c.organization_id,
       count(*) as vinculos_doenca,
       count(*) filter (where d.id is null) as doenca_fora_escopo
  from public.contracts c
  join public.contract_diseases cd on cd.contract_id = c.id
  left join public.diseases d
    on d.id = cd.disease_id
   and ((d.environment = c.environment and d.organization_id = c.organization_id)
        or (d.environment is null and d.organization_id is null))
 group by c.environment, c.organization_id
 order by c.environment, c.organization_id;

select i.environment, i.organization_id,
       count(*) as parcelas,
       count(*) filter (where i.gps_guide_id is not null and g.id is null)
         as guia_fora_escopo_ou_contrato,
       count(*) filter (where coalesce(i."amountPaid",0) > coalesce(i.amount,0) + 0.005
                          and not coalesce(i.is_excess,false))
         as pago_acima_do_valor,
       count(*) filter (where coalesce(i.is_excess,false)
                          and coalesce(i.kind,'honorarios') <> 'excedente')
         as excedente_kind_errado,
       count(*) filter (where coalesce(i.kind,'honorarios') = 'gps_reembolso'
                          and i.gps_guide_id is null)
         as reembolso_sem_guia
  from public.installments i
  left join public.contract_gps_guides g
    on g.id = i.gps_guide_id and g.contract_id = i.contract_id
   and g.environment = i.environment and g.organization_id = i.organization_id
 group by i.environment, i.organization_id
 order by i.environment, i.organization_id;

select environment, organization_id,
       count(*) as guias,
       count(*) filter (where paid_date is not null
                          and coalesce(paid_amount,0) <= 0) as paga_sem_valor,
       count(*) filter (where paid_amount > amount + 0.005) as paga_acima_da_guia,
       count(*) filter (where status = 'a_pagar' and paid_date is not null)
         as a_pagar_com_data_pagamento
  from public.contract_gps_guides
 group by environment, organization_id
 order by environment, organization_id;

-- 6) Cadastros que a conferência de FK passa a recusar se forem escolhidos:
--    advogado órfão/sem ambiente e doença com escopo parcial. Doença
--    global (ambos nulos) continua aceita e é contada à parte.
select 'advogados' as cadastro, environment, organization_id, count(*) as total
  from public.lawyers
 group by environment, organization_id
 order by environment, organization_id;

select 'doencas' as cadastro,
       count(*) filter (where environment is null and organization_id is null)
         as globais_aceitas,
       count(*) filter (where (environment is null) <> (organization_id is null))
         as escopo_parcial_recusado,
       count(*) filter (where environment is not null and organization_id is not null)
         as escopadas
  from public.diseases;

-- 7) Vínculos ativos por environment + organização (o helper do ator exige
--    vínculo ativo na organização do escopo, ou superadmin). Se um usuário
--    que opera Contratos não tiver vínculo aqui, ele será barrado com
--    explicação — conferir antes, principalmente na organização demo
--    (environment = 'test').
select coalesce(uo.environment, '(sem environment no vínculo)') as environment,
       uo.organization_id,
       count(*) filter (where coalesce(uo.is_active,false)) as vinculos_ativos,
       count(*) filter (where not coalesce(uo.is_active,false)) as vinculos_inativos
  from public.user_organizations uo
 group by uo.environment, uo.organization_id
 order by 1, uo.organization_id;

select count(*) as superadmins from public.users where coalesce(is_superadmin,false);
