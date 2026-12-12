-- Corrige os totais financeiros do módulo de Clientes
-- (coluna "Status Financeiro" em /clientes).
--
-- Causa dos valores errados:
--   1. total_receivable somava SUM(i.amount) de TODAS as parcelas, sem olhar o
--      status nem o que já foi pago. Um contrato quitado continuava aparecendo
--      como "a receber" pelo valor nominal cheio.
--   2. total_overdue filtrava i.status = 'Atrasada', status que NÃO existe na
--      base (os status reais são: Aberto, Prorrogada, Parcial, Quitado,
--      Cancelada, Estornado, Reabsorvida). Resultado: atraso sempre 0.
--
-- Correção (mesma semântica usada no restante do app):
--   - saldo de uma parcela = amount - amountPaid (mínimo 0);
--   - só entram no "a receber" parcelas não quitadas e não canceladas;
--   - "atrasado" = saldo em aberto com dueDate anterior a hoje;
--   - total_received continua somando o que efetivamente foi pago.

CREATE OR REPLACE FUNCTION get_clients_with_process_summary(
    p_from INT,
    p_to INT,
    p_search_term TEXT DEFAULT NULL,
    p_environment TEXT DEFAULT 'production'
)
RETURNS TABLE (
    client_data JSONB,
    active_processes_count BIGINT,
    delayed_processes_count BIGINT,
    health_score INT,
    total_receivable DECIMAL(12,2),
    total_received DECIMAL(12,2),
    total_overdue DECIMAL(12,2)
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        to_jsonb(c.*) AS client_data,
        COALESCE(s.active_processes_count, 0) AS active_processes_count,
        COALESCE(s.delayed_processes_count, 0) AS delayed_processes_count,
        (
            CASE
                WHEN c.last_contact_at IS NULL THEN 0
                WHEN c.last_contact_at > NOW() - INTERVAL '30 days' THEN 40
                WHEN c.last_contact_at > NOW() - INTERVAL '60 days' THEN 20
                ELSE 0
            END +
            CASE
                WHEN COALESCE(f.total_overdue, 0) > 0 THEN 0
                WHEN COALESCE(f.total_receivable, 0) > 0 THEN 20
                ELSE 30
            END +
            CASE
                WHEN COALESCE(s.active_processes_count, 0) > 0 AND COALESCE(s.delayed_processes_count, 0) = 0 THEN 30
                WHEN COALESCE(s.active_processes_count, 0) > 0 AND COALESCE(s.delayed_processes_count, 0) > 0 THEN 15
                ELSE 10
            END
        )::INT AS health_score,
        COALESCE(f.total_receivable, 0) AS total_receivable,
        COALESCE(f.total_received, 0) AS total_received,
        COALESCE(f.total_overdue, 0) AS total_overdue
    FROM clients c
    LEFT JOIN vw_client_process_summary s ON c.id = s.client_id
    LEFT JOIN (
        SELECT
            co.client_id,
            SUM(
                CASE
                    WHEN lower(coalesce(i.status, '')) NOT IN ('quitado', 'cancelada')
                    THEN GREATEST(i.amount - COALESCE(i."amountPaid", 0), 0)
                    ELSE 0
                END
            ) AS total_receivable,
            SUM(COALESCE(i."amountPaid", 0)) AS total_received,
            SUM(
                CASE
                    WHEN lower(coalesce(i.status, '')) NOT IN ('quitado', 'cancelada')
                         AND i."dueDate" < CURRENT_DATE
                    THEN GREATEST(i.amount - COALESCE(i."amountPaid", 0), 0)
                    ELSE 0
                END
            ) AS total_overdue
        FROM contracts co
        JOIN installments i ON co.id = i.contract_id
        WHERE lower(coalesce(co.status, '')) NOT IN ('cancelado', 'cancelada')
        GROUP BY co.client_id
    ) f ON c.id = f.client_id
    WHERE c.environment = p_environment
      AND (
        p_search_term IS NULL OR btrim(p_search_term) = '' OR
        public.immutable_unaccent(lower(coalesce(c.name, ''))) ILIKE '%' || public.immutable_unaccent(lower(p_search_term)) || '%' OR
        public.immutable_unaccent(lower(coalesce(c.document, ''))) ILIKE '%' || public.immutable_unaccent(lower(p_search_term)) || '%' OR
        public.immutable_unaccent(lower(coalesce(c.email, ''))) ILIKE '%' || public.immutable_unaccent(lower(p_search_term)) || '%' OR
        public.immutable_unaccent(lower(coalesce(array_to_string(c.tags, ','), ''))) ILIKE '%' || public.immutable_unaccent(lower(p_search_term)) || '%'
      )
    ORDER BY c.name
    LIMIT (p_to - p_from + 1) OFFSET p_from;
END;
$$ LANGUAGE plpgsql;

GRANT EXECUTE ON FUNCTION get_clients_with_process_summary(INT, INT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION get_clients_with_process_summary(INT, INT, TEXT, TEXT) TO anon;
GRANT EXECUTE ON FUNCTION get_clients_with_process_summary(INT, INT, TEXT, TEXT) TO service_role;
