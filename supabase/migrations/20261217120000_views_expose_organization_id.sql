-- As views de leitura não expunham organization_id, mas o cliente
-- (lib/rpc-scope.ts selectViewScoped) filtra por essa coluna para isolar o
-- tenant. O PostgREST respondia 400 (42703 column does not exist) na primeira
-- tentativa e só o fallback sem filtro funcionava — consulta sem escopo
-- explícito de organização e erro visível no console.
--
-- Aqui as quatro views passam a expor organization_id ao final da lista de
-- colunas (CREATE OR REPLACE só aceita acrescentar colunas no fim) e mantêm
-- security_invoker = on, para que a RLS das tabelas base continue valendo.

create or replace view public.contract_receivables_summary
with (security_invoker = on) as
 SELECT c.id AS contract_id,
    cl.name AS client_name,
    c."processNumber",
    c."contractValue" AS contract_value,
    c."amountReceived" AS amount_received,
        CASE
            WHEN lower(c.status) = ANY (ARRAY['cancelado'::text, 'cancelada'::text]) THEN 0::numeric
            ELSE COALESCE(agg.open_amount, 0::numeric)
        END::numeric(12,2) AS amount_to_receive,
        CASE
            WHEN lower(c.status) = ANY (ARRAY['cancelado'::text, 'cancelada'::text]) THEN NULL::date
            ELSE agg.next_due_date
        END AS next_due_date,
    c.status AS contract_status,
    c.environment,
        CASE
            WHEN lower(c.status) = ANY (ARRAY['cancelado'::text, 'cancelada'::text]) THEN 0::numeric
            ELSE COALESCE(agg.overdue_amount, 0::numeric)
        END::numeric(12,2) AS overdue_amount,
    COALESCE(agg.overdue_installments, 0::bigint)::integer AS overdue_installments,
        CASE
            WHEN lower(c.status) = ANY (ARRAY['cancelado'::text, 'cancelada'::text]) THEN 0::numeric
            ELSE COALESCE(agg.overdue_amount, 0::numeric)
        END > 0::numeric AS is_overdue,
    c.organization_id
   FROM contracts c
     JOIN clients cl ON cl.id = c.client_id
     LEFT JOIN LATERAL ( SELECT sum(GREATEST(i.amount - COALESCE(i."amountPaid", 0::numeric), 0::numeric)) FILTER (WHERE lower(i.status) <> ALL (ARRAY['quitado'::text, 'cancelado'::text, 'cancelada'::text])) AS open_amount,
            min(i."dueDate") FILTER (WHERE lower(i.status) <> ALL (ARRAY['quitado'::text, 'cancelado'::text, 'cancelada'::text, 'prorrogada'::text, 'prorrogado'::text])) AS next_due_date,
            sum(GREATEST(i.amount - COALESCE(i."amountPaid", 0::numeric), 0::numeric)) FILTER (WHERE (lower(i.status) <> ALL (ARRAY['quitado'::text, 'cancelado'::text, 'cancelada'::text, 'prorrogada'::text, 'prorrogado'::text])) AND i."dueDate" < CURRENT_DATE) AS overdue_amount,
            count(i.id) FILTER (WHERE (lower(i.status) <> ALL (ARRAY['quitado'::text, 'cancelado'::text, 'cancelada'::text, 'prorrogada'::text, 'prorrogado'::text])) AND i."dueDate" < CURRENT_DATE) AS overdue_installments
           FROM installments i
          WHERE i.contract_id = c.id) agg ON true;

create or replace view public.vw_process_velocity
with (security_invoker = on) as
 SELECT id AS process_id,
    number AS process_number,
    status,
    created_at,
    last_update::timestamp with time zone AS last_update,
    EXTRACT(day FROM now() - last_update::timestamp with time zone) AS days_since_last_movement,
    environment,
    organization_id
   FROM processes
  WHERE status <> ALL (ARRAY['Arquivado'::text, 'Encerrado'::text]);

create or replace view public.vw_cash_flow_forecast
with (security_invoker = on) as
 SELECT i.id AS installment_id,
    i.contract_id,
    i."dueDate" AS due_date,
    i.amount,
    i."amountPaid" AS paid_amount,
    i.status,
        CASE
            WHEN i.status = 'Quitado'::text THEN i.amount
            WHEN lower(btrim(COALESCE(i.status, ''::text))) = 'atrasada'::text THEN GREATEST(COALESCE(i.amount, 0::numeric) - COALESCE(i."amountPaid", 0::numeric), 0::numeric) * 0.7
            ELSE GREATEST(COALESCE(i.amount, 0::numeric) - COALESCE(i."amountPaid", 0::numeric), 0::numeric) * 0.9
        END AS expected_amount,
    i.environment,
    i.organization_id
   FROM installments i
     LEFT JOIN contracts c ON c.id = i.contract_id
  WHERE i."dueDate" >= CURRENT_DATE AND i."dueDate" <= (CURRENT_DATE + '30 days'::interval) AND (lower(btrim(COALESCE(c.status, ''::text))) <> ALL (ARRAY['cancelado'::text, 'cancelada'::text]));

create or replace view public.vw_area_efficiency
with (security_invoker = on) as
 SELECT "lawArea" AS law_area,
    count(id) AS total_processes,
    avg("contractValue") AS average_ticket,
    environment,
    organization_id
   FROM contracts
  GROUP BY "lawArea", environment, organization_id;
