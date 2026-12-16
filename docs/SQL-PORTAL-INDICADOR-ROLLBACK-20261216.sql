-- ============================================================================
-- PORTAL DO INDICADOR — ROLLBACK do FORWARD (16/12/2026).
--
-- Vale SOMENTE antes da LIMPEZA. Nesse ponto o token em claro das linhas
-- antigas ainda está no banco, então remover hash/trigger/constraint volta
-- ao estado anterior e os links antigos seguem valendo até com código velho.
--
-- Atenção a dois efeitos:
--   - Link GERADO depois do FORWARD (pela ficha nova) só existe como hash:
--     este rollback apaga a coluna token_hash e esse link morre — gere um
--     novo para o indicador. O VERIFY bloco B mostra quantas linhas estão
--     só com hash (linhas_com_hash - linhas_com_token_em_claro).
--   - Se a LIMPEZA já rodou, NÃO rode este arquivo: sem o token em claro,
--     apagar o hash derruba todos os links do portal. Depois da limpeza o
--     caminho é só para frente (código novo + hash).
-- ============================================================================
begin;

do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'indicator_tokens' and column_name = 'token_hash'
  ) and exists (
    select 1 from public.indicator_tokens
     where token_hash is not null and (token is null or btrim(token) = '')
  ) and not exists (
    select 1 from public.indicator_tokens
     where token is not null and btrim(token) <> ''
  ) then
    raise exception 'Abortado: nenhuma linha tem token em claro (LIMPEZA já rodou). Apagar o hash derrubaria todos os links.';
  end if;
end $$;

drop trigger if exists indicator_tokens_hash_token_trg on public.indicator_tokens;
drop function if exists public.indicator_tokens_hash_token();

alter table public.indicator_tokens
  drop constraint if exists indicator_tokens_temporary_requires_expiry;

drop index if exists public.indicator_tokens_token_hash_uidx;

alter table public.indicator_tokens
  drop column if exists token_hash;

-- token volta a ser obrigatório só se nenhuma linha estiver sem ele
-- (linha gerada só com hash impediria o NOT NULL — nesse caso fica anulável
-- e o aviso abaixo registra; apague/regere essas linhas e reaplique).
do $$
begin
  if not exists (select 1 from public.indicator_tokens where token is null) then
    alter table public.indicator_tokens alter column token set not null;
  else
    raise notice 'indicator_tokens.token ficou anulável: há linha sem token em claro (gerada só com hash).';
  end if;
end $$;

commit;
