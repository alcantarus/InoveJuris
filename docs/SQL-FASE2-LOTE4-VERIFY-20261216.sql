-- FASE 2 LOTE 4 — VERIFY (somente leitura, 16/12/2026)
-- Contrato e prazo tudo-ou-nada. Rode ANTES e DEPOIS do FORWARD.
-- 1) Definições vivas das funções atuais e novas.
select p.proname, pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('process_contract_cancellation', 'create_process_deadline',
                     'app_salvar_contrato_v2', 'app_cancelar_contrato_v2',
                     'app_criar_prazo_publicacao_v2')
 order by p.proname, argumentos;
-- 2) Contratos sem parcelas, por escopo.
select c.environment, c.organization_id, count(*) as contratos_sem_parcelas
  from public.contracts c
 where not exists (select 1 from public.installments i where i.contract_id = c.id)
 group by c.environment, c.organization_id order by 1, 2;
-- 3) Soma das parcelas diferente do valor do contrato (fora excedente).
select c.environment, c.organization_id, count(*) as contratos_divergentes
  from public.contracts c
  join lateral (select coalesce(sum(amount),0) as total from public.installments i
                 where i.contract_id = c.id and coalesce(i.is_excess,false) = false
                   and i.status not in ('Reabsorvida','Cancelada')) s on true
 where abs(s.total - coalesce(c."contractValue",0)) > 0.01
   and c.status <> 'Cancelado'
 group by c.environment, c.organization_id order by 1, 2;
-- 4) Contrato Cancelado com parcela não cancelada ou comissão diferente de zero.
select environment, organization_id, count(*) as cancelados_inconsistentes
  from public.contracts c
 where c.status = 'Cancelado'
   and (coalesce(c."commissionValue",0) <> 0
        or exists (select 1 from public.installments i
                    where i.contract_id = c.id
                      and i.status not in ('Cancelada','Quitado','Reabsorvida')))
 group by environment, organization_id order by 1, 2;
-- 5) Publicações com prazo vinculado e prazos sem organização, por escopo.
select environment, organization_id, count(*) as publicacoes_com_prazo
  from public.publications where deadline_id is not null
 group by environment, organization_id order by 1, 2;
select environment, count(*) as prazos_sem_organizacao
  from public.process_deadlines where organization_id is null
 group by environment order by 1;
-- 6) Slugs usados pelo lote.
select slug from public.permissions
 where slug in ('contracts.create','contracts.update','prazos.create','publicacoes.update')
 order by slug;
