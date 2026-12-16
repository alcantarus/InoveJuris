-- ============================================================================
-- PORTAL DO INDICADOR — LIMPEZA: apaga o token em claro das linhas antigas
-- (16/12/2026). Etapa final da migração para hash.
--
-- PRÉ-REQUISITOS (nesta ordem):
--   1. Código novo em produção/homologação (rota busca pelo hash e aceita
--      legado migrando no uso);
--   2. SQL-PORTAL-INDICADOR-FORWARD executado e VERIFY bloco B conferido
--      (claro_sem_hash = 0);
--   3. Homologação feita: link antigo abre o portal e link novo gerado na
--      ficha abre o portal.
--
-- IRREVERSÍVEL de propósito: depois daqui o token em claro não existe mais
-- no banco e não há como reconstruí-lo a partir do hash. Os links que os
-- indicadores já têm CONTINUAM funcionando (a rota compara o hash do token
-- apresentado). O que não pode mais acontecer é reverter o código para a
-- versão que só buscava token em claro — ela não encontraria linha nenhuma.
-- Por isso o ROLLBACK só vale ANTES desta limpeza.
-- ============================================================================
begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'indicator_tokens' and column_name = 'token_hash'
  ) then
    raise exception 'Abortado: coluna token_hash não existe. Rode o FORWARD antes da LIMPEZA.';
  end if;
  if exists (
    select 1 from public.indicator_tokens
     where token is not null and btrim(token) <> '' and token_hash is null
  ) then
    raise exception 'Abortado: há linha com token em claro e sem hash. Rode o FORWARD/VERIFY e resolva antes de limpar.';
  end if;
end $$;

update public.indicator_tokens
   set token = null
 where token is not null
   and token_hash is not null;

commit;

-- Depois: rode o VERIFY bloco B — linhas_com_token_em_claro tem de ser 0
-- em todo environment + organization_id.
