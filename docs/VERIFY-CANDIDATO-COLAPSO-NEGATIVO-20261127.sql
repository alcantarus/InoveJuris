-- VERIFY - candidato para o cenario negativo do colapso (somente leitura)
-- 27/11/2026
--
-- Ambiente declarado: test (banco unico; production fica de fora).
-- Localiza maes com valor pago e pelo menos um descendente ativo com valor
-- pago: condicao que deve BLOQUEAR "Desfazer desdobramento" pela regra A.
-- Termina em ROLLBACK.

begin;

with recursive sub as (
  select id, parent_installment_id, status, "amountPaid", id as root_id
    from public.installments
   where environment = 'test'
     and parent_installment_id is not null
     and lower(status) not in ('reabsorvida', 'cancelada', 'cancelado')
  union all
  select c.id, c.parent_installment_id, c.status, c."amountPaid", s.root_id
    from public.installments c
    join sub s on c.parent_installment_id = s.id
   where c.environment = 'test'
     and lower(c.status) not in ('reabsorvida', 'cancelada', 'cancelado')
), agg as (
  select root_id,
         count(*) as descendentes,
         count(*) filter (where coalesce("amountPaid", 0) > 0) as folhas_pagas,
         coalesce(sum(coalesce("amountPaid", 0)), 0) as desc_pago
    from sub
   group by root_id
)
select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'test',
  'verificado_em', now(),
  'candidatos', (
    select jsonb_agg(jsonb_build_object(
      'mae_id', i.id,
      'contrato_id', i.contract_id,
      'caminho_mae', i.installment_path,
      'status_mae', i.status,
      'pago_mae', i."amountPaid",
      'descendentes', a.descendentes,
      'folhas_pagas', a.folhas_pagas,
      'desc_pago', a.desc_pago
    ) order by a.folhas_pagas desc, i.contract_id)
    from agg a
    join public.installments i on i.id = a.root_id
   where i.environment = 'test'
     and coalesce(i."amountPaid", 0) > 0
  )
)) as resumo;

rollback;
