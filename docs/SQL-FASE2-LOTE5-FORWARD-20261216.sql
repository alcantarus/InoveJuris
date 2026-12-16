-- FASE 2 LOTE 5 — FORWARD (16/12/2026): índices das consultas paginadas.
-- Só índice, nenhum dado alterado, nenhum acesso concedido. Coluna ausente
-- numa tabela legada pula o índice dela com aviso, sem abortar o lote.
begin;
do $$
declare r record;
begin
  for r in select * from (values
    ('idx_fase2_tx_escopo_data', 'financial_transactions', '(environment, organization_id, date desc, id desc)'),
    ('idx_fase2_parcelas_escopo_status_venc', 'installments', '(environment, organization_id, status, "dueDate", id)'),
    ('idx_fase2_pagamentos_escopo_data', 'payments', '(environment, organization_id, payment_date, id)'),
    ('idx_fase2_publicacoes_escopo_data_status', 'publications', '(environment, organization_id, publication_date desc, status, id)'),
    ('idx_fase2_clientes_escopo_nome', 'clients', '(environment, organization_id, name, id)'),
    ('idx_fase2_clientes_escopo_documento', 'clients', '(environment, organization_id, document)'),
    ('idx_fase2_processos_cliente', 'processes', '(client_id, id)'),
    ('idx_fase2_contratos_cliente', 'contracts', '(client_id, id)')
  ) as t(nome, tabela, cols) loop
    begin
      execute format('create index if not exists %I on public.%I %s', r.nome, r.tabela, r.cols);
    exception when undefined_column or undefined_table then
      raise notice '%: coluna/tabela ausente, índice pulado.', r.nome;
    end;
  end loop;
end $$;
commit;
