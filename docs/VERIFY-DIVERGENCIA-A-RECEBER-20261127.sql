-- ============================================================================
-- VERIFY — divergência A Receber: Contratos x Contas a Receber
-- 27/11/2026
--
-- Somente leitura, termina em ROLLBACK. Banco único; production/test são
-- rótulos de environment. Sem nomes de clientes nem linhas completas:
-- apenas contagens, somas e diferenças agregadas.
-- ============================================================================

begin;

select current_database() as database,
       'por status' as bloco,
       coalesce(environment::text, 'sem environment') as ambiente,
       coalesce(status::text, 'sem status') as situacao,
       count(*) as contratos,
       sum(coalesce("amountReceivable", 0)) as gravado,
       sum(greatest(
             coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
           )) as calculado,
       sum(
         coalesce("amountReceivable", 0) -
         greatest(
           coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
         )
       ) as diferenca
  from public.contracts
 where coalesce(status, '') <> 'Cancelado'
 group by 3, 4

union all

select current_database(), 'total geral', 'todos', 'todos',
       count(*),
       sum(coalesce("amountReceivable", 0)),
       sum(greatest(
             coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
           )),
       sum(
         coalesce("amountReceivable", 0) -
         greatest(
           coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
         )
       )
  from public.contracts
 where coalesce(status, '') <> 'Cancelado'

union all

select current_database(), 'pro bono', 'todos',
       case when coalesce("isProBono", false) then 'pro bono' else 'normal' end,
       count(*),
       sum(coalesce("amountReceivable", 0)),
       sum(greatest(
             coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
           )),
       sum(
         coalesce("amountReceivable", 0) -
         greatest(
           coalesce("contractValue", 0) - coalesce("amountReceived", 0), 0
         )
       )
  from public.contracts
 where coalesce(status, '') <> 'Cancelado'
 group by 4

union all

select current_database(), 'quitados com saldo', 'todos', 'Quitado',
       count(*) filter (
         where lower(coalesce(status, '')) = 'quitado'
           and coalesce("amountReceivable", 0) > 0.01
       ),
       sum("amountReceivable") filter (
         where lower(coalesce(status, '')) = 'quitado'
           and coalesce("amountReceivable", 0) > 0.01
       ),
       0,
       0
  from public.contracts
 where coalesce(status, '') <> 'Cancelado'

order by 2, 3, 4;

rollback;
