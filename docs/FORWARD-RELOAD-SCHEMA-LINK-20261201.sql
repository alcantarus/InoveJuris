-- FORWARD — recarrega o schema cache do PostgREST (01/12/2026)
-- Motivo: após create/replace de RPCs, o PostgREST pode continuar devolvendo
--   404 "Could not find the function" ate o NOTIFY abaixo.
-- Sem transacao (NOTIFY nao pode rodar dentro de bloco transacional).
-- Nenhuma alteracao de dado, policy ou funcao.

notify pgrst, 'reload schema';
